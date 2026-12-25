import { isCjk } from '../layout/typeset'
import { LIGHT } from '../../surface/surface'
import { photoPalettes } from '../image/palettes'
import { rgbaHref } from '../photo-print/png'
import { PALETTE_PARAMETER } from '../request'
import type { ToolDefinition, ToolInputValues, ToolOutput, ToolParameterValues, ToolRunRequest } from '../types'
import { cast, contrast, fmt, pictureSvg, shadowRoom, type Box } from './draw'
import { loadedPlate, loadPlates } from './plates'
import { pulp, vellum } from './skin'
import { drawWords, fitSize, loadWords, setWords, type SetWords } from './words'

/** Round the sheet, for its shadow; a share of the canvas's short side. */
const MARGIN = 0.07

/** The tile of pulp: its side in px, and how large a px of it is on a sheet 1600 wide. */
const PULP = 384
const TOOTH = 1.7

const FOLLOW = 'sheet.follow'
const COVER = 'sheet.cover'
const SOFT = 'sheet.soft'
const THICK = 'sheet.thick'
const STOCK = 'sheet.stock'
const TYPE = 'sheet.type'

/** The sheet by its weight: how thick its edge is and how high it lies (`edge`), and what that does to the blur and the cover. */
const WEIGHTS = {
  thin: { edge: 0.1, blur: 0.55, cover: -0.1 },
  medium: { edge: 0.5, blur: 1, cover: 0 },
  thick: { edge: 1, blur: 1.8, cover: 0.12 },
} as const

const STOCKS = { white: '#ffffff', warm: '#fbf6e6', cool: '#eef3f7' } as const

const FIELDS = ['title', 'latin', 'list', 'note', 'mark'] as const
type Field = (typeof FIELDS)[number]

const lines = (text: string) => text.split('\n').map((line) => line.trim()).filter(Boolean)
const cjk = (text: string) => [...text].some(isCjk)

type PageText = { text: string; size: number }

/** The page's texts, the largest first, as the words of a sheet about the same thing. */
export function sheetWords(texts: PageText[]): Record<Field, string> {
  const words: Record<Field, string> = { title: '', latin: '', list: '', note: '', mark: '' }
  const said = texts.map(({ text, size }) => ({ text: lines(text).join('\n'), size })).filter(({ text }) => text)
  if (!said.length) return words
  // A title broken over lines, or into texts of one size, for the poster stands in one line here.
  const isTitle = ({ text, size }: PageText) => size > said[0].size * 0.95 && cjk(text) === cjk(said[0].text)
  const first = said.filter(isTitle).map(({ text }) => text).join('\n')
  const rest = said.filter((item) => !isTitle(item)).map(({ text }) => text)
  words.title = lines(first).join(cjk(first) ? '' : ' ')
  const used = new Set<string>()
  const take = (field: 'latin' | 'list', fits: (text: string) => boolean) => {
    const text = rest.find((item) => !used.has(item) && fits(item))
    if (!text) return
    used.add(text)
    words[field] = text
  }
  take('list', (text) => lines(text).length >= 3)
  take('latin', (text) => !cjk(text) && /[a-z]/i.test(text) && lines(text).join(' ').length <= 40)
  words.latin = lines(words.latin).join(' ')
  words.note = rest.filter((text) => !used.has(text)).slice(0, 4).join('\n')
  return words
}

/** What a sheet on a page says: its own words, and where it has none and follows the page, the page's. */
function followed(inputs: ToolInputValues, parameters: ToolParameterValues, page: PageText[]): ToolInputValues {
  if (parameters[FOLLOW] === false) return inputs
  const words = sheetWords(page)
  return { ...inputs, ...Object.fromEntries(FIELDS.map((field) => [field, inputs[field]?.trim() ? inputs[field] : words[field]])) }
}

/**
 * The sheet's own layout, in px of a sheet 1600 wide: the title over its full width, the small line under it, the rows
 * and the note standing on the foot, a large mark at the lower right. Whatever is missing leaves its room to the rest.
 * On a low sheet the rows would end up smaller than the note, so there they stand at the right, `beside` the title, if
 * that makes them larger. `rows` in the answer is the size they are set at.
 */
