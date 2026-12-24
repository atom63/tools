import { renderPost } from '../../engine/post'
import { CAPTION_INPUT, captionLine, captionShown, captionTitle } from '../annotation'
import { getGlyphFont, loadGlyphFont, type GlyphFont } from '../glyph-fill/font'
import { flattenPath, sampleCoverage } from '../glyph-fill/outline'
import { renderGlyphText } from '../glyph-fill/text'
import { photoPalettes } from '../image/palettes'
import { loadSampleImages, SAMPLE_IMAGES } from '../image/store'
import { placeSubject } from '../image-stretch/engine'
import { resolveSubject, type ResolvedSubject } from '../mask'
import { simplifyLoop, traceContours, type Point } from '../mask/contour'
import type { SubjectMask } from '../mask/extract'
import { createOccupancy, stampRect } from '../occupancy'
import { PALETTE_PARAMETER } from '../request'
import { toolRng } from '../seed'
import type { PageMark, ToolCanvas, ToolDefinition, ToolOutput, ToolRunRequest } from '../types'
import { distanceTo, landform, rippleField, soften, terrainNoise } from './field'

const SOURCES = ['subject', 'glyph', 'carve', 'ripple'] as const
const STYLES = ['lines', 'bands', 'paper'] as const

/** Grid cell in canvas px. Contours are traced on this grid and smoothed. */
const CELL = 8

function num(value: unknown, fallback: number) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function pick<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return (options as readonly string[]).includes(String(value)) ? (value as T) : fallback
}

