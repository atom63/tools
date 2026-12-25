import { PAPER_KINDS, type PaperKind } from '../../paper/paper'
import { cropKey, croppedToolImage } from '../image/crop'
import { photoPalettes } from '../image/palettes'
import { loadSampleImages, loadSampleInputs } from '../image/store'
import { placeSubject } from '../image-stretch/engine'
import { resolveSubject } from '../mask'
import { PALETTE_PARAMETER } from '../request'
import type { ToolDefinition, ToolOutput, ToolParameterValues, ToolRunRequest } from '../types'
import { FINE, light, OWN_METHODS, printPhoto, type PrintMethod } from './engine'
import { plateHref } from './png'

export const PHOTO_PRINT = 'photo-print'
const METHOD = 'print.method'
const AREA = 'print.area'
const TONE = 'print.tone'
const CELL = 'print.cell'
const SECOND = 'print.second'
const MOVE = 'print.move'
/** Which way a photo is dragged, as if the camera moved, and how far: a share of the short side. */
const WAYS: Record<string, [number, number]> = { across: [1, 0], down: [0, 1], rising: [Math.SQRT1_2, -Math.SQRT1_2], falling: [Math.SQRT1_2, Math.SQRT1_2] }
const DRAG = 0.22
const METHODS: readonly PrintMethod[] = [...OWN_METHODS, ...PAPER_KINDS]

/** The way to print when there is no paper to follow. */
const PLAIN: PaperKind = 'newsprint'
/** Papers whose pictures stand alone on the sheet. */
const ALONE: readonly PrintMethod[] = ['cotton', 'screen', 'black', 'blueprint']

/**
 * The parameters a photo is printed with on a page: by the page's paper, unless it names a way of its own, and with
 * dots as large as on the whole sheet, however small the picture stands there (`scale`, page px to the picture's own).
 */
export function printedOn(parameters: ToolParameterValues, paper: PaperKind | undefined, scale: number): ToolParameterValues {
  const method = parameters[METHOD] ?? 'paper'
  // In steps, so the picture is not drawn anew for every px its frame is dragged.
  const step = Math.max(0.05, Math.round(scale * 20) / 20)
  return { ...parameters, [METHOD]: method === 'paper' ? (paper ?? PLAIN) : method, [CELL]: Number(parameters[CELL] ?? 1) / step }
}

export const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
export const toHex = (color: number[]) => `#${color.map((value) => Math.round(value * 255).toString(16).padStart(2, '0')).join('')}`
const apart = (a: number[], b: number[]) => Math.hypot(...a.map((value, i) => value - b[i]))
/** The share of the canvas a plate covers, from every seventh pixel. */
function share(cover: Uint8Array) {
  let sum = 0
  for (let at = 0; at < cover.length; at += 7) sum += cover[at]
  return sum / 255 / Math.ceil(cover.length / 7)
}
const fmt = (value: number) => Number(value.toFixed(5)).toString()

/** The palette's colour for a second drum: one with a hue, that is neither the ink nor the ground. For middle tones its light lies between theirs. */
export function secondInk({ ink, background, accent, secondary }: ToolRunRequest['palette'], middle: boolean): number[] | undefined {
  const ends = [ink, background].map((hex) => light(channels(hex)))
  const between = (color: number[]) => light(color) > Math.min(...ends) && light(color) < Math.max(...ends)
  return [accent, secondary].flatMap((hex) => (hex ? [channels(hex)] : [])).find((color) => (!middle || between(color)) && Math.max(...color) - Math.min(...color) > 0.25 && apart(color, channels(ink)) > 0.35 && apart(color, channels(background)) > 0.35)
}

