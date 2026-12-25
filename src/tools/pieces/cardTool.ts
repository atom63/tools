import { photoPalettes } from '../image/palettes'
import { rgbaHref } from '../photo-print/png'
import { PALETTE_PARAMETER } from '../request'
import { toolRng } from '../seed'
import type { ToolDefinition, ToolOutput, ToolRunRequest } from '../types'
import { CARD_SHAPES, cardOutline, FLUTE_PX, FLUTES, flutes, GRAIN, grain, type CardShape } from './card'
import { cast, contrast, fmt, pictureSvg, type Box } from './draw'

const SHAPE = 'card.shape'
const TALL = 'card.tall'
const CROOKED = 'card.crooked'
const STOCK = 'card.stock'
const COLOR = 'card.color'
const CLEAR = 'card.clear'

/** How soft the page looks through a card, px: card lies close to what is under it. */
const SOFT = 1

/** How wide a card comes onto a page 1600 wide. */
const WIDE = 1080

/** What a stock is made of: whether flutes lie behind its face, how much is in its pulp, and how thick it is, px. */
const STOCKS = {
  corrugated: { fluted: true, bits: 1, thick: 5 },
  board: { fluted: false, bits: 0.8, thick: 3.4 },
  smooth: { fluted: false, bits: 0, thick: 2.2 },
} as const
type Stock = keyof typeof STOCKS

const COLORS = { brown: '#c08e58', grey: '#a8a59d', white: '#f1eee6', black: '#262422', red: '#d8402c', yellow: '#efbb2a', green: '#2f7d55', blue: '#2f56b8' } as const
type Color = keyof typeof COLORS

/** What the page turns to under the card: milk on a stock that is dark enough for it to show, else shade. */
const THROUGHS = { pale: '#ddd6cd', dark: '#17130f' } as const

/** The tiles, the same for every card of a stock. */
const tiles = new Map<string, string>()
function tile(key: string, make: () => Parameters<typeof rgbaHref>[0]) {
  const known = tiles.get(key) ?? rgbaHref(make())
  tiles.set(key, known)
  return known
}

function render(request: ToolRunRequest): ToolOutput {
  const { canvas, palette, parameters, place, seed, seedBlend } = request
  const { width, height, content } = canvas
  const number = (id: string, fallback: number, most = 1) => Math.min(most, Math.max(0, Number(parameters[id] ?? fallback)))
  const shape = CARD_SHAPES.find((item) => item === parameters[SHAPE]) ?? CARD_SHAPES[0]
  const { fluted, bits, thick } = STOCKS[parameters[STOCK] as Stock] ?? STOCKS.corrugated
  const face = COLORS[parameters[COLOR] as Color] ?? COLORS.brown
  const through = contrast(face, '#ffffff') > 1.9 ? THROUGHS.pale : THROUGHS.dark
  const clear = number(CLEAR, 0.6)
  const turn = place?.turn ?? 0

  // On a page it is cut to its frame, and the grain keeps its size however large the card is.
  const cut = place?.w && place.h ? { w: place.w, h: place.h } : { w: WIDE, h: WIDE * Math.max(0.2, number(TALL, 1.4, 3)) }
  const s = Math.min(content.w / cut.w, content.h / cut.h)
  const ink: Box = { x: content.x + (content.w - cut.w * s) / 2, y: content.y + (content.h - cut.h * s) / 2, w: cut.w * s, h: cut.h * s }
  const outline = cardOutline(shape, number(CROOKED, 0.6), toolRng(seed, seedBlend, (value) => value * 6151 + 29))
  const d = `M${outline.map(([x, y]) => `${fmt(ink.x + x * ink.w)} ${fmt(ink.y + y * ink.h)}`).join('L')}Z`

  const all = `x="0" y="0" width="${width}" height="${height}"`
  const pattern = (id: string, w: number, h: number, px: number, href: string) =>
    `<pattern id="${id}" patternUnits="userSpaceOnUse" x="${fmt(ink.x)}" y="${fmt(ink.y)}" width="${fmt(w * px * s)}" height="${fmt(h * px * s)}"><image width="${fmt(w * px * s)}" height="${fmt(h * px * s)}" preserveAspectRatio="none" href="${href}" /></pattern>`
  // A small card fills this canvas too, much enlarged: its shadow stays inside the margin.
  const near = Math.min(s, content.x / 46)
  const region = `filterUnits="userSpaceOnUse" ${all}`
  const defs = [
    cast('near', turn, { by: 3 * near, soft: 2.4 * near, dark: 0.42 }, region),
    cast('far', turn, { by: 14 * near, soft: 10 * near, dark: 0.34 }, region),
    // The shadow lies beside the card only: under it, it would grey what shows through.
    `<mask id="beside" maskUnits="userSpaceOnUse" ${all}><rect width="100%" height="100%" fill="#fff" /><path d="${d}" fill="#000" /></mask><clipPath id="cut"><path d="${d}" /></clipPath>`,
    pattern('grain', GRAIN, GRAIN, 1, tile(`grain ${bits}`, () => grain(bits))),
    fluted ? pattern('flutes', FLUTES.w, FLUTES.h, FLUTE_PX, tile('flutes', flutes)) : '',
  ].join('')

  // The cut side shows along the edges away from the light, lighter than the face where the knife opened the pulp.
  const angle = ((70 - turn) * Math.PI) / 180
  const off = (by: number) => `translate(${fmt(by * s * Math.cos(angle))} ${fmt(by * s * Math.sin(angle))})`
  const side = `<g mask="url(#beside)"><path d="${d}" filter="url(#far)" /><path d="${d}" filter="url(#near)" /><path d="${d}" fill="${face}" stroke="${face}" stroke-width="${fmt(s)}" transform="${off(thick)}" /><path d="${d}" fill="#120c06" fill-opacity=".34" transform="${off(thick)}" /><path d="${d}" fill="#fff" fill-opacity=".22" transform="${off(thick * 0.45)}" /></g>`
  const rim = (color: string, opacity: number, wide: number, by: number) => `<path d="${d}" fill="none" stroke="${color}" stroke-opacity="${opacity}" stroke-width="${fmt(wide * s)}" transform="${off(by)}" />`
  // On a page the page itself is drawn through it; alone, a ring lies under it to show that it is not solid.
  const wide = Math.min(ink.w, ink.h)
  const ring = (color: string, opacity = 1) => `<circle cx="${fmt(ink.x + ink.w * 0.6)}" cy="${fmt(ink.y + ink.h * 0.3)}" r="${fmt(wide * 0.36)}" fill="none" stroke="${color}" stroke-opacity="${fmt(opacity)}" stroke-width="${fmt(wide * 0.17)}" />`
  const under = place ? '' : ring(palette.ink)
  const flat = place ? `<rect ${all} fill="${face}" fill-opacity="${fmt(1 - clear)}" />` : `<rect ${all} fill="${face}" />${ring(through, clear)}`
  const body = `${under}${side}
<g clip-path="url(#cut)">${flat}${fluted ? `<rect ${all} fill="url(#flutes)" />` : ''}<rect ${all} fill="url(#grain)" />${rim('#fff', 0.42, 3, 0.8)}${rim('#120c06', 0.3, 2, -0.6)}</g>`
  const svg = pictureSvg(request, 'Cut card', defs, body)
  return { svg, width, height, ink, backdrop: { d, blur: SOFT * s, through: { ground: face, ink: through } }, stats: { corners: outline.length, svgBytes: svg.length } }
}