function fmt(value: number, digits = 1) {
  return Number(value.toFixed(digits)).toString()
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6)
  const n = parseInt(full, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function mix(a: string, b: string, t: number) {
  const ca = hexToRgb(a)
  const cb = hexToRgb(b)
  const c = ca.map((v, i) => Math.round(v + (cb[i] - v) * Math.min(1, Math.max(0, t))))
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`
}

/** Coverage of the subject silhouette on the contour grid. */
function subjectCoverage(subject: ResolvedSubject, canvas: ToolCanvas, cols: number, rows: number, padding: number) {
  const placement = placeSubject(subject, canvas.body ?? canvas.content, padding)
  const k = subject.scale * placement.s
  const coverage = new Float32Array(cols * rows)
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const mx0 = (x * CELL - placement.x) / k
      const my0 = (y * CELL - placement.y) / k
      coverage[y * cols + x] = subject.coverage(mx0, my0, mx0 + CELL / k, my0 + CELL / k)
    }
  }
  const { bbox } = subject.mask
  return { coverage, box: { x: placement.x + bbox.x * k, y: placement.y + bbox.y * k, w: bbox.w * k, h: bbox.h * k } }
}

/** Coverage of a few glyphs, each fitted into its own box, on the contour grid. */
function glyphCoverage(font: GlyphFont, chars: string[], boxes: { x: number; y: number; w: number; h: number }[], cols: number, rows: number) {
  const edges = chars.flatMap((char, i) => {
    const outline = font.outline(char)
    if (!outline) return []
    const { bbox } = outline
    const box = boxes[i]
    const k = Math.min(box.w / (bbox.x2 - bbox.x1), box.h / (bbox.y2 - bbox.y1))
    const left = box.x + (box.w - (bbox.x2 - bbox.x1) * k) / 2
    const top = box.y + (box.h - (bbox.y2 - bbox.y1) * k) / 2
    const tx = (v: number | undefined) => (v === undefined ? undefined : left + (v - bbox.x1) * k)
    const ty = (v: number | undefined) => (v === undefined ? undefined : top + (v - bbox.y1) * k)
    return flattenPath(outline.commands.map((c) => ({ ...c, x: tx(c.x), y: ty(c.y), x1: tx(c.x1), y1: ty(c.y1), x2: tx(c.x2), y2: ty(c.y2) })))
  })
  return sampleCoverage(edges, { cols, rows, cell: CELL, originX: 0, originY: 0 }, 3).coverage
}

/** Closed loop as a smooth path: quadratic curves through the midpoints of the simplified polygon. */
function smoothLoop(loop: Point[]) {
  const n = loop.length
  const p = (i: number) => loop[((i % n) + n) % n]
  const mid = (i: number) => [(p(i)[0] + p(i + 1)[0]) / 2, (p(i)[1] + p(i + 1)[1]) / 2]
  const m0 = mid(0)
  let d = `M${fmt(m0[0] * CELL)} ${fmt(m0[1] * CELL)}`
  for (let i = 1; i <= n; i += 1) {
    const c = p(i)
    const m = mid(i)
    d += `Q${fmt(c[0] * CELL)} ${fmt(c[1] * CELL)} ${fmt(m[0] * CELL)} ${fmt(m[1] * CELL)}`
  }
  return `${d}Z`
}

function loopLength(loop: Point[]) {
  let sum = 0
  for (let i = 0; i < loop.length; i += 1) {
    const a = loop[i]
    const b = loop[(i + 1) % loop.length]
    sum += Math.hypot(b[0] - a[0], b[1] - a[1])
  }
  return sum
}

interface Terrain {
  traced: Point[][][]
  peak: number
  missingImage: number
}

/**
 * Traced terrains by everything they are made from. Colour, style, caption, layout and the
 * post layers do not move a contour, so changing them redraws the stored lines instead of
 * tracing every level again.
 */
const terrains = new Map<string, Terrain>()
const TERRAIN_LIMIT = 12

function memoTerrain(key: string, make: () => Terrain) {
  const hit = terrains.get(key)
  if (hit) {
    terrains.delete(key)
    terrains.set(key, hit)
    return hit
  }
  const made = make()
  if (terrains.size >= TERRAIN_LIMIT) terrains.delete(terrains.keys().next().value as string)
  terrains.set(key, made)
  return made
}

const subjectIds = new WeakMap<ResolvedSubject, number>()
let nextSubjectId = 1

/** A resolved subject is one cached object per image and mask settings, so its identity names it. */
function subjectId(subject: ResolvedSubject) {
  let id = subjectIds.get(subject)
  if (!id) {
    id = nextSubjectId++
    subjectIds.set(subject, id)
  }
  return id
}

function render(request: ToolRunRequest): ToolOutput {
  const face = photoPalettes.find((preset) => preset.id === request.parameters[PALETTE_PARAMETER])?.face
  const font = getGlyphFont(face)
  if (!font) throw new Error('Contour font is not loaded; call prepare() first')
  const { canvas, parameters, inputs, seed } = request
  const palette = { ...request.palette, secondary: request.palette.secondary ?? request.palette.ink }
  const source = pick(parameters['contour.source'], SOURCES, 'subject')
  const style = pick(parameters['contour.style'], STYLES, 'lines')
  const levels = Math.round(Math.min(48, Math.max(6, num(parameters['contour.levels'], 22))))
  const relief = Math.min(1, Math.max(0, num(parameters['contour.relief'], 0.4)))
  const spread = Math.min(1, Math.max(0.05, num(parameters['contour.spread'], 0.5)))
  const cols = Math.ceil(canvas.width / CELL)
  const rows = Math.ceil(canvas.height / CELL)
  const reach = (Math.min(canvas.width, canvas.height) / CELL) * (0.08 + spread * 0.4)
  const rng = toolRng(seed, request.seedBlend, (s) => s * 9173 + 5)

  const chars = Array.from(inputs.peaks ?? '').filter((char) => char.trim() && font.outline(char)).slice(0, 4)
  const subject = source === 'glyph' ? undefined : resolveSubject(inputs, 'subject')
  // Stack the peaks down the long side, overlapping a little so they join into one range.
  // Drawn here, before the terrain, so the seed's draws keep their order whether or not the terrain is cached.
  const peakBoxes =
    source === 'glyph' && chars.length > 0
      ? (() => {
          const content = canvas.body ?? canvas.content
          const n = chars.length
          const step = content.h / (n * 0.86 + 0.14)
          return chars.map((_, i) => {
            const size = Math.min(content.w * 0.86, step) * rng.float(0.86, 1)
            const dx = rng.float(-0.12, 0.12) * content.w * (n > 1 ? 1 : 0)
            const cy = content.y + step * (i * 0.86 + 0.5)
            return { x: content.x + content.w / 2 - size / 2 + dx, y: cy - size / 2, w: size, h: size }
          })
        })()
      : undefined
  const terrainKey = JSON.stringify([face ?? '', source, levels, relief, spread, seed, request.seedBlend ?? null, canvas, chars, peakBoxes ?? null, subject ? subjectId(subject) : 0])
  const terrain = (): Terrain => {
    let base: Float32Array | undefined
    let ripple: Float32Array | undefined
    let missingImage = 0
    if (source === 'glyph') {
      if (peakBoxes) {
        base = landform(glyphCoverage(font, chars, peakBoxes, cols, rows), cols, rows, reach)
      }
    } else if (subject && source === 'ripple') {
      // Rings spread from the subject's edge; the subject sits a little smaller than in the mountain
      // sources so the rings have room. Spread runs over the reach that is possible: from rings 1.6
      // cells apart (any closer and they blur together) out to 0.68 of the short side, so every step
      // moves them. Relief bends them by about a pitch at 0.6 (the noise mostly stays within ±0.4).
      const { coverage } = subjectCoverage(subject, canvas, cols, rows, 0.18)
      const minReach = levels * 1.6
      const maxReach = Math.max(minReach, Math.min(cols, rows) * 0.68)
      const pitch = (minReach + ((spread - 0.05) / 0.95) * (maxReach - minReach)) / levels
      const noise = terrainNoise(cols, rows, CELL, seed, request.seedBlend)
      ripple = rippleField(coverage, cols, rows, levels, pitch, relief * pitch * 4, noise)
    } else if (subject) {
      const { coverage, box } = subjectCoverage(subject, canvas, cols, rows, 0.1)
      base = landform(coverage, cols, rows, reach)
      if (source === 'carve' && chars.length > 0) {
        // The first peak character is cut into the mountain as a flat lake: the contours above
        // the lake level wrap around its edge, so the character reads as a shoreline.
        // It sits on the subject's broadest part (the cell farthest from the silhouette edge).
        const depth = distanceTo((i) => coverage[i] < 0.5, cols, rows)
        let widest = 0
        for (let i = 1; i < depth.length; i += 1) if (depth[i] > depth[widest]) widest = i
        const size = Math.min(Math.min(box.w, box.h) * 0.75, depth[widest] * CELL * 1.9)
        const gx = ((widest % cols) + 0.5) * CELL
        const gy = (Math.floor(widest / cols) + 0.5) * CELL
        const glyph = glyphCoverage(font, chars.slice(0, 1), [{ x: gx - size / 2, y: gy - size / 2, w: size, h: size }], cols, rows)
        const lake = 0.34
        for (let i = 0; i < base.length; i += 1) base[i] = base[i] * (1 - glyph[i]) + Math.min(base[i], lake) * glyph[i]
      }
    } else {
      missingImage = 1
    }

    let peak = 0
    let normalised: Float32Array
    if (ripple) {
      // The ripple field is already on the tracing scale; rescaling it would undo the even pitch.
      normalised = ripple
    } else {
      const noise = terrainNoise(cols, rows, CELL, seed, request.seedBlend)
      const field = new Float32Array(cols * rows)
      for (let i = 0; i < field.length; i += 1) field[i] = (base ? base[i] : 0.3) + noise[i] * (0.06 + relief * 0.32)
      const smooth = soften(field, cols, rows, 2)
      let lo = Infinity
      let hi = -Infinity
      for (let i = 0; i < smooth.length; i += 1) {
        if (smooth[i] < lo) lo = smooth[i]
        if (smooth[i] > hi) {
          hi = smooth[i]
          peak = i
        }
      }
      const range = hi - lo || 1
      normalised = new Float32Array(smooth.length)
      for (let i = 0; i < smooth.length; i += 1) normalised[i] = (smooth[i] - lo) / range
    }

    const asMask = { width: cols, height: rows, alpha: normalised } as unknown as SubjectMask
    const levelsTraced = Array.from({ length: levels }, (_, k) => {
      const iso = (k + 1) / (levels + 1)
      return traceContours(asMask, iso)
        .map((loop) => simplifyLoop(loop, 0.22))
        .filter((loop) => loop.length >= 4 && loopLength(loop) > 6)
    })
    return { traced: levelsTraced, peak, missingImage }
  }
  const { traced, peak, missingImage } = memoTerrain(terrainKey, terrain)

  // Weights and sizes follow the short side, so every ratio draws the same line.
  const short = Math.min(canvas.width, canvas.height)
  const strokeBase = Math.max(1.2, short / 1000)
  const layers: string[] = []
  const labelSize = Math.round(short / 72)
  const labels: string[] = []
  const metresPerLevel = 20
  let loopCount = 0

  // Where the lines run, for a lockup the layout layer may set on them: each cell's length of line,
  // index contours counted heavier, scaled so the densest cell is 1.
  const lineField = style === 'lines' ? createOccupancy(canvas.width, canvas.height) : undefined
  // Filled bands and paper sheets are a sheet of the map, not lines on the ground: with a lockup on the page
  // (canvas.body) the sheet is the body's box, and the paper around it is the lockup's.
  const frame = style !== 'lines' && canvas.body ? canvas.body : canvas.content
  // Lines are drawn inside the content box only.
  const inFrame = (c: number, r: number) => {
    const [x, y] = [(c + 0.5) * (lineField?.cell ?? 1), (r + 0.5) * (lineField?.cell ?? 1)]
    return x >= canvas.content.x && x < canvas.content.x + canvas.content.w && y >= canvas.content.y && y < canvas.content.y + canvas.content.h
  }
  traced.forEach((loops, k) => {
    if (loops.length === 0) return
    loopCount += loops.length
    if (lineField) {
      const weight = (k + 1) % 5 === 0 ? 2.4 : 1
      for (const loop of loops) {
        loop.forEach(([x0, y0], i) => {
          const [x1, y1] = loop[(i + 1) % loop.length]
          const steps = Math.max(1, Math.ceil((Math.hypot(x1 - x0, y1 - y0) * CELL * 2) / lineField.cell))
          for (let s = 0; s < steps; s += 1) {
            const [c, r] = [Math.floor(((x0 + ((x1 - x0) * s) / steps) * CELL) / lineField.cell), Math.floor(((y0 + ((y1 - y0) * s) / steps) * CELL) / lineField.cell)]
            if (c >= 0 && r >= 0 && c < lineField.cols && r < lineField.rows && inFrame(c, r)) lineField.data[r * lineField.cols + c] += weight
          }
        })
      }
    }
    const t = (k + 1) / levels
    const top = k >= levels - 1
    const index = (k + 1) % 5 === 0
    const d = loops.map(smoothLoop).join('')
    if (style === 'lines') {
      const colour = top ? palette.accent : palette.ink
      const width = index ? strokeBase * 2.4 : strokeBase
      layers.push(`<path d="${d}" fill="none" stroke="${colour}" stroke-width="${fmt(width, 2)}" stroke-linejoin="round" />`)
    } else {
      // Bands run ground → secondary → ink; paper sheets step from the ground towards the secondary.
      const fill =
        style === 'bands' ? (t < 0.65 ? mix(palette.background, palette.secondary, t / 0.65) : mix(palette.secondary, palette.ink, ((t - 0.65) / 0.35) * 0.8)) : mix(palette.background, palette.secondary, 0.12 + t * 0.88)
      const filter = style === 'paper' ? ' filter="url(#ct-lift)"' : ''
      layers.push(`<path d="${d}" fill="${fill}" fill-rule="evenodd"${filter} />`)
      if (style === 'bands' && index) layers.push(`<path d="${d}" fill="none" stroke="${palette.ink}" stroke-opacity="0.55" stroke-width="${fmt(strokeBase, 2)}" />`)
    }

    // Elevation labels ride the index contours, turned along the line and kept upright.
    // Ripples are rings on water, not heights, so they carry none.
    if (!index || style === 'bands' || source === 'ripple') return
    for (const loop of loops) {
      const roll = rng.next()
      if (loopLength(loop) * CELL < labelSize * 14) continue
      const at = Math.floor(roll * loop.length)
      const a = loop[at]
      const b = loop[(at + 2) % loop.length]
      const x = a[0] * CELL
      const y = a[1] * CELL
      const margin = labelSize * 3
      if (x < frame.x + margin || x > frame.x + frame.w - margin || y < frame.y + margin || y > frame.y + frame.h - margin) continue
      let angle = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI
      if (angle > 90) angle -= 180
      if (angle < -90) angle += 180
      const text = renderGlyphText(font, String((k + 1) * metresPerLevel), { x: 0, y: labelSize * 0.36, size: labelSize, anchor: 'middle', tracking: 0.08 })
      labels.push(`<g transform="translate(${fmt(x)} ${fmt(y)}) rotate(${fmt(angle)})">${text}</g>`)
    }
  })

  // The summit: a small accent mark with its height, set beside it.
  const px = ((peak % cols) + 0.5) * CELL
  const py = (Math.floor(peak / cols) + 0.5) * CELL
  const mark = labelSize * 0.9
  const summit = `<path d="M${fmt(px)} ${fmt(py - mark * 0.62)}L${fmt(px + mark * 0.54)} ${fmt(py + mark * 0.32)}H${fmt(px - mark * 0.54)}Z" fill="${palette.accent}" stroke="${palette.background}" stroke-width="${fmt(strokeBase * 1.5, 2)}" paint-order="stroke" />`
  if (lineField) {
    // The densest cell of lines is 0.9; only the summit mark and its height are 1: a lockup never covers them.
    let most = 0
    for (const v of lineField.data) most = Math.max(most, v)
    if (most > 0) for (let i = 0; i < lineField.data.length; i += 1) lineField.data[i] *= 0.9 / most
    if (source !== 'ripple') stampRect(lineField, px - mark, py - mark, mark * 6, mark * 2)
  }
  const summitLabel = renderGlyphText(font, String((levels + 1) * metresPerLevel - 7), { x: px + mark * 0.9, y: py + labelSize * 0.36, size: labelSize, tracking: 0.08 })

  // The halo is a separate stroke-only pass under the fills, so one glyph's halo never covers its neighbour.
  const haloWidth = fmt((labelSize * 0.5) / (labelSize / font.unitsPerEm), 0)
  const withHalo = (paths: string) =>
    (style === 'lines' ? `<g fill="none" stroke="${palette.background}" stroke-width="${haloWidth}" stroke-linejoin="round">${paths}</g>` : '') + `<g fill="${palette.ink}">${paths}</g>`
  let caption: string | undefined
  let marks: PageMark[] | undefined
  const title = captionTitle(inputs, chars.join('') || '等高线', source === 'glyph' ? 'none' : 'subject')
  if (title) {
    const what = source === 'glyph' ? `字山「${chars.join('')}」` : source === 'carve' ? `刻字「${chars[0] ?? ''}」` : source === 'ripple' ? '主体波纹' : '主体成山'
    const meta = source === 'ripple' ? `${what} · ${levels} 圈` : `${what} · 等高距 ${metresPerLevel} 米 · ${levels} 层`
    caption = captionLine({ title, meta, seed })
    // Scale: the grid is a map at 1 px = 0.5 m, so a fifth of the short side is 160 m at 1600 px.
    const length = Math.min(canvas.content.w, canvas.content.h) * 0.2
    marks = [{ kind: 'scale', length, value: Math.round((length * 0.5) / 10) * 10, unit: '米' }]
  }
  const post = renderPost(request.post, `grain-contour-${seed}`, seed)
  const clip = frame
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}" role="img" aria-label="Contour map">
<defs>
<clipPath id="ct-frame"><rect x="${clip.x}" y="${clip.y}" width="${clip.w}" height="${clip.h}" /></clipPath>
<filter id="ct-lift" x="-5%" y="-5%" width="110%" height="115%"><feDropShadow dx="0" dy="${fmt(CELL * 0.5)}" stdDeviation="${fmt(CELL * 0.45)}" flood-color="${mix(palette.background, '#000000', 0.7)}" flood-opacity="0.45" /></filter>
${post.defs}
</defs>
<rect width="100%" height="100%" fill="${palette.background}" />
<g clip-path="url(#ct-frame)">${layers.join('')}</g>
${withHalo(labels.join(''))}
${source === 'ripple' ? '' : `${summit}\n${withHalo(summitLabel)}`}
${post.overlay}
</svg>`

  return {
    svg,
    width: canvas.width,
    height: canvas.height,
    caption,
    marks,
    lineField,
    inBand: frame !== canvas.content ? true : undefined,
    stats: {
      levels,
      loops: loopCount,
      labels: labels.length,
      maskArea: subject ? Number(subject.mask.area.toFixed(3)) : 0,
      missingImage,
      svgBytes: svg.length,
    },
  }
}

export const contourTool: ToolDefinition = {
  id: 'contour',
  name: '等高线 Contour',
  description: '把照片里的主体（或几个字）堆成一座山，画成带海拔的等高线，也可以把一个字刻进山里当湖。',
  engineVersion: 'contour@1',
  canvas: { width: 1600, height: 2000, marginRatio: 0.07 },
  captionFor: (request) => captionShown(request.inputs),
  marksFor: (request) => captionShown(request.inputs),
  ratios: ['4:5', '3:4', '1:1', '16:9', '9:16'],
  async prepare(loadAsset) {
    await Promise.all([loadGlyphFont(loadAsset), loadSampleImages(loadAsset)])
  },
  inputs: [
    { id: 'subject', kind: 'image', label: '主体图片 Subject', defaultValue: SAMPLE_IMAGES[0].key },
    { id: 'peaks', kind: 'text', label: '山字 Peaks', defaultValue: '光', minLength: 0, maxLength: 4 },
    CAPTION_INPUT,
  ],
  parameters: [
    {
      id: 'contour.source',
      hint: '山的来源：照片主体隆起成山，或用山字，或主体上再刻字；波纹是从主体边缘一圈圈等距向外扩散的水波。',
      kind: 'select',
      label: '山从哪来 Source',
      options: [...SOURCES],
      optionLabels: { subject: '照片主体 Subject', glyph: '文字 Glyphs', carve: '主体 + 刻字 Carve', ripple: '波纹 Ripple' },
      defaultValue: 'subject',
    },
    { id: 'contour.levels', hint: '等高线条数。少 = 概括的大块，多 = 密的地形线。', kind: 'range', label: '层数 Levels', min: 6, max: 48, step: 1, defaultValue: 22 },
    { id: 'contour.relief', hint: '地形噪声的强度。0 是平滑山丘，拉高出现褶皱和小山峰。', kind: 'range', label: '起伏 Relief', min: 0, max: 1, step: 0.05, defaultValue: 0.4 },
    { id: 'contour.spread', hint: '山脚向外铺多远。小 = 贴着轮廓，大 = 漫成一片原野。', kind: 'range', label: '山脚 Spread', min: 0.05, max: 1, step: 0.05, defaultValue: 0.5 },
    {
      id: 'contour.style',
      hint: '同一张地形的画法：线稿、分层设色，或纸雕叠层。',
      kind: 'select',
      label: '画法 Style',
      options: [...STYLES],
      optionLabels: { lines: '线 Lines', bands: '分层设色 Bands', paper: '纸雕 Paper layers' },
      defaultValue: 'lines',
    },
    {
      id: PALETTE_PARAMETER,
      hint: '整套配色，含底色、线色和强调色。',
      kind: 'select',
      label: '配色 Palette',
      options: photoPalettes.map((preset) => preset.id),
      optionLabels: Object.fromEntries(photoPalettes.map((preset) => [preset.id, preset.label])),
      defaultValue: photoPalettes[0].id,
    },
  ],
  palettes: photoPalettes,
  presets: [
    {
      id: 'lamp-carve',
      label: '台灯 · 刻字',
      inputs: { subject: 'sample:table-lamp', peaks: '光' },
      parameters: { 'contour.source': 'carve', 'contour.levels': 26, 'contour.relief': 0.35, 'contour.spread': 0.5, 'contour.style': 'lines', 'palette.preset': 'studio-white' },
    },
    {
      id: 'pendant-bands',
      label: '吊灯 · 分层设色',
      inputs: { subject: 'sample:pendant', peaks: '亮' },
      parameters: { 'contour.source': 'subject', 'contour.levels': 26, 'contour.relief': 0.35, 'contour.spread': 0.5, 'contour.style': 'bands', 'palette.preset': 'paper-moss' },
    },
    {
      id: 'side-table-paper',
      label: '边几 · 纸雕',
      inputs: { subject: 'sample:side-table', peaks: '几' },
      parameters: { 'contour.source': 'subject', 'contour.levels': 12, 'contour.relief': 0.3, 'contour.spread': 0.45, 'contour.style': 'paper', 'palette.preset': 'signal-blue' },
    },
    {
      id: 'glyph-range',
      label: '山字 · 夜',
      inputs: { subject: 'sample:lantern', peaks: '灯火' },
      parameters: { 'contour.source': 'glyph', 'contour.levels': 30, 'contour.relief': 0.45, 'contour.spread': 0.6, 'contour.style': 'lines', 'palette.preset': 'night-brass' },
    },
    {
      id: 'pendant-ripple',
      label: '吊灯 · 波纹',
      inputs: { subject: 'sample:pendant', peaks: '亮' },
      parameters: { 'contour.source': 'ripple', 'contour.levels': 24, 'contour.relief': 0.2, 'contour.spread': 0.75, 'contour.style': 'lines', 'palette.preset': 'studio-white' },
    },
    {
      id: 'lantern-ripple-paper',
      label: '灯笼 · 波纹纸雕',
      inputs: { subject: 'sample:lantern', peaks: '灯' },
      parameters: { 'contour.source': 'ripple', 'contour.levels': 12, 'contour.relief': 0.5, 'contour.spread': 0.7, 'contour.style': 'paper', 'palette.preset': 'night-brass' },
    },
  ],
  loopDefault: { parameterId: 'contour.relief', to: 0.9 },
  run: render,
  summarize: (stats) => [
    { label: 'levels', value: String(stats.levels ?? 0) },
    { label: 'lines', value: String(stats.loops ?? 0) },
    { label: 'labels', value: String(stats.labels ?? 0) },
    { label: 'svg', value: `${Math.round((stats.svgBytes ?? 0) / 1024)} KB` },
  ],
}