function render({ canvas, palette, parameters, inputs, seed, draft }: ToolRunRequest): ToolOutput {
  const { width, height } = canvas
  const size = { width, height }
  const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Photo print">
<rect width="100%" height="100%" fill="${palette.background}" />
${body}
</svg>`
  const photo = croppedToolImage(inputs.subject, inputs[cropKey('subject')])
  if (!photo) {
    const empty = svg('')
    return { svg: empty, ...size, stats: { plates: 0, inkShare: 0, missingImage: 1, svgBytes: empty.length } }
  }
  const named = METHODS.find((method) => method === parameters[METHOD]) ?? PLAIN
  const cutout = parameters[AREA] === 'subject' || (parameters[AREA] !== 'whole' && ALONE.includes(named))
  const found = cutout ? resolveSubject(inputs, 'subject') : undefined
  // A photo with no plain backdrop has no subject to stand alone; it is printed whole.
  const subject = found && found.mask.source !== 'full' ? found : undefined
  const whole = Math.max(width / photo.width, height / photo.height)
  const place = subject ? placeSubject(subject, canvas.content, 0) : { s: whole, x: (width - photo.width * whole) / 2, y: (height - photo.height * whole) / 2 }
  const detail = Math.min(1, Math.min(width, height) / 800) * (draft ? 0.5 : 1)
  const unit = Math.min(width, height) / 1200 / detail
  const [wide, tall] = [Math.round(width / unit), Math.round(height / unit)]
  const inside =
    subject &&
    ((x: number, y: number) => {
      const { mask, scale } = subject
      const at = (value: number, from: number, last: number) => Math.min(last, Math.max(0, Math.floor((value * unit - from) / place.s / scale)))
      return mask.alpha[at(y, place.y, mask.height - 1) * mask.width + at(x, place.x, mask.width - 1)] > 0 ? 1 : 0
    })
  const ink = channels(palette.ink)
  const way = WAYS[String(parameters[MOVE])]
  const reach = DRAG * Math.min(wide, tall)
  const plates = printPhoto(photo.pixels, wide, tall, { x: place.x / unit, y: place.y / unit, s: place.s / unit }, inside, {
    method: named,
    subject: !!subject,
    detail,
    tone: Number(parameters[TONE] ?? 0),
    move: way && [way[0] * reach, way[1] * reach],
    cell: Number(parameters[CELL] ?? 1),
    seed,
    ink,
    ground: channels(palette.background),
    second: parameters[SECOND] === false ? undefined : secondInk(palette, named === 'duotone'),
  })
  const images = plates.map(({ cover, color, smooth }) => `<image width="${width}" height="${height}" preserveAspectRatio="none" href="${plateHref(cover, wide * FINE, tall * FINE, toHex(color), smooth)}" />`).join('\n')
  const placed = `translate(${fmt(place.x)} ${fmt(place.y)}) scale(${fmt(place.s)})`
  // The outline cuts the plates, so the edge is as clean as any other cut-out's; one that moves leaves its outline.
  const out = svg(subject && !way ? `<defs><clipPath id="pp-subject" clipPathUnits="userSpaceOnUse"><path clip-rule="evenodd" d="${subject.path}" transform="${placed}" /></clipPath></defs>\n<g clip-path="url(#pp-subject)">${images}</g>` : images)

  // The plate in the page's own ink; a second drum or a flat colour does not count.
  const covered = share((plates.find(({ color }) => toHex(color) === toHex(ink)) ?? plates[0]).cover)
  return { svg: out, ...size, stats: { plates: plates.length, inkShare: Number(covered.toFixed(3)), onDark: light(ink) > light(channels(palette.background)) ? 1 : 0, missingImage: 0, svgBytes: out.length } }
}

export const METHOD_LABELS: Record<PrintMethod, string> = {
  duotone: '双色调 Duotone',
  stipple: '散点 Stipple',
  grit: '胶印颗粒 Offset grit',
  spiral: '一根线 One line',
  riso: '孔版 Riso',
  xuan: '水墨 Ink wash',
  map: '平涂分色 Flat colours',
  newsprint: '粗网点 Coarse dots',
  copier: '复印 Photocopy',
  cotton: '压凹 Letterpress',
  paste: '墙贴 Paste-up',
  screen: '丝网 Screen print',
  board: '灰板丝网 Screen print on board',
  black: '黑卡白墨 Light ink on black',
  laid: '刻线 Engraved lines',
  corrugated: '纸箱粗网 Box print',
  thermal: '热敏 Thermal',
  carbon: '复写 Carbon copy',
  blueprint: '晒图 Blueprint',
  form: '针打 Dot matrix',
  gold: '洒金水墨 Wash on gold-flecked paper',
  pearl: '细网点 Fine dots',
}

export const photoPrintTool: ToolDefinition = {
  id: PHOTO_PRINT,
  name: '照片印法 Photo Print',
  description: '把照片印成油墨：网点、分色、水墨或复印，默认跟着页面的纸走。',
  engineVersion: 'photo-print@1',
  canvas: { width: 1600, height: 2000, marginRatio: 0.07 },
  ratios: ['4:5', '3:4', '1:1', '16:9', '9:16'],
  inkOnly: true,
  drafts: true,
  async prepare(loadAsset) {
    await loadSampleImages(loadAsset)
  },
  prepareFor: (_parameters, loadAsset, inputs) => loadSampleInputs(inputs ?? {}, loadAsset),
  inputs: [{ id: 'subject', kind: 'image', label: '照片 Photo', defaultValue: 'sample:chair' }],
  parameters: [
    {
      id: METHOD,
      kind: 'select',
      label: '印法 Method',
      hint: '跟随纸张：页面用什么纸，就用那种纸的印法。',
      options: ['paper', ...METHODS],
      optionLabels: { paper: '跟随纸张 By the paper', ...METHOD_LABELS },
      defaultValue: 'paper',
    },
    {
      id: AREA,
      kind: 'select',
      label: '范围 Area',
      hint: '印整张照片，还是只印主体。自动：压凹、丝网、黑卡和晒图只印主体。',
      options: ['auto', 'whole', 'subject'],
      optionLabels: { auto: '自动 Auto', whole: '整张 Whole', subject: '主体 Subject' },
      defaultValue: 'auto',
    },
    { id: TONE, kind: 'range', label: '墨量 Ink', hint: '往右墨更多，往左露出更多纸。', min: -1, max: 1, step: 0.05, defaultValue: 0 },
    { id: CELL, kind: 'range', label: '网点大小 Dot size', hint: '网点、颗粒和错版的大小；用线画的印法是线和线的间距。', min: 0.5, max: 4, step: 0.1, defaultValue: 1 },
    {
      id: MOVE,
      kind: 'select',
      label: '拖影 Movement',
      hint: '照片像按快门时晃动过，朝这个方向拖开。',
      options: ['still', ...Object.keys(WAYS)],
      optionLabels: { still: '不动 Still', across: '横向 Across', down: '竖向 Down', rising: '斜向上 Rising', falling: '斜向下 Falling' },
      defaultValue: 'still',
    },
    { id: SECOND, kind: 'toggle', label: '第二色 Second ink', hint: '孔版和压凹：照片里和强调色相近的部分用第二种墨。双色调：第二种墨给中间调染色。', defaultValue: true },
    {
      id: PALETTE_PARAMETER,
      kind: 'select',
      label: '配色 Palette',
      hint: '墨色、第二色和底色。',
      options: photoPalettes.map((preset) => preset.id),
      optionLabels: Object.fromEntries(photoPalettes.map((preset) => [preset.id, preset.label])),
      defaultValue: photoPalettes[0].id,
    },
  ],
  palettes: photoPalettes,
  presets: [
    { id: 'swimmer', label: '孔版 · 游泳的人', inputs: { subject: 'sample:swimmer' }, parameters: { [METHOD]: 'riso', [PALETTE_PARAMETER]: 'ref-cream-blue' } },
    { id: 'stair', label: '复印 · 楼梯', inputs: { subject: 'sample:stair' }, parameters: { [METHOD]: 'copier', [PALETTE_PARAMETER]: 'ref-grey-black' } },
    { id: 'dancer', label: '丝网 · 舞者', inputs: { subject: 'sample:dancer' }, parameters: { [METHOD]: 'screen', [PALETTE_PARAMETER]: 'ref-pink-black' } },
    { id: 'ridges', label: '平涂分色 · 山', inputs: { subject: 'sample:ridges' }, parameters: { [METHOD]: 'map', [PALETTE_PARAMETER]: 'ref-lemon-black' } },
    { id: 'pebbles', label: '粗网点 · 石头', inputs: { subject: 'sample:pebbles' }, parameters: { [METHOD]: 'newsprint', [PALETTE_PARAMETER]: 'ref-lemon-black' } },
    { id: 'cloth', label: '水墨 · 红布', inputs: { subject: 'sample:cloth' }, parameters: { [METHOD]: 'xuan', [PALETTE_PARAMETER]: 'ref-white-red' } },
    { id: 'night-boat', label: '墙贴 · 夜里的船', inputs: { subject: 'sample:night-boat' }, parameters: { [METHOD]: 'paste', [PALETTE_PARAMETER]: 'ref-black-yellow-orange' } },
    { id: 'umbrella', label: '压凹 · 雪里的伞', inputs: { subject: 'sample:snow-umbrella' }, parameters: { [METHOD]: 'cotton', [AREA]: 'whole', [PALETTE_PARAMETER]: 'studio-white' } },
    { id: 'moving', label: '双色调 · 拖影', inputs: { subject: 'sample:swimmer' }, parameters: { [METHOD]: 'duotone', [MOVE]: 'rising', [PALETTE_PARAMETER]: 'ref-cream-blue' } },
    { id: 'grains', label: '散点 · 舞者', inputs: { subject: 'sample:dancer' }, parameters: { [METHOD]: 'stipple', [AREA]: 'subject', [CELL]: 1.6, [PALETTE_PARAMETER]: 'ref-pink-black' } },
    { id: 'grit', label: '胶印颗粒 · 奔跑', inputs: { subject: 'sample:runner' }, parameters: { [METHOD]: 'grit', [PALETTE_PARAMETER]: 'ref-orange-black' } },
    { id: 'one-line', label: '一根线 · 红布', inputs: { subject: 'sample:cloth' }, parameters: { [METHOD]: 'spiral', [CELL]: 1.6, [PALETTE_PARAMETER]: 'ref-white-red' } },
  ],
  run: render,
  summarize: (stats) => [
    { label: 'plates', value: String(stats.plates ?? 0) },
    { label: 'ink', value: `${Math.round((stats.inkShare ?? 0) * 100)}%` },
    { label: 'svg', value: `${Math.round((stats.svgBytes ?? 0) / 1024)} KB` },
  ],
}
