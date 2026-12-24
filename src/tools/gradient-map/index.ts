import type { ParameterDefinition } from '../../engine/parameterSchema'
import { GRADIENT_MAP_PARAMETER } from '../request'
import type { ToolDefinition, ToolOutput, ToolPreset, ToolRunRequest } from '../types'

/**
 * Gradient map (渐变映射) post layer: maps the art's luminance through the current palette,
 * the darker of ink and background in the shadows, accent in the midtones, the lighter one in the
 * highlights (so a ground keeps its colour), mixed with the original by a strength. It wraps a tool inside the Type Layout layer, so the layout's text is
 * never mapped. The map is an SVG filter, so Node, workers and video frames render it too.
 * At strength 0 the tool's output is returned untouched.
 */

export const GRADIENT_MAP_PARAMETERS: ParameterDefinition[] = [
  {
    id: GRADIENT_MAP_PARAMETER,
    kind: 'range',
    label: '渐变映射 Gradient map',
    hint: '按明暗把画面换成当前配色：墨色和底色里深的给暗部、浅的给亮部，中间强调色。0 为关闭。',
    min: 0,
    max: 1,
    step: 0.05,
    defaultValue: 0,
  },
]

/** Presets that show the map at its best. */
const GRADIENT_MAP_PRESETS: Record<string, ToolPreset[]> = {
  'subject-mask': [
    {
      id: 'map-chair',
      label: '渐变映射 · 红椅子',
      inputs: { subject: 'sample:chair' },
      parameters: { 'mask.view': 'cutout', 'palette.preset': 'studio-white', [GRADIENT_MAP_PARAMETER]: 1 },
    },
  ],
  'image-stretch': [
    {
      id: 'map-lamp',
      label: '渐变映射 · 台灯',
      inputs: { subject: 'sample:table-lamp' },
      parameters: { 'stretch.depth': 6, 'stretch.share': 0.5, 'stretch.reach': 0.7, 'stretch.direction': 0.15, 'stretch.overlay': 'marks', 'palette.preset': 'studio-white', [GRADIENT_MAP_PARAMETER]: 1 },
    },
  ],
}

export function gradientMapStrength(parameters: ToolRunRequest['parameters']) {
  const value = Number(parameters[GRADIENT_MAP_PARAMETER] ?? 0)
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0
}

function channels(hex: string): [number, number, number] {
  let digits = hex.trim().replace(/^#/, '')
  if (digits.length === 3) digits = [...digits].map((d) => d + d).join('')
  if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(digits)) throw new Error(`gradient map: palette colour ${hex} is not hex`)
  const n = Number.parseInt(digits.slice(0, 6), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

const LUMA = [0.2126, 0.7152, 0.0722]

function luma(hex: string) {
  return channels(hex).reduce((sum, value, i) => sum + (value / 255) * LUMA[i], 0)
}

function fmt(value: number) {
  return Number(value.toFixed(4)).toString()
}

/**
 * The three-stop transfer tables, dark to light (0..1 per channel): ink, accent, background on a
 * light palette. A dark palette (ink lighter than the ground) runs background, accent, ink, so its
 * ground stays dark instead of the picture turning negative.
 */
export function gradientMapTables(palette: ToolRunRequest['palette']) {
  const ends = luma(palette.ink) > luma(palette.background) ? [palette.background, palette.ink] : [palette.ink, palette.background]
  const stops = [ends[0], palette.accent, ends[1]].map(channels)
  return [0, 1, 2].map((c) => stops.map((stop) => stop[c] / 255)) as [number[], number[], number[]]
}

/**
 * The SVG filter: luminance (Rec. 709), stretched so the palette's own ink and background
 * reach the ends of the ramp (a paper ground stays paper, not a tint of the accent), through the
 * palette tables, mixed with the source by `strength`. Filter results clamp to 0..1.
 */
export function gradientMapFilter(id: string, palette: ToolRunRequest['palette'], strength: number, width: number, height: number) {
  const [r, g, b] = gradientMapTables(palette)
  // One 8-bit step inside each end, so the ink and background clamp onto the ends exactly.
  const lo = Math.min(luma(palette.ink), luma(palette.background)) + 1 / 255
  const hi = Math.max(luma(palette.ink), luma(palette.background)) - 1 / 255
  const [slope, offset] = hi - lo > 0.05 ? [1 / (hi - lo), -lo / (hi - lo)] : [1, 0]
  const row = `${LUMA.map((w) => fmt(w * slope)).join(' ')} 0 ${fmt(offset)}`
  // A quarter step up, so renderers that truncate to 8 bits (Chromium) land on the palette colour too.
  const table = (values: number[]) => values.map((v) => fmt(Math.min(1, v + 0.25 / 255))).join(' ')
  return `<filter id="${id}" filterUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}" color-interpolation-filters="sRGB"><feColorMatrix in="SourceGraphic" type="matrix" values="${row} ${row} ${row} 0 0 0 1 0" /><feComponentTransfer><feFuncR type="table" tableValues="${table(r)}" /><feFuncG type="table" tableValues="${table(g)}" /><feFuncB type="table" tableValues="${table(b)}" /></feComponentTransfer><feComposite in2="SourceGraphic" operator="arithmetic" k1="0" k2="${fmt(strength)}" k3="${fmt(1 - strength)}" k4="0" /></filter>`
}

function runWithGradientMap(tool: ToolDefinition, request: ToolRunRequest): ToolOutput {
  const output = tool.run(request)
  const strength = request.premap && !tool.inkOnly && /<image\b/.test(output.svg) ? 1 : gradientMapStrength(request.parameters)
  if (strength <= 0) return output
  // The root tag ends at the first '>' outside a quoted attribute value (a fill may hold '>').
  const open = /^\s*<svg\b(?:[^>"']|"[^"]*"|'[^']*')*>/.exec(output.svg)
  const close = output.svg.lastIndexOf('</svg>')
  if (!open || close < 0) throw new Error(`${tool.id}: gradient map needs an <svg> root`)
  const id = `gradient-map-${tool.id}-${request.seed}`
  const svg = `${open[0]}
<defs>${gradientMapFilter(id, request.palette, strength, output.width, output.height)}</defs>
<g filter="url(#${id})">${output.svg.slice(open[0].length, close)}</g>
</svg>`
  // The canvas draw list (Photo Glyph) cannot carry the filter, so a mapped picture stays SVG-only.
  const mapped = { ...output, svg, stats: { ...output.stats, svgBytes: svg.length } }
  delete mapped.scene
  return mapped
}

/** Adds the Gradient map layer (one parameter, presets) to a tool. Off by default. */
export function withGradientMap(tool: ToolDefinition): ToolDefinition {
  return {
    ...tool,
    parameters: [...tool.parameters, ...GRADIENT_MAP_PARAMETERS],
    presets: [...tool.presets, ...(GRADIENT_MAP_PRESETS[tool.id] ?? [])],
    run: (request) => runWithGradientMap(tool, request),
  }
}