const SHAPE_LABELS: Record<CardShape, string> = {
  garment: '衣片 Garment',
  step: '缺角 Step',
  stairs: '台阶 Stairs',
  flag: '旗 Flag',
  comb: '开缝 Comb',
  bite: '楔口 Bite',
  free: '随机裁 Free cut',
}

const preset = (id: CardShape, stock: Stock, color: Color, palette: string) => ({ id, label: SHAPE_LABELS[id], inputs: {}, parameters: { [SHAPE]: id, [STOCK]: stock, [COLOR]: color, [PALETTE_PARAMETER]: palette } })

export const cardTool: ToolDefinition = {
  id: 'cut-card',
  name: '裁切卡纸 Cut Card',
  description: '一张手工裁出形状的半透明卡纸，压在大字上，下面的字透成浅色。',
  engineVersion: 'cut-card@1',
  canvas: { width: 1600, height: 2000, marginRatio: 0.08 },
  inkOnly: true,
  inputs: [],
  parameters: [
    { id: SHAPE, kind: 'select', label: '形状 Shape', hint: '随机裁：换一个 seed 就换一个形状。', options: [...CARD_SHAPES], optionLabels: SHAPE_LABELS, defaultValue: 'garment' },
    { id: TALL, kind: 'range', label: '高宽比 Proportion', hint: '高是宽的几倍。放到画面上以后由框决定。', min: 0.4, max: 2, step: 0.05, defaultValue: 1.4 },
    { id: CROOKED, kind: 'range', label: '手裁感 Crooked', hint: '0 是用尺子裁的。', min: 0, max: 1, step: 0.05, defaultValue: 0.6 },
    { id: STOCK, kind: 'select', label: '材质 Stock', options: Object.keys(STOCKS), optionLabels: { corrugated: '瓦楞 Corrugated', board: '再生纸板 Recycled board', smooth: '光面卡纸 Smooth card' }, defaultValue: 'corrugated' },
    { id: COLOR, kind: 'select', label: '颜色 Colour', options: Object.keys(COLORS), optionLabels: { brown: '棕 Brown', grey: '灰 Grey', white: '白 White', black: '黑 Black', red: '红 Red', yellow: '黄 Yellow', green: '绿 Green', blue: '蓝 Blue' }, defaultValue: 'brown' },
    { id: CLEAR, kind: 'range', label: '透出 Show-through', hint: '卡纸下面的画面有多清楚。深色卡纸透成浅色，浅色卡纸透成深色。', min: 0, max: 1, step: 0.02, defaultValue: 0.6 },
    { id: PALETTE_PARAMETER, kind: 'select', label: '配色 Palette', hint: '只有底色跟着变，卡纸是它自己的颜色。', options: photoPalettes.map((item) => item.id), optionLabels: Object.fromEntries(photoPalettes.map((item) => [item.id, item.label])), defaultValue: 'studio-white' },
  ],
  palettes: photoPalettes,
  presets: [
    preset('garment', 'corrugated', 'brown', 'studio-white'),
    preset('step', 'board', 'grey', 'ref-white-red'),
    preset('stairs', 'smooth', 'blue', 'ref-cream-blue'),
    preset('flag', 'smooth', 'red', 'studio-white'),
    preset('comb', 'smooth', 'black', 'ref-lemon-black'),
    preset('bite', 'smooth', 'yellow', 'ref-grey-black'),
    preset('free', 'corrugated', 'white', 'ref-royal-white'),
  ],
  piece: { size: (parameters, page) => { const w = Math.round((page.width * WIDE) / 1600); return { w, h: Math.min(Math.round(w * Number(parameters[TALL] ?? 1.4)), Math.round(page.height * 0.8)), turn: 0 } }, cut: TALL },
  run: render,
  summarize: (stats) => [{ label: 'svg', value: `${Math.round((stats.svgBytes ?? 0) / 1024)} KB` }],
}
