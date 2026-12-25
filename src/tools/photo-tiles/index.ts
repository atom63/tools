import { cropKey, croppedToolImage } from '../image/crop'
import { photoPalettes } from '../image/palettes'
import { loadSampleImages, loadSampleInputs } from '../image/store'
import { channels, METHOD_LABELS, secondInk, toHex } from '../photo-print'
import { FINE, photoEnds, printPhoto, type PrintMethod, type Stand } from '../photo-print/engine'
import { plateHref } from '../photo-print/png'
import { PALETTE_PARAMETER } from '../request'
import { toolRng } from '../seed'
import type { ToolDefinition, ToolOutput, ToolRunRequest } from '../types'
import { changedTiles, detailIn, details, rowsFor, TILE_CUTS, tracks, type TileCut } from './tiles'

const COLUMNS = 'tiles.columns'
const CHANGE = 'tiles.change'
const GAP = 'tiles.gap'
const METHOD = 'tiles.method'
const TONE = 'tiles.tone'
const CUT = 'tiles.cut'

/** The ways to print that hold up in a small tile. */
const METHODS = ['grit', 'copier', 'newsprint', 'stipple', 'laid'] as const satisfies readonly PrintMethod[]

const fmt = (value: number) => Number(value.toFixed(3)).toString()

function render({ canvas, palette, parameters, inputs, seed, seedBlend, draft }: ToolRunRequest): ToolOutput {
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
  const cut = TILE_CUTS.find((item) => item === parameters[CUT]) ?? TILE_CUTS[0]
  const lengths = toolRng(seed, seedBlend, (value) => value * 6151 + 23)
  // A cell that is far longer than the photo would cut what is in it to pieces, so where every cell shows it they differ less.
  const uneven = cut === 'even' ? 0 : cut === 'uneven' ? 1 : 0.4
  const across = tracks(columns, width, gap, uneven, lengths)
  const down = tracks(rows, height, gap, uneven, lengths)
  const places = details(photo.analysis)

  const detail = Math.min(1, Math.min(width, height) / 800) * (draft ? 0.5 : 1)
  const unit = Math.min(width, height) / 1200 / detail
  // The photo runs a little past the canvas, and past each cell it is laid in: its own edge, half read, would print as a line.
  // A draft leaves it as the finished picture has it, or other tiles would change while a loop plays.
  const bleed = 3 * unit * (draft ? 0.5 : 1)
  const scale = Math.max((width + 2 * bleed) / photo.width, (height + 2 * bleed) / photo.height)
  const stand = { x: (width - photo.width * scale) / 2, y: (height - photo.height * scale) / 2, s: scale }
  /** A box of the picture as shares of the photo that stands behind it. */
  const behind = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }) => [(x - stand.x) / scale / photo.width, (y - stand.y) / scale / photo.height, w / scale / photo.width, h / scale / photo.height] as const
  // Cells of the photo with next to nothing in them are the first to change.
  const much = down.flatMap(({ at: y, long: h }) => across.map(({ at: x, long: w }) => detailIn(photo.analysis, ...behind({ x, y, w, h }))))
  const most = Math.max(...much, 1e-6)
  const tiles = changedTiles(columns, rows, Math.min(1, Math.max(0, Number(parameters[CHANGE] ?? 0.4))), places, toolRng(seed, seedBlend, (value) => value * 9173 + 61), (column, row) => (cut === 'repeat' ? 0 : 1 - Math.sqrt(much[row * columns + column] / most)))
  const [ink, ground] = [channels(palette.ink), channels(palette.background)]
  // A photo is printed the right way round on any ground; for a negative it is told that the ground is the other end.
  const turned = luma(ink) > luma(ground) ? [-1, -1, -1] : [1, 1, 1]
  const second = secondInk(palette, false)
  const method = METHODS.find((item) => item === parameters[METHOD]) ?? METHODS[0]
  // Every tile is printed as the whole photo would be, or a plain backdrop would change its tone from tile to tile.
  const ends = photoEnds(photo.analysis)
  /** The photo as it stands behind a box of the picture, printed there in one ink; what the ink leaves is a flat ground. */
  const print = (left: number, top: number, w: number, h: number, at: Stand, ink: number[], ground: number[]) => {
    // Past the box on every side, where it is cut: a print that ends there fades over its last pixel, and what is under it shows as a line.
    const [x, y, wide, tall] = [left - 2 * unit, top - 2 * unit, w + 4 * unit, h + 4 * unit]
    const [across, down] = [Math.max(2, Math.ceil(wide / unit)), Math.max(2, Math.ceil(tall / unit))]
    const plates = printPhoto(photo.pixels, across, down, { x: (at.x - x) / unit, y: (at.y - y) / unit, s: at.s / unit }, undefined, { method, subject: false, detail, tone: Number(parameters[TONE] ?? 0), cell: 1, seed, ink, ground, ends })
    return plates.map(({ cover, color, smooth }) => `<image x="${fmt(x)}" y="${fmt(y)}" width="${fmt(across * unit)}" height="${fmt(down * unit)}" preserveAspectRatio="none" href="${plateHref(cover, across * FINE, down * FINE, toHex(color), smooth)}" />`).join('')
  }
  // With no gap between them a tile reaches a hair under the next, or the ground would show as a line where two inked tiles meet.
  const lap = gap < 1 ? 1.5 : 0
  const box = (column: number, row: number, span = 1) => {
    const [left, right, top, foot] = [across[column], across[column + span - 1], down[row], down[row + span - 1]]
    return { x: left.at, y: top.at, w: right.at + right.long - left.at + lap, h: foot.at + foot.long - top.at + lap }
  }
  // Where the photo has its middle, by what there is to see in it: a cell that shows all of it again is laid on that.
  const middle = places.length ? ([0, 1].map((axis) => places.reduce((sum, place) => sum + place[axis], 0) / places.length) as [number, number]) : ([0.5, 0.5] as [number, number])
  // A detail never runs past the photo's edge.
  const from = (share: number, long: number, start: number, room: number) => Math.min(start, Math.max(start + room - long, start + room / 2 - share * long))
  /** The photo behind one cell: as it stands behind all of them, or, repeated, filling the cell. */
  const standIn = (there: ReturnType<typeof box>, [i, j]: [number, number], zoom: number) => {
    const [x, y, w, h] = [there.x - bleed, there.y - bleed, there.w + 2 * bleed, there.h + 2 * bleed]
    const s = (cut === 'repeat' ? Math.max(w / photo.width, h / photo.height) : scale) * zoom
    return { s, x: from(i, photo.width * s, x, w), y: from(j, photo.height * s, y, h) }
  }
  const path = ({ x, y, w, h }: ReturnType<typeof box>) => `M${fmt(x)} ${fmt(y)}h${fmt(w)}v${fmt(h)}h${fmt(-w)}Z`

  const taken = new Set(tiles.flatMap(({ column, row, span }) => Array.from({ length: span * span }, (_, i) => `${column + (i % span)} ${row + Math.floor(i / span)}`)))
  const kept = Array.from({ length: columns * rows }, (_, i) => [i % columns, Math.floor(i / columns)]).filter(([column, row]) => !taken.has(`${column} ${row}`))
  // Repeated, each cell is cut by itself, or the last unit of its print would lie on the next.
  const defs = cut === 'repeat' ? kept.map((cell, index) => `<clipPath id="pt-kept-${index}"><path d="${path(box(cell[0], cell[1]))}" /></clipPath>`) : [`<clipPath id="pt-kept"><path d="${kept.map(([column, row]) => path(box(column, row))).join('') || 'M0 0'}" /></clipPath>`]
  const changed = tiles.map(({ column, row, span, look, at, zoom = 1 }, index) => {
    const there = box(column, row, span)
    const flat = second ?? ink
    // The page's ground is printed on in its ink; a tile in the second colour takes whichever of the two reads on it.
    const over = Math.abs(luma(ink) - luma(flat)) >= Math.abs(luma(ground) - luma(flat)) ? ink : ground
    const [under, printed] = look === 'negative' ? [ink, ground] : look === 'second' ? [flat, second ? over : ground] : look === 'flat' ? [flat, undefined] : [ground, ink]
    const stands = at || cut === 'repeat' ? standIn(there, at ?? middle, zoom) : stand
    defs.push(`<clipPath id="pt-${index}"><path d="${path(there)}" /></clipPath>`)
    const base = look === 'close' ? '' : `<path d="${path(there)}" fill="${toHex(under)}" />`
    return `<g clip-path="url(#pt-${index})">${base}${printed ? print(there.x, there.y, there.w, there.h, stands, printed, look === 'negative' ? turned : under) : ''}</g>`
  })
  const again = () => kept.map(([column, row], index) => {
    const there = box(column, row)
    return `<g clip-path="url(#pt-kept-${index})">${print(there.x, there.y, there.w, there.h, standIn(there, middle, 1), ink, ground)}</g>`
  }).join('')
  const whole = kept.length ? (cut === 'repeat' ? again() : `<g clip-path="url(#pt-kept)">${print(0, 0, width, height, stand, ink, ground)}</g>`) : ''
  const out = svg(`<defs>${defs.join('')}</defs>\n${whole}\n${changed.join('\n')}`)
  return { svg: out, ...size, stats: { tiles: columns * rows, changed: taken.size, missingImage: 0, svgBytes: out.length } }
}

