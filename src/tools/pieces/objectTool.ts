import { photoPalettes } from '../image/palettes'
import { bytesToBase64 } from '../image/raster'
import { PALETTE_PARAMETER } from '../request'
import type { ToolAssetLoader, ToolDefinition, ToolOutput, ToolParameterValues, ToolRunRequest } from '../types'
import { fmt, pictureSvg, shadow } from './draw'

const KIND = 'object.kind'
const SHADOW = 'object.shadow'

/**
 * Photographed things to lay on a page, cut out beforehand (scripts/samples/cut_objects.py): the px of each picture, how long
 * its long side is on a page 1600 wide, how it lies, and how far it stands off the paper.
 */
const OBJECTS = {
  'paper-clip': { label: '回形针 Paper clip', w: 253, h: 900, long: 230, turn: 6, lift: 1 },
  'binder-clip': { label: '长尾夹 Binder clip', w: 695, h: 900, long: 250, turn: 0, lift: 2.4 },
  'push-pin': { label: '图钉 Push pin', w: 442, h: 900, long: 170, turn: 14, lift: 3 },
  'torn-paper': { label: '撕下的白纸 Torn paper', w: 742, h: 900, long: 640, turn: -3, lift: 1.3 },
  'torn-kraft': { label: '撕下的牛皮纸 Torn kraft', w: 882, h: 900, long: 640, turn: 3, lift: 1.3 },
  'hang-tag': { label: '吊牌 Hang tag', w: 380, h: 900, long: 520, turn: 8, lift: 1.6 },
  stamp: { label: '空白邮票 Blank stamp', w: 712, h: 900, long: 290, turn: 4, lift: 0.8 },
  receipt: { label: '空白小票 Blank receipt', w: 268, h: 900, long: 760, turn: -4, lift: 1.6 },
} as const
type Kind = keyof typeof OBJECTS
const KINDS = Object.keys(OBJECTS) as Kind[]
const LABELS = Object.fromEntries(KINDS.map((kind) => [kind, OBJECTS[kind].label]))

const kindOf = (parameters: ToolParameterValues) => KINDS.find((kind) => kind === parameters[KIND]) ?? 'torn-paper'

const hrefs = new Map<Kind, string>()
const loads = new Map<Kind, Promise<void>>()

function loadObject(kind: Kind, loadAsset: ToolAssetLoader) {
  if (hrefs.has(kind)) return undefined
  const load =
    loads.get(kind) ??
    loadAsset(`objects/${kind}.png`).then(
      (bytes) => void hrefs.set(kind, `data:image/png;base64,${bytesToBase64(new Uint8Array(bytes))}`),
      (error: unknown) => {
        loads.delete(kind)
        throw error
      },
    )
  loads.set(kind, load)
  return load
}

function render(request: ToolRunRequest): ToolOutput {
  const { canvas, parameters, place } = request
  const { width, height, content } = canvas
  const kind = kindOf(parameters)
  const { w, h, long, lift } = OBJECTS[kind]
  const s = Math.min(content.w / w, content.h / h)
  const ink = { x: content.x + (content.w - w * s) / 2, y: content.y + (content.h - h * s) / 2, w: w * s, h: h * s }
  // Shadow lengths are set for the size it has on a page, and grow with it.
  const by = (lift * Math.max(w, h)) / long
  const dark = Math.min(1, Math.max(0, Number(parameters[SHADOW] ?? 0.6)))
  const turn = place?.turn ?? 0
  const defs = dark ? shadow('near', turn, { by: by * 1.2, soft: by, dark: 0.6 * dark }) + shadow('lift', turn, { by: by * 4, soft: by * 5, dark: 0.45 * dark }) : ''
  const picture = `<image width="${w}" height="${h}" href="${hrefs.get(kind) ?? ''}"${dark ? ' filter="url(#near)"' : ''} />`
  const svg = pictureSvg(request, 'Object', defs, `<g transform="translate(${fmt(ink.x)} ${fmt(ink.y)}) scale(${Number(s.toFixed(5))})"><g${dark ? ' filter="url(#lift)"' : ''}>${picture}</g></g>`)
  return { svg, width, height, ink, stats: { svgBytes: svg.length } }
}

export const objectTool: ToolDefinition = {
  id: 'object',
  name: '小物件 Object',
  description: '夹子、图钉、撕下的纸、吊牌、邮票和小票，都是抠好的照片，直接放在画面上。',
  engineVersion: 'object@1',
  canvas: { width: 1600, height: 1600, marginRatio: 0.08 },
  inkOnly: true,
  prepareFor: (parameters, loadAsset) => loadObject(kindOf(parameters), loadAsset),
  inputs: [],
  parameters: [
    { id: KIND, kind: 'select', label: '种类 Kind', options: KINDS, optionLabels: LABELS, defaultValue: 'torn-paper' },
    { id: SHADOW, kind: 'range', label: '投影 Shadow', min: 0, max: 1, step: 0.05, defaultValue: 0.6 },
    {
      id: PALETTE_PARAMETER,
      kind: 'select',
      label: '配色 Palette',
      hint: '只有底色跟着变，小物件是它自己的颜色。',
      options: photoPalettes.map((preset) => preset.id),
      optionLabels: Object.fromEntries(photoPalettes.map((preset) => [preset.id, preset.label])),
      defaultValue: 'ref-cream-blue',
    },
  ],
  palettes: photoPalettes,
  presets: KINDS.map((kind) => ({ id: kind, label: LABELS[kind], inputs: {}, parameters: { [KIND]: kind } })),
  piece: {
    size: (parameters) => {
      const { w, h, long, turn } = OBJECTS[kindOf(parameters)]
      const s = long / Math.max(w, h)
      return { w: Math.round(w * s), h: Math.round(h * s), turn }
    },
  },
  seedless: true,
  run: render,
  summarize: (stats) => [{ label: 'svg', value: `${Math.round((stats.svgBytes ?? 0) / 1024)} KB` }],
}
