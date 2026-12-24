import { photoPalettes } from '../image/palettes'
import { LIGHT } from '../../surface/surface'
import { rgbaHref } from '../photo-print/png'
import { PALETTE_PARAMETER } from '../request'
import type { ToolDefinition, ToolOutput, ToolParameterValues, ToolRunRequest } from '../types'
import { fmt, pictureSvg, shadow, type Box } from './draw'
import { loadPlates } from './plates'
import { TAPE_KINDS, tapePixels, tapePlate, wirePixels, type TapeKind } from './tape'

const KIND = 'tape.kind'
const LENGTH = 'tape.length'
const CLIP = 'clip'

/** How wide a tape is, px of a page 1600 wide, and how many pixels it has to a px. */
const WIDE = 104
const FINE = 2
/** The most pixels one piece is made of; a longer or a wider one is made coarser. */
const MOST = 900_000
/** A paper clip, in its own px. */
const WIRE = { w: 70, h: 208 }

const isClip = (parameters: ToolParameterValues) => parameters[KIND] === CLIP

const kindOf = (parameters: ToolParameterValues) => TAPE_KINDS.find((item) => item === parameters[KIND]) ?? TAPE_KINDS[0]

/** The largest box of a proportion in the middle of another. */
function within({ x, y, w, h }: Box, ratio: number): Box {
  const wide = Math.min(w, h * ratio)
  return { x: x + (w - wide) / 2, y: y + (h - wide / ratio) / 2, w: wide, h: wide / ratio }
}

/** A paper clip as its wire runs, bent from one end to the other: the loop behind the sheet first, then the two in front of it. */
const wire = (() => {
  const arc = (cx: number, cy: number, r: number, from: number, to: number) =>
    Array.from({ length: 25 }, (_, i): [number, number] => {
      const turn = ((from + ((to - from) * i) / 24) * Math.PI) / 180
      return [cx + r * Math.cos(turn), cy + r * Math.sin(turn)]
    })
  const back = [[18.5, 60], ...arc(42, 27, 23.5, 180, 360), [65.5, 60]]
  const front = [[49.5, 48], ...arc(34, 158, 15.5, 0, 180), [18.5, 60]]
  const outer = [[65.5, 60], ...arc(35, 175, 30.5, 0, 180), [4.5, 70]]
  return [back, front, outer] as [number, number][][]
})()

function render(request: ToolRunRequest): ToolOutput {
  const { canvas, parameters, seed, place } = request
  const { width, height, content } = canvas
  const turn = place?.turn ?? 0
  const done = (defs: string, body: string, ink: Box, pixels: number): ToolOutput => {
    const svg = pictureSvg(request, 'Tape', defs, body)
    return { svg, width, height, ink, stats: { pixels, svgBytes: svg.length } }
  }
  if (isClip(parameters)) {
    const ink = within(content, WIRE.w / WIRE.h)
    const image = wirePixels(wire, WIRE.w, WIRE.h, 4, LIGHT - (turn * Math.PI) / 180)
    // A wire touches the page: its shadow is close and dark, with a faint one further off.
    const defs = shadow('near', turn, { by: 1.6, soft: 0.9, dark: 0.5 }) + shadow('lift', turn, { by: 3.6, soft: 3.2, dark: 0.24 })
    return done(defs, `<g transform="translate(${fmt(ink.x)} ${fmt(ink.y)}) scale(${fmt(ink.w / WIRE.w)})"><g filter="url(#lift)"><image width="${WIRE.w}" height="${WIRE.h}" href="${rgbaHref(image)}" filter="url(#near)" /></g></g>`, ink, image.width * image.height)
  }
  const kind = kindOf(parameters)
  const long = Number(parameters[LENGTH] ?? 3.2)
  const cut = place?.w && place.h ? { w: place.w, h: place.h } : { w: WIDE * long, h: WIDE }
  // A frame taller than wide holds a piece that runs down the page.
  const upright = cut.h > cut.w
  const [w, h] = upright ? [cut.h, cut.w] : [cut.w, cut.h]
  const fine = Math.min(FINE, Math.sqrt(MOST / (w * h)))
  const image = tapePixels(kind, w, h, seed, fine)
  const ink = within(content, cut.w / cut.h)
  const s = ink.w / cut.w
  const thin = kind === 'clear' || kind === 'matte'
  const lies = `translate(${fmt(ink.x + ink.w / 2)} ${fmt(ink.y + ink.h / 2)}) scale(${fmt(s)})${upright ? ' rotate(90)' : ''}`
  return done(
    // It is glued down, so the shadow is no longer than the tape is thick.
    shadow('lift', turn + (upright ? 90 : 0), thin ? { by: 0.7, soft: 0.8, dark: 0.18 } : { by: 1.5, soft: 1.4, dark: 0.42 }),
    `<g transform="${lies}"><image x="${fmt(-w / 2)}" y="${fmt(-h / 2)}" width="${fmt(w)}" height="${fmt(h)}" preserveAspectRatio="none" href="${rgbaHref(image)}" filter="url(#lift)" /></g>`,
    ink,
    image.width * image.height,
  )
}

const LABELS: Record<TapeKind | typeof CLIP, string> = {
  masking: '美纹纸 Masking',
  kraft: '牛皮纸 Kraft',
  duct: '布基 Duct',
  clear: '透明 Clear',
  matte: '磨砂 Matte',
  black: '黑色电工 Black',
  white: '白布基 White',
  [CLIP]: '回形针 Paper clip',
}

export const tapeTool: ToolDefinition = {
  id: 'tape',
  name: '胶带 Tape',
  description: '撕下来的一截胶带，或一枚回形针，用来把东西固定在画面上。',
  engineVersion: 'tape@1',
  canvas: { width: 1600, height: 1600, marginRatio: 0.08 },
  inkOnly: true,
  prepareFor: (parameters, loadAsset) => (isClip(parameters) ? undefined : loadPlates([tapePlate(kindOf(parameters))], loadAsset)),
  inputs: [],
  parameters: [
    { id: KIND, kind: 'select', label: '种类 Kind', options: [...TAPE_KINDS, CLIP], optionLabels: LABELS, defaultValue: 'masking' },
    { id: LENGTH, kind: 'range', label: '长度 Length', hint: '是宽度的几倍。放到画面上以后，长短由框决定。', min: 1, max: 10, step: 0.1, defaultValue: 3.2 },
    {
      id: PALETTE_PARAMETER,
      kind: 'select',
      label: '配色 Palette',
      hint: '只有底色跟着变，胶带是它自己的颜色。',
      options: photoPalettes.map((preset) => preset.id),
      optionLabels: Object.fromEntries(photoPalettes.map((preset) => [preset.id, preset.label])),
      defaultValue: 'ref-cream-blue',
    },
  ],
  palettes: photoPalettes,
  presets: ([...TAPE_KINDS, CLIP] as const).map((kind) => ({ id: kind, label: LABELS[kind], inputs: {}, parameters: { [KIND]: kind, ...(kind === 'clear' || kind === 'matte' ? { [PALETTE_PARAMETER]: 'ref-royal-white' } : {}) } })),
  piece: { size: (parameters) => (isClip(parameters) ? { ...WIRE, turn: 6 } : { w: 336, h: WIDE, turn: -4 }), cut: LENGTH, fills: (parameters) => !isClip(parameters) },
  run: render,
  summarize: (stats) => [{ label: 'svg', value: `${Math.round((stats.svgBytes ?? 0) / 1024)} KB` }],
}
