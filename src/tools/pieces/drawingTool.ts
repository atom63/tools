import { photoPalettes } from '../image/palettes'
import { PALETTE_PARAMETER } from '../request'
import type { ToolDefinition, ToolOutput, ToolParameterValues, ToolRunRequest } from '../types'
import { fmt, pictureSvg } from './draw'
import { pictureFolder } from './pictures'

const KIND = 'drawing.kind'

/**
 * Hand-drawn pictures, cut out beforehand (scripts/samples/drawings.md): the px of each, and how long its long side is on a
 * page 1600 wide. They are drawn on the page, so they throw no shadow and lie straight.
 */
const DRAWINGS = {
  diver: { label: '跳水的人 Diver', w: 900, h: 831, long: 900 },
  cyclist: { label: '骑车的人 Cyclist', w: 900, h: 809, long: 760 },
  trumpeter: { label: '吹小号的人 Trumpeter', w: 510, h: 900, long: 760 },
  hug: { label: '抱在一起 Two people hugging', w: 433, h: 900, long: 720 },
  tightrope: { label: '走钢丝的人 Tightrope walker', w: 900, h: 594, long: 820 },
  umbrella: { label: '打伞的人 Person with an umbrella', w: 484, h: 900, long: 700 },
  whale: { label: '鲸鱼 Whale', w: 900, h: 632, long: 820 },
  crow: { label: '乌鸦 Crow', w: 900, h: 836, long: 700 },
  crab: { label: '螃蟹 Crab', w: 900, h: 849, long: 720 },
  fishbone: { label: '鱼骨头 Fish with its bones', w: 900, h: 528, long: 700 },
  'record-player': { label: '唱片机 Record player', w: 900, h: 712, long: 680 },
  bottle: { label: '酒瓶和杯子 Bottle and glass', w: 582, h: 900, long: 640 },
  'alarm-clock': { label: '闹钟 Alarm clock', w: 664, h: 900, long: 520 },
  shout: { label: '大喊的人 Shouting', w: 787, h: 900, long: 760 },
  lion: { label: '狮子 Lion', w: 900, h: 844, long: 640 },
  crocodile: { label: '鳄鱼 Crocodile', w: 900, h: 350, long: 700 },
  spider: { label: '蜘蛛 Spider', w: 900, h: 833, long: 560 },
  snail: { label: '蜗牛 Snail', w: 900, h: 692, long: 640 },
  dinosaur: { label: '恐龙 Dinosaur', w: 900, h: 836, long: 680 },
  telephone: { label: '电话 Telephone', w: 900, h: 693, long: 560 },
  mug: { label: '杯子 Mug', w: 900, h: 781, long: 520 },
  cake: { label: '蛋糕 Cake', w: 852, h: 900, long: 560 },
  faller: { label: '摔倒的人 Falling', w: 852, h: 900, long: 820 },
  dancers: { label: '跳舞的两个人 Dancing couple', w: 746, h: 900, long: 820 },
  sofa: { label: '一个人搬沙发 Carrying a sofa', w: 900, h: 806, long: 700 },
  'radish-hug': { label: '抱萝卜的人 Hugging a radish', w: 572, h: 900, long: 640 },
  tuba: { label: '吹大号的人 Tuba player', w: 545, h: 900, long: 640 },
  fig: { label: '无花果 Fig', w: 900, h: 805, long: 520 },
  poppy: { label: '虞美人 Poppy', w: 621, h: 900, long: 640 },
  tick: { label: '对勾 Tick', w: 900, h: 892, long: 560 },
  cross: { label: '叉 Cross', w: 878, h: 900, long: 560 },
  'loop-arrow': { label: '绕圈的箭头 Looping arrow', w: 900, h: 693, long: 640 },
  'speech-bubble': { label: '对话框 Speech bubble', w: 900, h: 774, long: 800 },
  frame: { label: '画框 Frame', w: 900, h: 716, long: 900 },
  asterisk: { label: '星号 Asterisk', w: 895, h: 900, long: 480 },
  ring: { label: '圆圈 Ring', w: 897, h: 900, long: 720 },
} as const
type Kind = keyof typeof DRAWINGS
const KINDS = Object.keys(DRAWINGS) as Kind[]
const LABELS = Object.fromEntries(KINDS.map((kind) => [kind, DRAWINGS[kind].label]))

const kindOf = (parameters: ToolParameterValues) => KINDS.find((kind) => kind === parameters[KIND]) ?? 'diver'

const pictures = pictureFolder('drawings')

function render(request: ToolRunRequest): ToolOutput {
  const { width, height, content } = request.canvas
  const kind = kindOf(request.parameters)
  const { w, h } = DRAWINGS[kind]
  const s = Math.min(content.w / w, content.h / h)
  const ink = { x: content.x + (content.w - w * s) / 2, y: content.y + (content.h - h * s) / 2, w: w * s, h: h * s }
  const svg = pictureSvg(request, 'Drawing', '', `<image x="${fmt(ink.x)}" y="${fmt(ink.y)}" width="${fmt(ink.w)}" height="${fmt(ink.h)}" href="${pictures.href(kind)}" />`)
  return { svg, width, height, ink, stats: { svgBytes: svg.length } }
}

export const drawingTool: ToolDefinition = {
  id: 'drawing',
  name: '手绘插图 Drawing',
  description: '撕纸、油画棒、水墨、彩笔和颜料的小插图，都是抠好的，直接放在画面上。',
  engineVersion: 'drawing@1',
  canvas: { width: 1600, height: 1600, marginRatio: 0.08 },
  inkOnly: true,
  prepareFor: (parameters, loadAsset) => pictures.load(kindOf(parameters), loadAsset),
  inputs: [],
  parameters: [
    { id: KIND, kind: 'select', label: '插图 Picture', options: KINDS, optionLabels: LABELS, defaultValue: 'diver' },
    {
      id: PALETTE_PARAMETER,
      kind: 'select',
      label: '配色 Palette',
      hint: '只有底色跟着变，插图是它自己的颜色。',
      options: photoPalettes.map((preset) => preset.id),
      optionLabels: Object.fromEntries(photoPalettes.map((preset) => [preset.id, preset.label])),
      defaultValue: 'ref-cream-blue',
    },
  ],
  palettes: photoPalettes,
  presets: KINDS.map((kind) => ({ id: kind, label: LABELS[kind], inputs: {}, parameters: { [KIND]: kind } })),
  piece: {
    size: (parameters) => {
      const { w, h, long } = DRAWINGS[kindOf(parameters)]
      const s = long / Math.max(w, h)
      return { w: Math.round(w * s), h: Math.round(h * s), turn: 0 }
    },
  },
  seedless: true,
  run: render,
  summarize: (stats) => [{ label: 'svg', value: `${Math.round((stats.svgBytes ?? 0) / 1024)} KB` }],
}
