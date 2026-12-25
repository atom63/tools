import { photoPalettes } from '../image/palettes'
import { fmt, pictureSvg } from '../pieces/draw'
import { PALETTE_PARAMETER } from '../request'
import type { ToolDefinition, ToolOutput, ToolRunRequest } from '../types'
import { drawChart, KINDS, type Kind } from './layouts'
import { readRows } from './rows'
import { loadVoice, VOICES, voiceOf } from './type'

const KIND = 'chart.kind'
const RUN = 'chart.run'
const FILL = 'chart.fill'
const LINE = 'chart.line'
const FACE = 'chart.face'
const GROW = 'chart.grow'

const cellsOf = (text = '') => {
  const { head = [], rows } = readRows(text)
  return [...head, ...rows.flatMap(({ cells }) => cells), '0123456789:.·']
}

function render(request: ToolRunRequest): ToolOutput {
  const { canvas, palette, parameters, inputs, place } = request
  const { width, height, content } = canvas
  // On a page it fills its frame, in the page's px, so a line is as thick as it says however large the frame is.
  const { w, h } = place?.w && place.h ? { w: place.w, h: place.h } : content
  const s = Math.min(content.w / w, content.h / h)
  const ink = { x: content.x + (content.w - w * s) / 2, y: content.y + (content.h - h * s) / 2, w: w * s, h: h * s }
  const rows = readRows(inputs.rows ?? '')
  const kind = KINDS.find((item) => item === parameters[KIND]) ?? 'table'
  // On a photo or a dark area the paper's colour is the one that reads.
  const [ground, own] = parameters[FILL] === 'reversed' ? [palette.ink, palette.background] : [palette.background, palette.ink]
  const { defs, body, smallest, over } = drawChart(kind, rows, w, h, {
    voice: voiceOf(parameters[FACE]),
    down: parameters[RUN] === 'down',
    parted: parameters[RUN] === 'parted',
    half: parameters[RUN] === 'start' || parameters[RUN] === 'end' ? parameters[RUN] : undefined,
    solid: parameters[FILL] === 'solid',
    line: Number(parameters[LINE] ?? 3),
    grow: Number(parameters[GROW] ?? 1),
    colors: { ground, ink: own, accent: parameters[FILL] === 'reversed' || parameters[FILL] === 'mono' ? own : palette.accent, secondary: palette.secondary ?? own },
  })
  const svg = pictureSvg(request, 'Data chart', defs, `<g transform="translate(${fmt(ink.x)} ${fmt(ink.y)}) scale(${Number(s.toFixed(5))})">${body}</g>`)
  return { svg, width, height, ink, stats: { rows: rows.rows.length, smallest: Math.round(smallest), over: Math.max(0, Math.round(over)), svgBytes: svg.length } }
}

const KIND_LABELS: Record<Kind, string> = { table: '表格 Table', timeline: '时间轴 Timeline', bars: '柱状图 Bars', lanes: '赛道 Lanes', grid: '网格 Grid' }

const TABLE = `#站  Stop  First  Last
1  轮渡码头 Ferry Pier  05:40  23:10
2  老邮局 Old Post Office  05:48  23:18
*3  灯塔 Lighthouse  05:57  23:27
4  盐仓 Salt Store  06:03  23:33
5  鸟岛 Bird Island  06:15  23:45`

const TIMELINE = `19:00-19:40  开门热身  Room A
19:40-20:50  三把低音提琴  Room B
*21:00-22:30  没有鼓手的鼓组  Main hall
22:30-23:10  关灯听一张唱片  Room B
23:30-1:00  谁都可以上台  Main hall`

const BARS = `周一  12 杯
周二  9 杯
周三  15 杯
周四  7 杯
*周五  31 杯
周六  26 杯
周日  4 杯`

const LANES = `1  Slow Marten  0:58.2  Row boats
2  Heron  0:51.9  North bank
3  Old Otter  0:49.7  Mill pond
*4  Moth  0:47.3  Night school
5  Pike  0:50.4  Lock 9
6  Late Frog  1:02.8  Reed bed`

const GRID = `1  揉面  Flour, water
2  等  Do nothing
3  折叠  Four times
4  再等  Still nothing
*5  整形  Quick hands
6  冷藏  One night
7  预热  250°
8  割包  One cut
9  开吃  With butter`

