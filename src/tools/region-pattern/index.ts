import { renderPost } from '../../engine/post'
import { CAPTION_INPUT, captionLine, captionShown, captionTitle } from '../annotation'
import { getGlyphFont, loadGlyphFont } from '../glyph-fill/font'
import { cropKey } from '../image/crop'
import { photoPalettes } from '../image/palettes'
import { loadSampleImages, SAMPLE_IMAGES } from '../image/store'
import { placeSubject } from '../image-stretch/engine'
import { resolveSubject, type ResolvedSubject } from '../mask'
import { maskChokeKey, maskToleranceKey, PALETTE_PARAMETER } from '../request'
import { toolRng } from '../seed'
import type { PageMark, ToolCanvas, ToolDefinition, ToolOutput, ToolRunRequest } from '../types'
import { GEOMETRIC_FAMILIES, patternElement, type PatternFamily, type PatternSpec } from './patterns'
import { partitionRegions, type Region, type RegionMap } from './regions'
import { fitGlyphPitch, wholeGlyphs } from './whole-glyphs'

const SCOPES = ['photo', 'subject'] as const
const LIBRARIES = ['mixed', 'geometric', 'glyph'] as const
type Scope = (typeof SCOPES)[number]
type Library = (typeof LIBRARIES)[number]

/** Partition grid cell in canvas px. Regions are traced on it; patterns are drawn at their own pitch. */
const CELL = 6

function num(value: unknown, fallback: number) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function pick<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return (options as readonly string[]).includes(String(value)) ? (value as T) : fallback
}

function luminance(hex: string) {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6), 16)
  const lin = (c: number) => {
    const v = c / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255)
}

/** Where the photo sits on the canvas: the whole frame covers the content box, or the subject is fitted into it. */
function placement(subject: ResolvedSubject, canvas: ToolCanvas, scope: Scope) {
  const { image } = subject
  const analysisScale = image.width / image.analysis.width
  if (scope === 'subject') {
    const p = placeSubject(subject, canvas.content, 0.05)
    return { x: p.x, y: p.y, scale: p.s * analysisScale }
  }
  const { content } = canvas
  const s = Math.max(content.w / image.width, content.h / image.height)
  return { x: content.x + (content.w - image.width * s) / 2, y: content.y + (content.h - image.height * s) / 2, scale: s * analysisScale }
}

const partitionCache = new Map<string, RegionMap>()
const PARTITION_CACHE_LIMIT = 16

/**
 * The partition for an image, scope, count and simplify amount. It ignores the seed and the
 * flow, so animating either reuses it and only the pattern definitions are rebuilt.
 */
function regionsFor(subject: ResolvedSubject, request: ToolRunRequest, scope: Scope, count: number, simplify: number) {
  const { inputs, canvas } = request
  const key = [
    subject.image.key,
    inputs[cropKey('subject')] ?? '',
    scope === 'subject' ? `${inputs[maskToleranceKey('subject')] ?? ''}|${inputs[maskChokeKey('subject')] ?? ''}` : '',
    scope,
    count,
    simplify,
    canvas.width,
    canvas.height,
    canvas.content.x,
    canvas.content.y,
  ].join('|')
  const cached = partitionCache.get(key)
  if (cached) return cached
  const { content } = canvas
  const grid = { cols: Math.ceil(content.w / CELL), rows: Math.ceil(content.h / CELL), cell: CELL, originX: content.x, originY: content.y }
  const map = partitionRegions({
    pixels: subject.image.analysis,
    placement: placement(subject, canvas, scope),
    grid,
    mask: scope === 'subject' ? { coverage: subject.coverage, info: subject.mask } : undefined,
    count,
    simplify,
  })
  if (partitionCache.size >= PARTITION_CACHE_LIMIT) partitionCache.delete(partitionCache.keys().next().value as string)
  partitionCache.set(key, map)
  return map
}

interface Assigned {
  spec: PatternSpec
  share: number
  d: string
  region: Region
  accent: boolean
}

/**
 * Pattern for every region. Tone comes from the region's lightness (ranked between the darkest
 * and lightest region, so even a muted photo uses the full range); the darkest region is solid.
 * The seed decides the family, pitch, angle and drift of each region, drawing in a fixed order
 * per region, so pitches glide along the seed axis and families change one region at a time.
 */
