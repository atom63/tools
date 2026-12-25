import { photoPalettes } from '../image/palettes'
import { getToolImage, loadSampleInputs } from '../image/store'
import { rgbaHref } from '../photo-print/png'
import { PALETTE_PARAMETER } from '../request'
import { toolRng } from '../seed'
import type { ToolDefinition, ToolOutput, ToolRunRequest } from '../types'
import { fmt, pictureSvg, type Box } from './draw'
import { bendFilter, GLASS_KINDS, glassPlates, reachOf, type GlassKind } from './glass'

const KIND = 'glass.kind'
const RIB = 'glass.rib'
const BEND = 'glass.bend'
const FROST = 'glass.frost'
const FADE = 'glass.fade'
const TALL = 'glass.tall'

/** How wide a pane on its own is, in the page px its ribs are measured in. */
const WIDE = 1080

/** What stands behind a pane that lies on no page, to show what it does. */
const BEHIND = 'sample:dancer'

function render(request: ToolRunRequest): ToolOutput {
  const { canvas, parameters, place, seed, seedBlend } = request
  const { width, height, content } = canvas
  const number = (id: string, fallback: number, least: number, most: number) => Math.min(most, Math.max(least, Number(parameters[id] ?? fallback)))
  const kind = GLASS_KINDS.find((item) => item === parameters[KIND]) ?? GLASS_KINDS[0]

  // On a page it is cut to its frame, and its ribs keep their width however large the pane is.
  const cut = place?.w && place.h ? { w: place.w, h: place.h } : { w: WIDE, h: WIDE * number(TALL, 1.3, 0.2, 3) }
  const s = Math.min(content.w / cut.w, content.h / cut.h)
  const box: Box = { x: content.x + (content.w - cut.w * s) / 2, y: content.y + (content.h - cut.h * s) / 2, w: cut.w * s, h: cut.h * s }
  const settings = { kind, w: cut.w, h: cut.h, rib: number(RIB, 44, 12, 160), bend: number(BEND, 0.6, 0, 1), fade: number(FADE, 0, 0, 1) }
  const { throws, shine } = glassPlates(settings, toolRng(seed, seedBlend, (value) => value * 5323 + 41))
  const blur = number(FROST, 2, 0, 24) * s
  const bend = { href: rgbaHref(throws), ...box, by: reachOf(settings) * s }

  const [x, y, w, h] = [box.x, box.y, box.w, box.h].map(fmt)
  const rect = `x="${x}" y="${y}" width="${w}" height="${h}"`
  const d = `M${x} ${y}h${w}v${h}h-${w}Z`
  // On a page the page itself is drawn through it; alone, a photo stands behind it.
  const photo = place ? undefined : getToolImage(BEHIND)
  const fits = photo && Math.max(width / photo.width, height / photo.height)
  const behind = photo && fits ? `<image x="${fmt((width - photo.width * fits) / 2)}" y="${fmt((height - photo.height * fits) / 2)}" width="${fmt(photo.width * fits)}" height="${fmt(photo.height * fits)}" href="${photo.href}" />` : ''
  const defs = `<clipPath id="cut"><path d="${d}" /></clipPath>${behind ? bendFilter('bent', bend, blur) : ''}`
  const body = `${behind ? `${behind}<g clip-path="url(#cut)"><g filter="url(#bent)">${behind}</g></g>` : ''}
<g clip-path="url(#cut)"><image ${rect} preserveAspectRatio="none" href="${rgbaHref(shine)}" /><path d="${d}" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="${fmt(3 * s)}" /><path d="${d}" fill="none" stroke="#000" stroke-opacity=".22" stroke-width="${fmt(s)}" /></g>`
  const svg = pictureSvg(request, 'Ribbed glass', defs, body)
  return { svg, width, height, ink: box, backdrop: { d, blur, bend }, stats: { ribs: Math.round((kind === 'steps' ? cut.h : cut.w) / settings.rib), svgBytes: svg.length } }
}

