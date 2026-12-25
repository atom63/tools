import { cropKey, croppedToolImage } from '../image/crop'
import { photoPalettes } from '../image/palettes'
import { loadSampleImages, loadSampleInputs } from '../image/store'
import { channels, METHOD_LABELS, secondInk, toHex } from '../photo-print'
import { FINE, photoEnds, printPhoto, type PrintMethod, type Stand } from '../photo-print/engine'
import { plateHref } from '../photo-print/png'
import { PALETTE_PARAMETER } from '../request'
import { toolRng } from '../seed'
import type { ToolDefinition, ToolOutput, ToolRunRequest } from '../types'
import { changedTiles, details, rowsFor } from './tiles'

const COLUMNS = 'tiles.columns'
const CHANGE = 'tiles.change'
const GAP = 'tiles.gap'
const METHOD = 'tiles.method'
const TONE = 'tiles.tone'
const CELL = 'tiles.cell'

/** The ways to print that hold up in a small tile. */
const METHODS = ['grit', 'copier', 'newsprint', 'stipple', 'laid'] as const satisfies readonly PrintMethod[]

const fmt = (value: number) => Number(value.toFixed(3)).toString()

function render({ canvas, palette, parameters, inputs, seed, seedBlend }: ToolRunRequest): ToolOutput {
  const { width, height } = canvas
  const size = { width, height }
  const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Photo tiles">
<rect width="100%" height="100%" fill="${palette.background}" />
${body}
</svg>`
  const photo = croppedToolImage(inputs.subject, inputs[cropKey('subject')])
  if (!photo) {
    const empty = svg('')
    return { svg: empty, ...size, stats: { tiles: 0, changed: 0, missingImage: 1, svgBytes: empty.length } }
  }
  const columns = Math.min(10, Math.max(2, Math.round(Number(parameters[COLUMNS] ?? 5))))
  const rows = rowsFor(columns, width, height)
  const gap = Math.max(0, Number(parameters[GAP] ?? 8))
  // The outer tiles run to the edge: on a page the frame is the edge.
  const [w, h] = [(width - gap * (columns - 1)) / columns, (height - gap * (rows - 1)) / rows]
  const places = details(photo.analysis)
  const tiles = changedTiles(columns, rows, Math.min(1, Math.max(0, Number(parameters[CHANGE] ?? 0.4))), places, toolRng(seed, seedBlend, (value) => value * 9173 + 61))

  const detail = Math.min(1, Math.min(width, height) / 800)
  const unit = Math.min(width, height) / 1200 / detail
  const scale = Math.max(width / photo.width, height / photo.height)
  const stand = { x: (width - photo.width * scale) / 2, y: (height - photo.height * scale) / 2, s: scale }
  const [ink, ground] = [channels(palette.ink), channels(palette.background)]
  // A photo is printed the right way round on any ground; for a negative it is told that the ground is the other end.
  const turned = luma(ink) > luma(ground) ? [-1, -1, -1] : [1, 1, 1]
  const second = secondInk(palette, false)
  const method = METHODS.find((item) => item === parameters[METHOD]) ?? METHODS[0]
  // Every tile is printed as the whole photo would be, or a plain backdrop would change its tone from tile to tile.
  const ends = photoEnds(photo.analysis)
  /** The photo as it stands behind a box of the picture, printed there in one ink; what the ink leaves is a flat ground. */
  const print = (x: number, y: number, wide: number, tall: number, at: Stand, ink: number[], ground: number[]) => {
    const [across, down] = [Math.max(2, Math.ceil(wide / unit)), Math.max(2, Math.ceil(tall / unit))]
    const plates = printPhoto(photo.pixels, across, down, { x: (at.x - x) / unit, y: (at.y - y) / unit, s: at.s / unit }, undefined, { method, subject: false, detail, tone: Number(parameters[TONE] ?? 0), cell: Number(parameters[CELL] ?? 1), seed, ink, ground, ends })
    return plates.map(({ cover, color, smooth }) => `<image x="${fmt(x)}" y="${fmt(y)}" width="${fmt(across * unit)}" height="${fmt(down * unit)}" preserveAspectRatio="none" href="${plateHref(cover, across * FINE, down * FINE, toHex(color), smooth)}" />`).join('')
  }
  const box = (column: number, row: number, span = 1) => ({ x: column * (w + gap), y: row * (h + gap), w: w * span + gap * (span - 1), h: h * span + gap * (span - 1) })
  const path = ({ x, y, w, h }: ReturnType<typeof box>) => `M${fmt(x)} ${fmt(y)}h${fmt(w)}v${fmt(h)}h${fmt(-w)}Z`

  const taken = new Set(tiles.flatMap(({ column, row, span }) => Array.from({ length: span * span }, (_, i) => `${column + (i % span)} ${row + Math.floor(i / span)}`)))
  const kept = Array.from({ length: columns * rows }, (_, i) => [i % columns, Math.floor(i / columns)]).filter(([column, row]) => !taken.has(`${column} ${row}`))
  const defs = [`<clipPath id="pt-kept"><path d="${kept.map(([column, row]) => path(box(column, row))).join('') || 'M0 0'}" /></clipPath>`]
  const changed = tiles.map(({ column, row, span, look, at, zoom = 1 }, index) => {
    const there = box(column, row, span)
    const flat = second ?? ink
    // The page's ground is printed on in its ink; a tile in the second colour takes whichever of the two reads on it.
    const over = Math.abs(luma(ink) - luma(flat)) >= Math.abs(luma(ground) - luma(flat)) ? ink : ground
    const [under, printed] = look === 'negative' ? [ink, ground] : look === 'second' ? [flat, second ? over : ground] : look === 'flat' ? [flat, undefined] : [ground, ink]
    const s = stand.s * zoom
    // A detail never runs past the photo's edge.
    const from = (share: number, long: number, start: number, room: number) => Math.min(start, Math.max(start + room - long * s, start + room / 2 - share * long * s))
    const stands = at ? { s, x: from(at[0], photo.width, there.x, there.w), y: from(at[1], photo.height, there.y, there.h) } : stand
    defs.push(`<clipPath id="pt-${index}"><path d="${path(there)}" /></clipPath>`)
    const base = look === 'close' ? '' : `<path d="${path(there)}" fill="${toHex(under)}" />`
    return `<g clip-path="url(#pt-${index})">${base}${printed ? print(there.x, there.y, there.w, there.h, stands, printed, look === 'negative' ? turned : under) : ''}</g>`
  })
  const out = svg(`<defs>${defs.join('')}</defs>\n${kept.length ? `<g clip-path="url(#pt-kept)">${print(0, 0, width, height, stand, ink, ground)}</g>` : ''}\n${changed.join('\n')}`)
  return { svg: out, ...size, stats: { tiles: columns * rows, changed: taken.size, missingImage: 0, svgBytes: out.length } }
}

const luma = ([r, g, b]: number[]) => 0.3 * r + 0.59 * g + 0.11 * b

export const photoTilesTool: ToolDefinition = {
  id: 'photo-tiles',
  name: '宫格照片 Photo Tiles',
  description: '一张照片切成宫格，用一两种油墨印：有的格子留在原位，有的换成特写、反色或色块。',
  engineVersion: 'photo-tiles@1',
  canvas: { width: 1600, height: 2000, marginRatio: 0 },
  ratios: ['4:5', '3:4', '1:1', '16:9', '9:16'],
  inkOnly: true,
  async prepare(loadAsset) {
    await loadSampleImages(loadAsset)
  },
  prepareFor: (_parameters, loadAsset, inputs) => loadSampleInputs(inputs ?? {}, loadAsset),
  inputs: [{ id: 'subject', kind: 'image', label: '照片 Photo', defaultValue: 'sample:chair' }],
  parameters: [
    { id: COLUMNS, kind: 'range', label: '列数 Columns', hint: '横向切成几格，行数按方格算。', min: 2, max: 10, step: 1, defaultValue: 5 },
    { id: CHANGE, kind: 'range', label: '替换 Changed', hint: '多少格子换成特写、反色或色块。0 是完整的照片。', min: 0, max: 1, step: 0.05, defaultValue: 0.4 },
    { id: GAP, kind: 'range', label: '缝 Gap', hint: '格子之间露出多少底色。', min: 0, max: 40, step: 1, defaultValue: 8 },
    { id: METHOD, kind: 'select', label: '印法 Method', options: [...METHODS], optionLabels: Object.fromEntries(METHODS.map((method) => [method, METHOD_LABELS[method]])), defaultValue: 'grit' },
    { id: TONE, kind: 'range', label: '墨量 Ink', hint: '往右墨更多，往左露出更多纸。', min: -1, max: 1, step: 0.05, defaultValue: 0 },
    { id: CELL, kind: 'range', label: '颗粒 Grain size', hint: '颗粒和网点的大小。', min: 0.5, max: 4, step: 0.1, defaultValue: 1 },
    { id: PALETTE_PARAMETER, kind: 'select', label: '配色 Palette', hint: '墨色、第二色和底色。', options: photoPalettes.map((preset) => preset.id), optionLabels: Object.fromEntries(photoPalettes.map((preset) => [preset.id, preset.label])), defaultValue: photoPalettes[0].id },
  ],
  palettes: photoPalettes,
  presets: [
    { id: 'runner', label: '奔跑 · 五列', inputs: { subject: 'sample:runner' }, parameters: { [PALETTE_PARAMETER]: 'ref-orange-black' } },
    { id: 'swimmer', label: '游泳的人 · 蓝', inputs: { subject: 'sample:swimmer' }, parameters: { [COLUMNS]: 4, [PALETTE_PARAMETER]: 'ref-cream-blue' } },
    { id: 'dancer', label: '舞者 · 两列', inputs: { subject: 'sample:dancer' }, parameters: { [COLUMNS]: 2, [CHANGE]: 1, [GAP]: 20, [PALETTE_PARAMETER]: 'ref-pink-black' } },
    { id: 'wave', label: '浪 · 细格', inputs: { subject: 'sample:wave' }, parameters: { [COLUMNS]: 8, [GAP]: 3, [METHOD]: 'newsprint', [PALETTE_PARAMETER]: 'ref-royal-white' } },
  ],
  run: render,
  summarize: (stats) => [
    { label: 'tiles', value: String(stats.tiles ?? 0) },
    { label: 'changed', value: String(stats.changed ?? 0) },
  ],
}