function assignPatterns(map: RegionMap, request: ToolRunRequest, library: Library, glyphs: string[], scale: number): Assigned[] {
  const { palette } = request
  const rng = toolRng(request.seed, request.seedBlend, (s) => s * 6151 + 29)
  const regions = map.regions
  if (regions.length === 0) return []
  const Ls = regions.map((region) => region.lab[0])
  const lo = Math.min(...Ls)
  const hi = Math.max(...Ls)
  const span = hi - lo || 1
  // On a dark ground the "ink" is the light colour, so coverage follows lightness instead of darkness.
  const lightInk = luminance(palette.ink) > luminance(palette.background)
  // Glyph tiles in a mixed library go to the largest mid-tone region (and a second one on busy partitions).
  const solidIndex = lightInk ? regions.length - 1 : 0
  // Photo scope: the region that covers most of the frame is the backdrop and stays plain paper, like the white of a print.
  let largest = 0
  regions.forEach((region, i) => {
    if (region.cells > regions[largest].cells) largest = i
  })
  const backdrop = request.parameters['region.scope'] !== 'subject' && largest !== solidIndex && regions[largest].share >= 0.3 ? largest : -1
  const mid = regions.map((region, i) => ({ region, i })).filter(({ i }) => i !== solidIndex && i !== backdrop)
  const byArea = [...mid].sort((a, b) => b.region.cells - a.region.cells || a.i - b.i)
  const glyphSlots = new Set(library === 'mixed' ? byArea.slice(0, regions.length >= 5 ? 2 : 1).map(({ i }) => i) : [])

  const assigned = regions.map((region, i) => {
    const familyRoll = rng.next()
    const pitchRoll = rng.next()
    const angleRoll = rng.next()
    const speedRoll = rng.next()
    const glyphRoll = rng.next()
    const t = (region.lab[0] - lo) / span
    const darkness = Math.pow(1 - t, 0.9)
    const coverage = lightInk ? 0.1 + 0.78 * (1 - darkness) : 0.1 + 0.78 * darkness
    const solid = i === solidIndex
    const blank = i === backdrop
    const useGlyph = glyphs.length > 0 && !solid && !blank && (library === 'glyph' || glyphSlots.has(i))
    let family: PatternFamily = solid ? 'solid' : blank ? 'blank' : useGlyph ? 'glyph' : GEOMETRIC_FAMILIES[Math.floor(familyRoll * GEOMETRIC_FAMILIES.length)]
    if (family === 'check' && (coverage < 0.3 || coverage > 0.55)) family = 'lines'
    // Pitch: 1x to 3x the base, glyph tiles larger so the characters read.
    const pitch = scale * Math.pow(2, pitchRoll * 1.6) * (family === 'glyph' ? 2.6 : 1)
    const angles = family === 'lines' ? [0, 90, 0, 90, 45, -45] : family === 'glyph' ? [0] : [0, 0, 45]
    const angle = angles[Math.floor(angleRoll * angles.length)]
    const speeds = [-2, -1, 1, 2]
    const speed = family === 'solid' || family === 'blank' ? 0 : speeds[Math.floor(speedRoll * speeds.length)]
    const spec: PatternSpec = {
      family,
      coverage,
      pitch,
      angle,
      ink: palette.ink,
      paper: palette.background,
      speed,
      glyph: useGlyph ? glyphs[Math.floor(glyphRoll * glyphs.length)] : undefined,
    }
    return { spec, share: region.share, d: region.d, region, accent: false }
  })
  // One accent cue: a mid-tone region (not solid, not the largest) is drawn in the accent colour.
  const accentRoll = rng.next()
  const candidates = assigned.map((entry, i) => ({ entry, i })).filter(({ entry, i }) => entry.spec.family !== 'solid' && entry.spec.family !== 'blank' && i !== byArea[0]?.i)
  if (candidates.length > 0 && regions.length >= 3) {
    const chosen = candidates[Math.floor(accentRoll * candidates.length)].entry
    chosen.accent = true
    chosen.spec = { ...chosen.spec, ink: palette.accent }
  }
  return assigned
}

const FAMILY_LABELS: Record<PatternFamily, string> = {
  lines: '线',
  dots: '点',
  squares: '方',
  grid: '格',
  tri: '角',
  check: '棋',
  glyph: '字',
  solid: '实',
  blank: '空',
}