export const dataChartTool: ToolDefinition = {
  id: 'data-chart',
  name: '数据图 Data Chart',
  description: '几行字排成表格、时间轴、柱状图、赛道或网格，长短按真实数据算。',
  engineVersion: 'data-chart@1',
  canvas: { width: 1600, height: 1600, marginRatio: 0.08 },
  ratios: ['4:5', '3:4', '1:1', '16:9', '9:16'],
  inkOnly: true,
  prepareFor: (parameters, loadAsset, inputs = {}) => loadVoice(voiceOf(parameters[FACE]), cellsOf(inputs.rows ?? TABLE), loadAsset),
  inputs: [{ id: 'rows', kind: 'text', label: '内容（两个空格分列，行首 * 突出，# 是表头）Rows', defaultValue: TABLE, minLength: 0, maxLength: 1200, multiline: true }],
  parameters: [
    { id: KIND, kind: 'select', label: '结构 Structure', hint: '同样几行字，换一种排法。时间轴读第一列的时间，柱状图读名字后面的第一个数字。', options: [...KINDS], optionLabels: KIND_LABELS, defaultValue: 'table' },
    { id: RUN, kind: 'select', label: '方向 Direction', hint: '表格总是一行一条；「分开」把字放到两边，中间空给图片；「左半」「右半」把字放在一边，线继续穿过另一边。', options: ['across', 'down', 'parted', 'start', 'end'], optionLabels: { across: '横 Across', down: '竖 Down', parted: '分开 Parted', start: '左半 Left half', end: '右半 Right half' }, defaultValue: 'across' },
    { id: FILL, kind: 'select', label: '填充 Fill', hint: '单色只用墨，反白只用纸的颜色，放在色块或照片上。', options: ['open', 'solid', 'mono', 'reversed'], optionLabels: { open: '线 Lines', solid: '实心 Solid', mono: '单色 One ink', reversed: '反白 Reversed' }, defaultValue: 'open' },
    { id: LINE, kind: 'range', label: '线粗 Line', hint: '分开两行、两格的线。', min: 0, max: 16, step: 0.5, defaultValue: 3 },
    { id: FACE, kind: 'select', label: '字体 Typeface', options: Object.keys(VOICES), optionLabels: Object.fromEntries(Object.entries(VOICES).map(([id, { label }]) => [id, label])), defaultValue: 'sans' },
    { id: GROW, kind: 'range', label: '画出 Drawn', hint: '从 0 到 1 一行一行画出来，可以放到时间轴上。', min: 0, max: 1, step: 0.01, defaultValue: 1 },
    { id: PALETTE_PARAMETER, kind: 'select', label: '配色 Palette', options: photoPalettes.map((preset) => preset.id), optionLabels: Object.fromEntries(photoPalettes.map((preset) => [preset.id, preset.label])), defaultValue: 'ref-cream-blue' },
  ],
  palettes: photoPalettes,
  presets: [
    { id: 'table', label: '表格 · 末班船', inputs: { rows: TABLE }, parameters: {} },
    { id: 'timeline', label: '时间轴 · 一晚上', inputs: { rows: TIMELINE }, parameters: { [KIND]: 'timeline', [FILL]: 'solid', [LINE]: 2, [PALETTE_PARAMETER]: 'ref-orange-black' } },
    { id: 'bars', label: '柱状图 · 咖啡', inputs: { rows: BARS }, parameters: { [KIND]: 'bars', [RUN]: 'down', [FILL]: 'solid', [FACE]: 'narrow', [PALETTE_PARAMETER]: 'ref-lemon-black' } },
    { id: 'lanes', label: '赛道 · 夜游', inputs: { rows: LANES }, parameters: { [KIND]: 'lanes', [RUN]: 'down', [FILL]: 'solid', [FACE]: 'wide', [PALETTE_PARAMETER]: 'ref-royal-white' } },
    { id: 'grid', label: '网格 · 做面包', inputs: { rows: GRID }, parameters: { [KIND]: 'grid', [PALETTE_PARAMETER]: 'ref-grey-red' } },
    { id: 'day', label: '竖时间轴 · 一晚上', inputs: { rows: TIMELINE }, parameters: { [KIND]: 'timeline', [RUN]: 'down', [LINE]: 2, [FACE]: 'serif', [PALETTE_PARAMETER]: 'ref-forest-lemon' } },
  ],
  // It is printed in the page and not laid on it, straight, over most of its width.
  piece: { printed: true, size: (_parameters, page) => ({ w: page.width * 0.8, h: page.height * 0.4, turn: 0 }) },
  seedless: true,
  run: render,
  summarize: (stats) => [
    { label: 'rows', value: String(stats.rows) },
    { label: 'svg', value: `${Math.round((stats.svgBytes ?? 0) / 1024)} KB` },
  ],
}