export function arrange(inputs: ToolInputValues, w: number, h: number, beside = false): { sets: SetWords[]; over: number; rows: number } {
  const m = 110
  const room: Box = { x: m, y: m, w: w - 2 * m, h: h - 2 * m }
  const sets: SetWords[] = []
  const put = (set: SetWords | undefined) => {
    if (set) sets.push(set)
    return set
  }
  let top = room.y
  let foot = room.y + room.h
  const across = beside ? room.w * 0.54 : room.w
  const text = (field: Field) => lines(inputs[field] ?? '').join('\n')

  const title = { text: text('title'), heavy: true, leading: 1.08 }
  const set = put(setWords({ ...title, size: fitSize(title, across, h * 0.3, h * 0.24) }, { ...room, h: 1e6 }))
  if (set) top = set.box.y + set.box.h + 60
  const latin = { text: text('latin') }
  const under = put(setWords({ ...latin, size: fitSize(latin, across, 200, 84) }, { ...room, y: top, h: 1e6 }))
  if (under) top = under.box.y + under.box.h + 60
  const middle = top + 40

  const mark = { text: text('mark'), heavy: true, align: 'end', anchor: 'end' } as const
  const large = put(setWords({ ...mark, size: fitSize(mark, room.w * 0.36, (foot - middle) * 0.42, h * 0.32) }, room))
  const left = Math.min(across, large ? room.w - large.box.w - 80 : room.w)

  const note = { text: text('note'), leading: 1.4 }
  const small = put(setWords({ ...note, anchor: 'end', size: fitSize(note, left, (foot - middle) * 0.3, 60) }, { ...room, w: left }))
  if (small) foot = small.box.y - 90

  let rowSize = 0
  const rows = lines(inputs.list ?? '')
  if (rows.length) {
    // Two spaces or a tab part a row into two columns, as a timetable has them.
    const cells = rows.map((row) => row.split(/\t+|\s{2,}/))
    const columns = [cells.map((row) => row[0]), cells.map((row) => row.slice(1).join(' '))].map((column) => ({ text: column.join('\n'), heavy: true, leading: 1.3 }))
    const two = cells.some((row) => row.length > 1)
    const from = beside ? room.x + room.w * 0.6 : room.x
    const wide = beside ? room.w * 0.4 : left
    const [head, end] = beside ? [room.y, large ? large.box.y - 60 : room.y + room.h] : [middle, foot]
    const [first, second] = two ? [wide * 0.36, wide * 0.58] : [wide, 0]
    const step = Math.min((end - head) / (rows.length * 1.3), set ? 120 : 150)
    const size = Math.min(step, ...columns.slice(0, two ? 2 : 1).map((column, i) => widest(column.text, i ? second : first)))
    rowSize = size
    if (!beside && size < SMALLEST) {
      // Where a long line keeps them small, a narrower column would only make it worse.
      const other = arrange(inputs, w, h, true)
      if (other.rows > size) return other
    }
    // One row at a time, so an empty cell keeps its place.
    const start = Math.max(head, set && !beside ? end - rows.length * size * 1.3 : head)
    cells.forEach((row, index) => {
      const at = { y: start + index * size * 1.3, h: 1e6 }
      put(setWords({ text: row[0], heavy: true, size }, { ...at, x: from, w: 1e6 }))
      if (two) put(setWords({ text: row.slice(1).join(' '), heavy: true, size }, { ...at, x: from + wide * 0.42, w: 1e6 }))
    })
  }
  const over = Math.max(0, ...sets.map(({ box }) => Math.max(box.x + box.w - room.x - room.w, box.y + box.h - room.y - room.h)))
  return { sets, over, rows: rowSize }
}

/** The least size of the rows, in the same px: the note's own on a sheet of the usual height. */
const SMALLEST = 40

/** The size at which every line of a column fits a width. */
const widest = (text: string, w: number) => Math.min(Infinity, ...lines(text).map((line) => fitSize({ text: line, heavy: true }, w, 1e6) || Infinity))

