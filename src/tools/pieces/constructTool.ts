import { photoPalettes } from '../image/palettes'
import { PALETTE_PARAMETER } from '../request'
import type { ToolDefinition, ToolOutput, ToolRunRequest } from '../types'
import { CONSTRUCT_STYLES, drawConstruct, type ConstructSettings, type ConstructStyle, type Standing } from './construct'
import { fmt, pictureSvg } from './draw'

const STYLE = 'lines.style'
const COUNT = 'lines.count'
const REACH = 'lines.reach'
const WEIGHT = 'lines.weight'
const COLOR = 'lines.color'
const NUMBERS = 'lines.numbers'

/** A layout for the lines to stand on where there is no page, as shares of the canvas: a title, a picture, a turned word and two notes. */
const SAMPLE: { at: [number, number, number, number]; turn?: number; role: 'ink' | 'accent' | 'secondary' }[] = [
  { at: [0.4, 0.17, 0.6, 0.14], role: 'ink' },
  { at: [0.62, 0.52, 0.42, 0.34], role: 'accent' },
  { at: [0.24, 0.5, 0.34, 0.06], turn: -52, role: 'ink' },
  { at: [0.2, 0.86, 0.2, 0.05], role: 'secondary' },
  { at: [0.72, 0.84, 0.22, 0.08], role: 'ink' },
]

function render(request: ToolRunRequest): ToolOutput {
  const { canvas: { width, height }, palette, parameters, place } = request
  const number = (id: string, fallback: number, least: number, most: number) => Math.min(most, Math.max(least, Number(parameters[id] ?? fallback)))
  const role = parameters[COLOR] === 'ink' || parameters[COLOR] === 'secondary' ? parameters[COLOR] : 'accent'
  const construct: ConstructSettings = {
    style: CONSTRUCT_STYLES.find((item) => item === parameters[STYLE]) ?? CONSTRUCT_STYLES[0],
    count: number(COUNT, 5, 1, 12),
    reach: number(REACH, 1, 0, 1),
    weight: number(WEIGHT, 2, 1, 8),
    color: palette[role] ?? palette.accent,
    numbers: parameters[NUMBERS] !== false,
  }
  const standing: Standing[] = SAMPLE.map(({ at: [x, y, w, h], turn = 0 }) => ({ x: x * width, y: y * height, w: w * width, h: h * height, turn: (turn * Math.PI) / 180 }))
  const blocks = standing.map(({ x, y, w, h, turn }, i) => `<rect x="${fmt(-w / 2)}" y="${fmt(-h / 2)}" width="${fmt(w)}" height="${fmt(h)}" transform="translate(${fmt(x)} ${fmt(y)}) rotate(${fmt((turn * 180) / Math.PI)})" fill="${palette[SAMPLE[i].role] ?? palette.ink}" fill-opacity=".22" />`)
  // On a page the page draws the lines, from where its elements stand at that moment.
  const svg = pictureSvg(request, 'Construction lines', '', place ? '' : `${blocks.join('')}${drawConstruct(standing, { width, height }, construct)}`)
  return { svg, width, height, ink: { x: 0, y: 0, w: width, h: height }, construct, stats: { svgBytes: svg.length } }
}

const STYLE_LABELS: Record<ConstructStyle, string> = { edges: '边线 Edges', nodes: '节点 Nodes', measure: '尺寸 Dimensions', rays: '射线 Rays' }

const preset = (id: ConstructStyle, palette: string, more: Record<string, number | string | boolean> = {}) => ({ id, label: STYLE_LABELS[id], inputs: {}, parameters: { [STYLE]: id, [PALETTE_PARAMETER]: palette, ...more } })

export const constructTool: ToolDefinition = {
  id: 'construction',
  name: '构造线 Construction Lines',
  description: '把版面自己的结构画出来：边线、节点、尺寸或射线，都从画面上的元素算出来，元素动，线跟着动。',
  engineVersion: 'construction@1',
  canvas: { width: 1600, height: 2000, marginRatio: 0 },
  ratios: ['4:5', '3:4', '1:1', '16:9', '9:16'],
  inkOnly: true,
  seedless: true,
  inputs: [],
  parameters: [
    { id: STYLE, kind: 'select', label: '画法 Style', options: [...CONSTRUCT_STYLES], optionLabels: STYLE_LABELS, defaultValue: 'edges' },
    { id: COUNT, kind: 'range', label: '元素数 Elements', hint: '从最大的元素数起，给几个画线。', min: 1, max: 12, step: 1, defaultValue: 5 },
    { id: REACH, kind: 'range', label: '延伸 Reach', hint: '线超出元素多远，1 是一直到纸边。', min: 0, max: 1, step: 0.05, defaultValue: 1 },
    { id: WEIGHT, kind: 'range', label: '线宽 Weight', min: 1, max: 8, step: 0.5, defaultValue: 2 },
    { id: COLOR, kind: 'select', label: '颜色 Colour', options: ['accent', 'ink', 'secondary'], optionLabels: { accent: '强调色 Accent', ink: '墨色 Ink', secondary: '第二色 Secondary' }, defaultValue: 'accent' },
    { id: NUMBERS, kind: 'toggle', label: '数字 Numbers', hint: '写上真实的位置、尺寸或角度，单位是画面像素和度。', defaultValue: true },
    { id: PALETTE_PARAMETER, kind: 'select', label: '配色 Palette', hint: '线的颜色从配色里取。', options: photoPalettes.map((item) => item.id), optionLabels: Object.fromEntries(photoPalettes.map((item) => [item.id, item.label])), defaultValue: 'studio-white' },
  ],
  palettes: photoPalettes,
  presets: [preset('edges', 'studio-white'), preset('nodes', 'ref-grey-blue', { [REACH]: 0.5, [COLOR]: 'ink' }), preset('measure', 'ref-grey-black', { [REACH]: 0.3 }), preset('rays', 'ref-white-red')],
  // It covers the whole page; its frame is where the lines are cut.
  piece: {
    size: (_parameters, { width, height }) => ({ w: width, h: height, turn: 0 }),
    // Without elements there are no lines: the blocks of its own picture, to be moved or replaced.
    under: ({ width, height }) => ({
      elements: SAMPLE.map(({ at: [x, y, w, h], role }, i) => ({ id: `block-${i + 1}`, shape: [{ d: `M${fmt((x - w / 2) * width)} ${fmt((y - h / 2) * height)}h${fmt(w * width)}v${fmt(h * height)}h${fmt(-w * width)}z`, fill: role }] })),
      overrides: Object.fromEntries(SAMPLE.map(({ turn }, i) => [`block-${i + 1}`, { opacity: 0.22, ...(turn ? { rotate: turn } : {}) }])),
    }),
  },
  run: render,
  summarize: (stats) => [{ label: 'svg', value: `${Math.round((stats.svgBytes ?? 0) / 1024)} KB` }],
}
