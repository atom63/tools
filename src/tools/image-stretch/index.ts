import { getGlyphFont, loadGlyphFont } from '../glyph-fill/font'
import { renderGlyphText } from '../glyph-fill/text'
import { loadSampleImages, SAMPLE_IMAGES } from '../image/store'
import { photoPalettes } from '../image/palettes'
import { resolveSubject } from '../mask'
import { createOccupancy, stampRect, stampSubject } from '../occupancy'
import { PALETTE_PARAMETER } from '../request'
import type { ToolDefinition, ToolOutput, ToolRunRequest } from '../types'
import { computeStretch, placeSubject } from './engine'

const OVERLAYS = ['none', 'marks', 'label'] as const
type Overlay = (typeof OVERLAYS)[number]

function num(value: unknown, fallback: number) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function fmt(value: number, digits = 2) {
  return Number(value.toFixed(digits)).toString()
}

const DIGITS = '〇一二三四五六七八九'

/** 1 → 一, 12 → 十二, 20 → 二十, 35 → 三十五 (enough for any cell count here). */
function chineseOrdinal(value: number) {
  if (value < 10) return DIGITS[value]
  const tens = Math.floor(value / 10)
  const ones = value % 10
  return `${tens > 1 ? DIGITS[tens] : ''}十${ones ? DIGITS[ones] : ''}`
}

function emptyOutput(request: ToolRunRequest, reason: string) {
  const { canvas, palette } = request
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}" role="img" aria-label="${reason}"><rect width="100%" height="100%" fill="${palette.background}" /></svg>`
  return { svg, width: canvas.width, height: canvas.height, stats: { cells: 0, stretched: 0, maskArea: 0, missingImage: 1, svgBytes: svg.length } }
}