/** The pictures of the last sheet: while its words change, its paper stays the same. */
let kept: { key: string; body: string; light: string; off: string } | undefined
/** The tile of pulp, the same for every sheet. */
let tile: string | undefined

function paperOf(high: number, cover: number, stock: string, light: number, fine: number) {
  const key = `${fine} ${high} ${cover} ${stock} ${light} ${loadedPlate('vellum')}`
  if (kept?.key === key) return kept
  const paper = vellum(1600 * fine, high * fine, cover, [1, 3, 5].map((at) => parseInt(stock.slice(at, at + 2), 16)) as [number, number, number], light)
  return (kept = { key, body: rgbaHref(paper.body), light: rgbaHref(paper.light), off: rgbaHref(paper.off) })
}

function render(request: ToolRunRequest): ToolOutput {
  const { canvas, palette, parameters, inputs, place } = request
  const { width, height } = canvas
  const box = canvas.content
  const s = box.w / 1600
  const weight = WEIGHTS[parameters[THICK] as keyof typeof WEIGHTS] ?? WEIGHTS.medium
  const thick = weight.edge
  const cover = Math.min(1, Math.max(0, Number(parameters[COVER] ?? 0.66) + weight.cover))
  const stock = STOCKS[parameters[STOCK] as keyof typeof STOCKS] ?? STOCKS.white
  // The type is the page's darker colour: the sheet is always light.
  const dark = [palette.ink, palette.background, palette.accent].reduce((best, color) => (contrast(color, '#ffffff') > contrast(best, '#ffffff') ? color : best))
  const named = parameters[TYPE] === 'accent' ? palette.accent : dark
  const color = contrast(named, stock) >= 3 ? named : dark
  // Away from a page there is nothing to follow.
  const alone = !place && FIELDS.every((field) => !inputs[field]?.trim())
  const { sets, over } = arrange(alone ? SAMPLE : inputs, 1600, box.h / s)
  const type = drawWords(sets, color)
  const turn = place?.turn ?? 0
  const [x, y, w, h] = [box.x, box.y, box.w, box.h].map(fmt)
  const rect = `x="${x}" y="${y}" width="${w}" height="${h}"`
  // Cut straight, it still never looks it: the edges bow by a px or two where the sheet waves.
  const [bx, by] = [2.2 * s, 2.6 * s]
  const d = `M${x} ${y}q${fmt(box.w * 0.6)} ${fmt(by)} ${w} 0q${fmt(-bx)} ${fmt(box.h * 0.55)} 0 ${h}q${fmt(-box.w * 0.4)} ${fmt(-by)} ${fmt(-box.w)} 0q${fmt(bx)} ${fmt(-box.h * 0.45)} 0 ${fmt(-box.h)}Z`
  const all = `x="0" y="0" width="${width}" height="${height}"`
  // The shadow lies beside the sheet only: under it, it would grey what shows through. It is tight where the sheet is
  // held, and wide where the foot and the upper right corner curl up.
  const defs = `${cast('far', turn, { by: (18 + 34 * thick) * s, soft: (18 + 26 * thick) * s, dark: 0.34 })}${cast('mid', turn, { by: (7 + 14 * thick) * s, soft: (5 + 9 * thick) * s, dark: 0.3 })}${cast('near', turn, { by: (1.5 + 3 * thick) * s, soft: (1.4 + 1.6 * thick) * s, dark: 0.45 })}<mask id="beside" maskUnits="userSpaceOnUse" ${all}><rect width="100%" height="100%" fill="#fff" /><path d="${d}" fill="#000" /></mask><clipPath id="cut"><path d="${d}" /></clipPath><pattern id="pulp" patternUnits="userSpaceOnUse" width="${fmt(PULP * TOOTH * s)}" height="${fmt(PULP * TOOTH * s)}"><image width="${fmt(PULP * TOOTH * s)}" height="${fmt(PULP * TOOTH * s)}" href="${(tile ??= rgbaHref(pulp(PULP)))}" /></pattern><filter id="ink" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="${fmt(1.1 * s)}" /></filter>${type.defs}`
  const lifted = `M${fmt(box.x + 60 * s)} ${fmt(box.y + 40 * s)}L${fmt(box.x + box.w - 10 * s)} ${fmt(box.y + 6 * s)}q${fmt(14 * s)} ${fmt(box.h * 0.12)} ${fmt(-14 * s)} ${fmt(box.h * 0.4)}q${fmt(20 * s)} ${fmt(box.h * 0.4)} ${fmt(24 * s)} ${fmt(box.h * 0.6)}q${fmt(-box.w * 0.5)} ${fmt(24 * s)} ${fmt(-box.w * 0.94)} ${fmt(-4 * s)}Z`
  const light = LIGHT - (turn * Math.PI) / 180
  const paper = paperOf(box.h / s, cover, stock, light, request.draft ? 0.5 : 1)
  const laid = (href: string) => `<image ${rect} preserveAspectRatio="none" href="${href}" />`
  // Its thickness: a cut side below the edge away from the light, and milk that gathers along the rim, where the sheet
  // is seen into; the rim towards the light is bright.
  const off = (length: number) => `translate(${fmt(-length * s * Math.cos(light))} ${fmt(-length * s * Math.sin(light))})`
  const side = 1.5 + 11 * thick
  const rim = (width: number, opacity: number, color = '#fff', by = 0) => `<path d="${d}" fill="none" stroke="${color}" stroke-opacity="${opacity}" stroke-width="${fmt(width * s)}"${by ? ` transform="${off(by)}"` : ''} />`
  const walls = Array.from({ length: Math.ceil(side / 2) }, (_, i) => {
    const deep = 1 - i / Math.ceil(side / 2)
    return `<path d="${d}" fill="${stock}" transform="${off(side * deep)}" /><path d="${d}" fill="#1b1712" fill-opacity="${fmt(0.16 + 0.26 * deep)}" transform="${off(side * deep)}" />`
  }).join('')
  const body = `<g mask="url(#beside)">${shadowRoom(all)}<path d="${lifted}" filter="url(#far)" /><path d="${d}" filter="url(#mid)" /><path d="${d}" filter="url(#near)" />${walls}</g>
<g clip-path="url(#cut)">${laid(paper.body)}<g transform="translate(${x} ${y}) scale(${Number(s.toFixed(5))})" opacity=".9" filter="url(#ink)">${type.body}</g><rect ${rect} fill="url(#pulp)" />${laid(paper.light)}
${rim(10 + 26 * thick, 0.1)}${rim(6 + 14 * thick, 0.14)}${rim(3, 0.3, '#000', -0.6)}${rim(3 + 3 * thick, 0.75, '#fff', 1.2)}</g>`
  const svg = pictureSvg(request, 'Overlay sheet', defs, body)
  return { svg, width, height, ink: { ...box }, backdrop: { d, blur: Number(parameters[SOFT] ?? 11) * weight.blur * s * 0.75, off: { href: paper.off, ...box } }, stats: { over: Math.round(over), svgBytes: svg.length } }
}