const luma = ([r, g, b]: number[]) => 0.3 * r + 0.59 * g + 0.11 * b

const CUT_LABELS: Record<TileCut, string> = { even: '等分 Even', uneven: '不等分 Uneven', repeat: '重复 Repeated' }

export const photoTilesTool: ToolDefinition = {
  id: 'photo-tiles',
  name: '宫格照片 Photo Tiles',
  description: '一张照片切成宫格，用一两种油墨印：有的格子留在原位，有的换成特写、反色或色块。',
  engineVersion: 'photo-tiles@1',
  canvas: { width: 1600, height: 2000, marginRatio: 0 },
  ratios: ['4:5', '3:4', '1:1', '16:9', '9:16'],
  inkOnly: true,
  drafts: true,
  async prepare(loadAsset) {
    await loadSampleImages(loadAsset)
  },
  prepareFor: (_parameters, loadAsset, inputs) => loadSampleInputs(inputs ?? {}, loadAsset),
  inputs: [{ id: 'subject', kind: 'image', label: '照片 Photo', defaultValue: 'sample:chair' }],
  parameters: [
    { id: COLUMNS, kind: 'range', label: '列数 Columns', hint: '横向切成几格，行数跟着算。', min: 2, max: 10, step: 1, defaultValue: 5 },
    { id: CUT, kind: 'select', label: '切法 Cut', hint: '等分、不等分，或者每格都是整张照片。', options: [...TILE_CUTS], optionLabels: CUT_LABELS, defaultValue: 'even' },
    { id: CHANGE, kind: 'range', label: '替换 Changed', hint: '多少格子换成特写、反色或色块。0 是完整的照片。', min: 0, max: 1, step: 0.05, defaultValue: 0.4 },
    { id: GAP, kind: 'range', label: '缝 Gap', hint: '格子之间露出多少底色。', min: 0, max: 40, step: 1, defaultValue: 8 },
    { id: METHOD, kind: 'select', label: '印法 Method', options: [...METHODS], optionLabels: Object.fromEntries(METHODS.map((method) => [method, METHOD_LABELS[method]])), defaultValue: 'grit' },
    { id: TONE, kind: 'range', label: '墨量 Ink', hint: '往右墨更多，往左露出更多纸。', min: -1, max: 1, step: 0.05, defaultValue: 0 },
    { id: PALETTE_PARAMETER, kind: 'select', label: '配色 Palette', hint: '墨色、第二色和底色。', options: photoPalettes.map((preset) => preset.id), optionLabels: Object.fromEntries(photoPalettes.map((preset) => [preset.id, preset.label])), defaultValue: photoPalettes[0].id },
  ],
  palettes: photoPalettes,
  presets: [
    { id: 'runner', label: '奔跑 · 五列', inputs: { subject: 'sample:runner' }, parameters: { [PALETTE_PARAMETER]: 'ref-orange-black' } },
    { id: 'swimmer', label: '游泳的人 · 蓝', inputs: { subject: 'sample:swimmer' }, parameters: { [COLUMNS]: 4, [PALETTE_PARAMETER]: 'ref-cream-blue' } },
    { id: 'dancer', label: '舞者 · 两列', inputs: { subject: 'sample:dancer' }, parameters: { [COLUMNS]: 2, [CHANGE]: 1, [GAP]: 20, [PALETTE_PARAMETER]: 'ref-pink-black' } },
    { id: 'wave', label: '浪 · 细格', inputs: { subject: 'sample:wave' }, parameters: { [COLUMNS]: 8, [GAP]: 3, [METHOD]: 'newsprint', [PALETTE_PARAMETER]: 'ref-royal-white' } },
    { id: 'crowd', label: '重复 · 奔跑', inputs: { subject: 'sample:runner' }, parameters: { [CUT]: 'repeat', [COLUMNS]: 4, [CHANGE]: 0.35, [GAP]: 0, [PALETTE_PARAMETER]: 'ref-lemon-black' } },
    { id: 'uneven', label: '不等分 · 楼梯', inputs: { subject: 'sample:stair' }, parameters: { [CUT]: 'uneven', [COLUMNS]: 4, [CHANGE]: 0.5, [GAP]: 6, [PALETTE_PARAMETER]: 'ref-rose-cream' } },
  ],
  run: render,
  summarize: (stats) => [
    { label: 'tiles', value: String(stats.tiles ?? 0) },
    { label: 'changed', value: String(stats.changed ?? 0) },
  ],
}