const KIND_LABELS: Record<GlassKind, string> = { reeds: '竖棱 Reeds', steps: '横棱 Steps', waves: '水波 Waves', blocks: '方格 Blocks' }

export const glassTool: ToolDefinition = {
  id: 'ribbed-glass',
  name: '长虹玻璃 Ribbed Glass',
  description: '一块压花玻璃盖在画面上，下面的照片和字被一条条棱折开。',
  engineVersion: 'ribbed-glass@1',
  canvas: { width: 1600, height: 2000, marginRatio: 0.08 },
  inkOnly: true,
  prepareFor: (_parameters, loadAsset) => loadSampleInputs({ behind: BEHIND }, loadAsset),
  inputs: [],
  parameters: [
    { id: KIND, kind: 'select', label: '花纹 Pattern', options: [...GLASS_KINDS], optionLabels: KIND_LABELS, defaultValue: 'reeds' },
    { id: RIB, kind: 'range', label: '棱宽 Rib width', hint: '一条棱有多宽，画面像素。', min: 12, max: 160, step: 2, defaultValue: 44 },
    { id: BEND, kind: 'range', label: '折射 Refraction', hint: '往右，下面的画面被折开得更远。', min: 0, max: 1, step: 0.02, defaultValue: 0.6 },
    { id: FROST, kind: 'range', label: '磨砂 Frost', hint: '玻璃后面有多糊。', min: 0, max: 24, step: 0.5, defaultValue: 2 },
    { id: FADE, kind: 'range', label: '渐入 Fade in', hint: '从左边（横棱是从上边）起，用多长一段从平玻璃过渡到压花。0 是一刀切。', min: 0, max: 1, step: 0.05, defaultValue: 0 },
    { id: TALL, kind: 'range', label: '高宽比 Proportion', hint: '高是宽的几倍。放到画面上以后由框决定。', min: 0.4, max: 2, step: 0.05, defaultValue: 1.3 },
    { id: PALETTE_PARAMETER, kind: 'select', label: '配色 Palette', hint: '只有底色跟着变，玻璃没有自己的颜色。', options: photoPalettes.map((item) => item.id), optionLabels: Object.fromEntries(photoPalettes.map((item) => [item.id, item.label])), defaultValue: 'studio-white' },
  ],
  palettes: photoPalettes,
  presets: [
    { id: 'reeds', label: '竖棱', inputs: {}, parameters: { [KIND]: 'reeds' } },
    { id: 'fine', label: '细棱', inputs: {}, parameters: { [KIND]: 'reeds', [RIB]: 18, [BEND]: 0.9 } },
    { id: 'fade', label: '竖棱渐入', inputs: {}, parameters: { [KIND]: 'reeds', [RIB]: 56, [BEND]: 0.8, [FADE]: 0.7 } },
    { id: 'steps', label: '横棱', inputs: {}, parameters: { [KIND]: 'steps', [RIB]: 36, [BEND]: 0.8 } },
    { id: 'waves', label: '水波', inputs: {}, parameters: { [KIND]: 'waves', [RIB]: 64, [BEND]: 0.7 } },
    { id: 'blocks', label: '方格', inputs: {}, parameters: { [KIND]: 'blocks', [RIB]: 90, [BEND]: 0.6 } },
  ],
  // It comes over the right half of the page, from edge to edge.
  piece: { size: (_parameters, { width, height }) => ({ w: Math.round(width * 0.5), h: Math.round(height * 0.7), turn: 0 }), cut: TALL, under: ({ width, height }) => ({ elements: [{ id: 'photo', tool: 'subject-mask', inputs: { subject: { sample: BEHIND.replace('sample:', '') } }, parameters: { 'mask.view': 'photo' }, frame: { x: 0, y: 0, w: width, h: height }, fit: 'cover' }] }) },
  run: render,
  summarize: (stats) => [{ label: 'ribs', value: String(stats.ribs ?? 0) }],
}