const own = (words: Partial<Record<Field, string>>): ToolInputValues => ({ title: '', latin: '', list: '', note: '', mark: '', ...words })

const SAMPLE = own({ title: '落地之前', latin: 'Before Landing', list: '9.10  周五 19:45\n9.11  周六 14:30\n9.12  周日 19:45', note: '南站旧候车厅\n没有座位，请站在白线外', mark: '2' })

export const sheetTool: ToolDefinition = {
  id: 'overlay-sheet',
  name: '叠纸 Overlay Sheet',
  description: '一张小一号的半透明纸盖在画面上，用同样的内容排另一套版。',
  engineVersion: 'overlay-sheet@1',
  canvas: { width: 1600, height: 2000, marginRatio: MARGIN },
  ratios: ['4:5', '3:4', '1:1', '16:9', '9:16'],
  inkOnly: true,
  drafts: true,
  prepareFor(_parameters, loadAsset, inputs = {}) {
    const waiting = [loadPlates(['vellum'], loadAsset), loadWords(FIELDS.flatMap((field) => [inputs[field] ?? '', SAMPLE[field]]), loadAsset)]
    return waiting.some(Boolean) ? Promise.all(waiting).then(() => undefined) : undefined
  },
  inputs: [
    { id: 'title', kind: 'text', label: '标题 Title', defaultValue: '', minLength: 0, maxLength: 40, multiline: true },
    { id: 'latin', kind: 'text', label: '副标题 Subtitle', defaultValue: '', minLength: 0, maxLength: 60 },
    { id: 'list', kind: 'text', label: '清单 Rows', defaultValue: '', minLength: 0, maxLength: 300, multiline: true },
    { id: 'note', kind: 'text', label: '小字 Small print', defaultValue: '', minLength: 0, maxLength: 200, multiline: true },
    { id: 'mark', kind: 'text', label: '大号数字 Large mark', defaultValue: '', minLength: 0, maxLength: 4 },
  ],
  parameters: [
    { id: FOLLOW, kind: 'toggle', label: '跟随画面文字 Follow the page', hint: '空着的地方用画面上的文字，画面改了它也跟着改。', defaultValue: true },
    { id: THICK, kind: 'select', label: '厚度 Thickness', hint: '越厚，边和影子越重，下面的画面也越糊。', options: Object.keys(WEIGHTS), optionLabels: { thin: '薄 Thin', medium: '中 Medium', thick: '厚 Thick' }, defaultValue: 'medium' },
    { id: COVER, kind: 'range', label: '遮盖 Cover', hint: '往右更像纸，往左更透。', min: 0.2, max: 1, step: 0.02, defaultValue: 0.66 },
    { id: SOFT, kind: 'range', label: '模糊 Softness', hint: '纸下面的画面有多糊。', min: 0, max: 24, step: 0.5, defaultValue: 11 },
    { id: STOCK, kind: 'select', label: '纸色 Stock', options: Object.keys(STOCKS), optionLabels: { white: '白 White', warm: '暖白 Warm', cool: '冷白 Cool' }, defaultValue: 'white' },
    { id: TYPE, kind: 'select', label: '字色 Type', options: ['ink', 'accent'], optionLabels: { ink: '深色 Dark', accent: '强调色 Accent' }, defaultValue: 'ink' },
    { id: PALETTE_PARAMETER, kind: 'select', label: '配色 Palette', hint: '字色和底色。', options: photoPalettes.map((preset) => preset.id), optionLabels: Object.fromEntries(photoPalettes.map((preset) => [preset.id, preset.label])), defaultValue: 'ref-pink-black' },
  ],
  palettes: photoPalettes,
  presets: [
    { id: 'follow', label: '跟随画面', inputs: own({}), parameters: {} },
    { id: 'timetable', label: '时间表 · 五十米', inputs: own({ title: '06.20', list: '7:30  蛙泳\n8:20  仰泳\n9:10  自由泳\n10:00  随便游', note: '红旗泳池，东门进\n五十米，八条水道' }), parameters: { [FOLLOW]: false, [STOCK]: 'warm', [PALETTE_PARAMETER]: 'ref-cream-blue' } },
    { id: 'inventory', label: '清单 · 捡来的', inputs: own({ list: '石头\n门把手\n半张车票\n一只左手手套\n钥匙\n牙齿\n纽扣\n弹珠\n信', note: 'Found, Not Made\n7.17 到 7.25，13:00 到 21:00\n桥洞下，靠南第二个' }), parameters: { [FOLLOW]: false, [PALETTE_PARAMETER]: 'ref-lemon-black' } },
  ],
  // As high as its box in the page's own ratio (the margins are even).
  piece: { sheet: true, size: (_parameters, page) => ({ w: 940, h: (940 * (page.height - 2 * MARGIN * Math.min(page.width, page.height))) / (page.width - 2 * MARGIN * Math.min(page.width, page.height)), turn: 5 }), words: followed, alone: SAMPLE },
  seedless: true,
  run: render,
  summarize: (stats) => [{ label: 'svg', value: `${Math.round((stats.svgBytes ?? 0) / 1024)} KB` }],
}