/** Map key in the top margin: a swatch of each region's pattern with its share of the picture. */
function render(request: ToolRunRequest): ToolOutput {
  const face = photoPalettes.find((preset) => preset.id === request.parameters[PALETTE_PARAMETER])?.face
  const font = getGlyphFont(face)
  if (!font) throw new Error('Region Pattern font is not loaded; call prepare() first')
  const { canvas, parameters, inputs, seed, palette } = request
  const scope = pick(parameters['region.scope'], SCOPES, 'photo')
  const library = pick(parameters['region.library'], LIBRARIES, 'mixed')
  const count = Math.round(Math.min(10, Math.max(2, num(parameters['region.count'], 6))))
  const simplify = Math.min(1, Math.max(0, num(parameters['region.simplify'], 0.5)))
  const scale = Math.min(28, Math.max(4, num(parameters['region.scale'], 10)))
  const flow = num(parameters['region.flow'], 0)
  const glyphs = Array.from(inputs.glyphs ?? '').filter((char) => char.trim() && font.outline(char)).slice(0, 6)

  const subject = resolveSubject(inputs, 'subject')
  const map = subject ? regionsFor(subject, request, scope, count, simplify) : undefined
  const assigned = map ? assignPatterns(map, request, library, glyphs, scale) : []

  // Thin glyph regions get a finer pitch so whole glyphs still fit across them.
  if (map) for (const entry of assigned) if (entry.spec.family === 'glyph') entry.spec = { ...entry.spec, pitch: fitGlyphPitch(entry.region, map.grid, entry.spec, font) }
  const defs = assigned.map((entry, i) => patternElement(`rp-${i}`, entry.spec, flow, font)).join('')
  // Glyph regions place whole glyphs one by one (no half characters at the edges); each
  // character's outline is defined once and reused.
  const glyphIds = new Map<string, string>()
  const placed = assigned.map((entry) => {
    const char = entry.spec.family === 'glyph' ? entry.spec.glyph : undefined
    if (!char || !map) return undefined
    let id = glyphIds.get(char)
    if (!id) {
      id = `rp-g${glyphIds.size}`
      glyphIds.set(char, id)
    }
    return wholeGlyphs(entry.region, map.grid, entry.spec, flow, font, id)
  })
  const glyphDefs = [...glyphIds].map(([char, id]) => `<path id="${id}" d="${font.outline(char)?.d ?? ''}" />`).join('')
  const fillOf = (i: number) => placed[i]?.ground ?? `url(#rp-${i})`
  // Photo scope: the largest region also fills the whole content box underneath, so seams never show the ground.
  let base = ''
  if (scope === 'photo' && assigned.length > 0) {
    let largest = 0
    assigned.forEach((entry, i) => {
      if (entry.share > assigned[largest].share) largest = i
    })
    const { content } = canvas
    base = `<rect x="${content.x}" y="${content.y}" width="${content.w}" height="${content.h}" fill="${fillOf(largest)}" />`
  }
  const fills = assigned.map((entry, i) => (entry.d ? `<path d="${entry.d}" fill="${fillOf(i)}" fill-rule="evenodd" />` : '')).join('')
  const glyphLayer = placed.map((entry) => entry?.body ?? '').join('')

  let caption: string | undefined
  let marks: PageMark[] | undefined
  const title = captionTitle(inputs, '图案分区')
  if (title && assigned.length > 0) {
    const families = [...new Set(assigned.map((entry) => FAMILY_LABELS[entry.spec.family]))].join('')
    const what = scope === 'subject' ? '主体' : '整幅'
    // The legend: each region's paint (its pattern, as the art defines it) and its share of the picture.
    marks = [{ kind: 'legend', items: assigned.map((entry, i) => ({ fill: `url(#rp-${i})`, label: `${Math.max(1, Math.round(entry.share * 100))}%` })) }]
    caption = captionLine({ title, meta: `${what}分 ${assigned.length} 区 · 纹样 ${families}`, seed })
  }
  const post = renderPost(request.post, `grain-region-${seed}`, seed)
  const clip = canvas.content
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}" role="img" aria-label="Region pattern">
<defs>
<clipPath id="rp-frame"><rect x="${clip.x}" y="${clip.y}" width="${clip.w}" height="${clip.h}" /></clipPath>
${defs}
${glyphDefs}
${post.defs}
</defs>
<rect width="100%" height="100%" fill="${palette.background}" />
<g clip-path="url(#rp-frame)">${base}${fills}${glyphLayer}</g>
${post.overlay}
</svg>`

  return {
    svg,
    width: canvas.width,
    height: canvas.height,
    caption,
    marks,
    stats: {
      regions: assigned.length,
      glyphRegions: assigned.filter((entry) => entry.spec.family === 'glyph').length,
      glyphs: placed.reduce((sum, entry) => sum + (entry?.count ?? 0), 0),
      solidRegions: assigned.filter((entry) => entry.spec.family === 'solid').length,
      accentRegions: assigned.filter((entry) => entry.accent).length,
      cells: map?.inside ?? 0,
      backdropShare: Number(Math.max(0, ...assigned.filter((entry) => entry.spec.family === 'blank').map((entry) => entry.share)).toFixed(3)),
      maskArea: subject ? Number(subject.mask.area.toFixed(3)) : 0,
      missingImage: subject ? 0 : 1,
      svgBytes: svg.length,
    },
  }
}

export const regionPatternTool: ToolDefinition = {
  id: 'region-pattern',
  name: '图案分区 Region Pattern',
  description: '按颜色把照片分成几块区域，每块按自己的深浅填一种黑白纹样，最深的一块留实色；纹样可以是几何，也可以是字。',
  engineVersion: 'region-pattern@2',
  canvas: { width: 1600, height: 2000, marginRatio: 0.07 },
  captionFor: (request) => captionShown(request.inputs),
  marksFor: (request) => captionShown(request.inputs),
  // 16:9 stays closed: the photo scope covers the frame, and a landscape cover cuts the subject off.
  ratios: ['4:5', '3:4', '1:1', '9:16'],
  async prepare(loadAsset) {
    await Promise.all([loadGlyphFont(loadAsset), loadSampleImages(loadAsset)])
  },
  inputs: [
    { id: 'subject', kind: 'image', label: '图片 Image', defaultValue: SAMPLE_IMAGES[0].key },
    { id: 'glyphs', kind: 'text', label: '字纹 Glyph tiles', defaultValue: '光', minLength: 0, maxLength: 6 },
    CAPTION_INPUT,
  ],
  parameters: [
    { id: 'region.count', hint: '按颜色分几块。少 = 大块的版画感，多 = 细碎的拼贴。', kind: 'range', label: '分区 Regions', min: 2, max: 10, step: 1, defaultValue: 6 },
    { id: 'region.simplify', hint: '边缘简化。0 是贴着像素的锯齿边，拉高变成圆滑的大块。', kind: 'range', label: '简化 Simplify', min: 0, max: 1, step: 0.05, defaultValue: 0.5 },
    { id: 'region.scale', hint: '纹样的基础间距（像素）。每块再按 seed 放大 1 到 3 倍。', kind: 'range', label: '纹样尺度 Scale', min: 4, max: 28, step: 1, defaultValue: 10 },
    {
      id: 'region.library',
      hint: '纹样库：几何线点格，全部用字，或几何里混一两块字纹。',
      kind: 'select',
      label: '纹样库 Library',
      options: [...LIBRARIES],
      optionLabels: { mixed: '混合 Mixed', geometric: '几何 Geometric', glyph: '字纹 Glyphs' },
      defaultValue: 'mixed',
    },
    {
      id: 'region.scope',
      hint: '分整张照片，或只分主体（Subject Mask 抠出来），背景留底色。',
      kind: 'select',
      label: '范围 Scope',
      options: [...SCOPES],
      optionLabels: { photo: '整张照片 Whole photo', subject: '只要主体 Subject only' },
      defaultValue: 'photo',
    },
    { id: 'region.flow', hint: '纹样沿自己的方向流动。从 0 拉到 1 正好走完整数格，做循环动画用。', kind: 'range', label: '流动 Flow', min: 0, max: 1, step: 0.01, defaultValue: 0 },
    {
      id: PALETTE_PARAMETER,
      hint: '底色、纹样色和一块强调色。',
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
      id: 'lamp-mixed',
      label: '台灯 · 混合',
      inputs: { subject: 'sample:table-lamp', glyphs: '光' },
      parameters: { 'region.count': 6, 'region.simplify': 0.5, 'region.scale': 10, 'region.library': 'mixed', 'region.scope': 'photo', 'palette.preset': 'studio-white' },
    },
    {
      id: 'chair-subject',
      label: '椅子 · 只要主体',
      inputs: { subject: 'sample:chair', glyphs: '坐' },
      parameters: { 'region.count': 7, 'region.simplify': 0.35, 'region.scale': 8, 'region.library': 'geometric', 'region.scope': 'subject', 'palette.preset': 'paper-moss' },
    },
    {
      id: 'lantern-glyphs',
      label: '灯笼 · 字纹',
      inputs: { subject: 'sample:lantern', glyphs: '灯火' },
      parameters: { 'region.count': 5, 'region.simplify': 0.6, 'region.scale': 9, 'region.library': 'glyph', 'region.scope': 'subject', 'palette.preset': 'night-brass' },
    },
    {
      id: 'side-table-pixel',
      label: '边几 · 像素边',
      inputs: { subject: 'sample:side-table', glyphs: '几' },
      parameters: { 'region.count': 6, 'region.simplify': 0, 'region.scale': 6, 'region.library': 'geometric', 'region.scope': 'photo', 'palette.preset': 'signal-blue' },
    },
  ],
  loopDefault: { parameterId: 'region.flow', to: 1 },
  run: render,
  summarize: (stats) => [
    { label: 'regions', value: String(stats.regions ?? 0) },
    { label: 'glyph tiles', value: String(stats.glyphRegions ?? 0) },
    { label: 'cells', value: String(stats.cells ?? 0) },
    { label: 'svg', value: `${Math.round((stats.svgBytes ?? 0) / 1024)} KB` },
  ],
}