function render(request: ToolRunRequest): ToolOutput {
  const { canvas, palette, parameters, inputs, seed } = request
  const subject = resolveSubject(inputs, 'subject')
  if (!subject) return emptyOutput(request, 'Image stretch: no image')

  const placement = placeSubject(subject, canvas.content)
  const overlay = (OVERLAYS as readonly string[]).includes(String(parameters['stretch.overlay'])) ? (parameters['stretch.overlay'] as Overlay) : 'label'
  const { cells, stretched } = computeStretch(subject, placement, {
    depth: num(parameters['stretch.depth'], 5),
    share: num(parameters['stretch.share'], 0.55),
    reach: num(parameters['stretch.reach'], 0.75),
    direction: num(parameters['stretch.direction'], 0.5),
    seed,
    seedBlend: request.seedBlend,
  })

  const { image } = subject
  const { s } = placement
  // Image-space coordinates of a canvas point.
  const ix = (x: number) => (x - placement.x) / s
  const iy = (y: number) => (y - placement.y) / s

  const smears = cells
    .filter((cell) => cell.smear)
    .map((cell) => {
      const smear = cell.smear!
      const { region } = smear
      // Sample half a canvas pixel inside the region, as a slit half an image pixel wide.
      const sample = smear.slit + 0.5 * smear.direction
      const viewBox =
        smear.axis === 'h'
          ? `${fmt(ix(sample) - 0.25)} ${fmt(iy(region.y))} 0.5 ${fmt(region.h / s)}`
          : `${fmt(ix(region.x))} ${fmt(iy(sample) - 0.25)} ${fmt(region.w / s)} 0.5`
      return `<rect x="${region.x}" y="${region.y}" width="${region.w}" height="${region.h}" fill="${palette.background}" /><svg x="${region.x}" y="${region.y}" width="${region.w}" height="${region.h}" viewBox="${viewBox}" preserveAspectRatio="none"><use href="#is-cut" /></svg>`
    })
    .join('')

  // Annotation: corner ticks on each pulled cell (no full grid), and optionally a
  // Chinese ordinal + direction + pull ratio set in the glyph font as paths.
  let overlaySvg = ''
  if (overlay !== 'none') {
    // Annotation weights follow the short side, so they read the same at every ratio.
    const short = Math.min(canvas.width, canvas.height)
    const stroke = Math.max(1.5, short / 900)
    const ticks = cells
      .filter((cell) => cell.smear)
      .map((cell) => {
        const t = Math.max(6, Math.min(cell.w, cell.h) * 0.14)
        const { x, y, w, h } = cell
        return `M${fmt(x)} ${fmt(y + t)}V${fmt(y)}H${fmt(x + t)}M${fmt(x + w - t)} ${fmt(y)}H${fmt(x + w)}V${fmt(y + t)}M${fmt(x + w)} ${fmt(y + h - t)}V${fmt(y + h)}H${fmt(x + w - t)}M${fmt(x + t)} ${fmt(y + h)}H${fmt(x)}V${fmt(y + h - t)}`
      })
      .join('')
    overlaySvg += `<path d="${ticks}" fill="none" stroke="${palette.accent}" stroke-width="${fmt(stroke)}" stroke-linecap="square" />`
    const font = getGlyphFont()
    if (overlay === 'label' && font) {
      const size = Math.round(short / 64)
      const labels = cells
        .filter((cell) => cell.smear && cell.w > size * 6 && cell.h > size * 2.6)
        .map((cell) => {
          const smear = cell.smear!
          const span = smear.axis === 'h' ? cell.w : cell.h
          const pulled = smear.axis === 'h' ? smear.region.w : smear.region.h
          const ratio = span / Math.max(1, span - pulled)
          const text = `${chineseOrdinal(smear.index)}${smear.axis === 'h' ? '横' : '竖'} ×${ratio >= 10 ? Math.round(ratio) : ratio.toFixed(1)}`
          return renderGlyphText(font, text, { x: cell.x + cell.w - size * 0.5, y: cell.y + cell.h - size * 0.55, size, anchor: 'end' })
        })
        .join('')
      // A halo in the ground colour keeps labels readable over dark smears (stroke width in font units).
      const halo = (size * 0.22) / (size / font.unitsPerEm)
      // Halo first as its own pass, so one glyph's halo never covers the glyph before it.
      overlaySvg += `<g fill="none" stroke="${palette.background}" stroke-width="${fmt(halo)}" stroke-linejoin="round">${labels}</g><g fill="${palette.ink}">${labels}</g>`
    }
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}" role="img" aria-label="Image stretch">
<defs>
<image id="is-src" width="${image.width}" height="${image.height}" preserveAspectRatio="none" href="${subject.href}" />
<clipPath id="is-subject" clipPathUnits="userSpaceOnUse"><path clip-rule="evenodd" d="${subject.path}" /></clipPath>
<g id="is-cut" clip-path="url(#is-subject)"><use href="#is-src" /></g>
</defs>
<rect width="100%" height="100%" fill="${palette.background}" />
<g transform="translate(${fmt(placement.x)} ${fmt(placement.y)}) scale(${fmt(s, 5)})"><use href="#is-cut" /></g>
${smears}
${overlaySvg}
</svg>`

  const occupancy = createOccupancy(canvas.width, canvas.height)
  stampSubject(occupancy, subject, placement)
  for (const cell of cells) if (cell.smear) stampRect(occupancy, cell.smear.region.x, cell.smear.region.y, cell.smear.region.w, cell.smear.region.h)
  return {
    svg,
    occupancy,
    width: canvas.width,
    height: canvas.height,
    stats: {
      cells: cells.length,
      stretched,
      maskArea: Number(subject.mask.area.toFixed(3)),
      tolerance: subject.mask.tolerance,
      missingImage: 0,
      svgBytes: svg.length,
    },
  }
}

export const imageStretchTool: ToolDefinition = {
  id: 'image-stretch',
  name: '图像拉伸 Image Stretch',
  description: '先抠出主体，再把主体切成网格，挑一部分格子沿一条像素缝拉长。',
  engineVersion: 'image-stretch@2',
  canvas: { width: 1600, height: 2000, marginRatio: 0.07 },
  ratios: ['4:5', '3:4', '1:1', '16:9', '9:16'],
  async prepare(loadAsset) {
    await Promise.all([loadSampleImages(loadAsset), loadGlyphFont(loadAsset)])
  },
  inputs: [{ id: 'subject', kind: 'image', label: '主体图片 Subject', defaultValue: SAMPLE_IMAGES[0].key }],
  parameters: [
    { id: 'stretch.depth', hint: '画面递归切几刀。多 = 碎而密的条带，少 = 几大块。', kind: 'range', label: '切分层数 Cuts', min: 2, max: 9, step: 1, defaultValue: 5 },
    { id: 'stretch.share', hint: '被拉丝的格子占几成。0 原图不动，1 全部拉开。', kind: 'range', label: '拉丝占比 Share', min: 0, max: 1, step: 0.05, defaultValue: 0.55 },
    { id: 'stretch.reach', hint: '每格从切口拉出的长度，占格子的比例。', kind: 'range', label: '拉丝长度 Reach', min: 0.1, max: 1, step: 0.05, defaultValue: 0.75 },
    { id: 'stretch.direction', hint: '拉丝方向的比例：0 全竖向，1 全横向，中间混合。', kind: 'range', label: '竖 ↔ 横 Direction', min: 0, max: 1, step: 0.05, defaultValue: 0.5 },
    {
      id: 'stretch.overlay',
      hint: '在拉丝格上加角码或序号倍率标注，做成说明图的感觉。',
      kind: 'select',
      label: '标注 Marks',
      options: [...OVERLAYS],
      optionLabels: { none: '无 None', marks: '角码 Corner ticks', label: '角码 + 序号倍率 Ticks + ratio' },
      defaultValue: 'label',
    },
    {
      id: PALETTE_PARAMETER,
      hint: '底色和标注颜色。',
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
      id: 'chair',
      label: '椅子 · 横拉',
      inputs: { subject: 'sample:chair' },
      parameters: { 'stretch.depth': 5, 'stretch.share': 0.55, 'stretch.reach': 0.8, 'stretch.direction': 0.85, 'stretch.overlay': 'label', 'palette.preset': 'paper-moss' },
    },
    {
      id: 'table-lamp',
      label: '台灯 · 竖拉',
      inputs: { subject: 'sample:table-lamp' },
      parameters: { 'stretch.depth': 6, 'stretch.share': 0.5, 'stretch.reach': 0.7, 'stretch.direction': 0.15, 'stretch.overlay': 'marks', 'palette.preset': 'studio-white' },
    },
    {
      id: 'pendant',
      label: '吊灯 · 混合',
      inputs: { subject: 'sample:pendant' },
      parameters: { 'stretch.depth': 7, 'stretch.share': 0.45, 'stretch.reach': 0.65, 'stretch.direction': 0.5, 'stretch.overlay': 'label', 'palette.preset': 'signal-blue' },
    },
    {
      id: 'lantern',
      label: '灯笼 · 夜',
      inputs: { subject: 'sample:lantern' },
      parameters: { 'stretch.depth': 6, 'stretch.share': 0.35, 'stretch.reach': 0.7, 'stretch.direction': 0.25, 'stretch.overlay': 'none', 'palette.preset': 'night-brass' },
    },
  ],
  loopDefault: { parameterId: 'stretch.reach', to: 0.1 },
  run: render,
  summarize: (stats) => [
    { label: 'stretched', value: `${stats.stretched ?? 0} / ${stats.cells ?? 0}` },
    { label: 'subject', value: `${Math.round((stats.maskArea ?? 0) * 100)}%` },
    { label: 'tolerance', value: String(stats.tolerance ?? 0) },
    { label: 'svg', value: `${Math.round((stats.svgBytes ?? 0) / 1024)} KB` },
  ],
}
