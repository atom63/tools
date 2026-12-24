import { exportConfig, type ImportedSidecar } from '../config/sidecar'
import type { ParameterValue } from '../engine/parameterSchema'
import { frameRect, GRID_DEFAULTS, pageGrid, type Rect } from '../page/grid'
import { DEFAULT_PALETTE, TEXT_RANGES } from '../page/resolve'
import { LAYOUT_TEXTS, type AxisPage, type Frame, type LayoutText, type TextElement } from '../page/types'
import { LAYOUT_PREFIX } from '../tools/layout/layer'
import { isCjk } from '../tools/layout/typeset'
import { defaultRatio, RATIO_SIZES } from '../tools/ratios'
import { PALETTE_PARAMETER } from '../tools/request'
import { emptyTimeline } from '../tools/timeline'
import type { ToolDefinition, ToolPreset } from '../tools/types'
import { carryOver } from './carryOver'
import { configElement } from './document'

/*
 * Type used to be laid over a tool's picture on the tool's own page (`layout.*`). It is set in the layout
 * editor now, so a configuration that has some opens there: the picture as one element, its words as text.
 */

/** Whether a configuration lays type over its picture. */
export const laysType = (parameters: Record<string, ParameterValue>) => (parameters[`${LAYOUT_PREFIX}mode`] ?? 'off') !== 'off'

/** A preset as if it had been opened from a file. */
export function presetVersion(tool: ToolDefinition, preset: ToolPreset, seed = 1): TypedConfig {
  const inputs = Object.fromEntries(tool.inputs.map((input) => [input.id, input.defaultValue]))
  const parameters = Object.fromEntries(tool.parameters.map((parameter) => [parameter.id, parameter.defaultValue]))
  return { tool, ratio: defaultRatio(tool), version: { seed, inputs: { ...inputs, ...preset.inputs }, parameters: { ...parameters, ...preset.parameters }, timeline: emptyTimeline() }, separation: null }
}

export type TypedConfig = Pick<ImportedSidecar, 'tool' | 'version' | 'ratio' | 'separation'>

/** Sizes of the plain setting, as shares of the page's short side, and the line step of each. */
const SIZES: Record<LayoutText, [size: number, leading: number]> = { title: [0.16, 1.1], subtitle: [0.045, 1.2], meta: [0.0225, 1.4], body: [0.0225, 1.6] }

/**
 * The largest size up to `most` at which words fit a box, read from their count rather than their glyphs, which
 * may not be loaded: about an em for a Chinese character and two thirds of one for a Latin letter.
 */
function fitting(words: string, most: number, leading: number, { w, h }: Rect, oneLine: boolean): number {
  const lines = words.split('\n').map((line) => [...line].reduce((sum, letter) => sum + (isCjk(letter) ? 1.05 : 0.68), 0))
  const fits = (size: number) => {
    // A broken line can leave a word's room at its end.
    const count = lines.reduce((sum, ems) => sum + (ems * size <= w ? 1 : Math.ceil((ems * size) / (w * 0.8))), 0)
    return count * size * leading <= h && (!oneLine || count === lines.length)
  }
  let size = most
  while (size > TEXT_RANGES.size[0] && !fits(size)) size -= 1
  return size
}

/**
 * The page a configuration with type becomes: the picture over the upper part, the words under it. It is also
 * what the layout engine starts from (`layout`), so "Generate" arranges the same words and picture.
 */
export function typedPage({ tool, version, ratio, separation }: TypedConfig): AxisPage {
  const { parameters, inputs, seed, timeline } = version
  const size = RATIO_SIZES[ratio]
  const short = Math.min(size.width, size.height)
  // The old margin was a share of the short side; its default is the page's own.
  const margin = Math.round(Number(parameters[`${LAYOUT_PREFIX}margin`] ?? GRID_DEFAULTS.margin / short) * short)
  const settings = margin === GRID_DEFAULTS.margin || !pageGrid(ratio, { margin }) ? undefined : { margin }
  const grid = pageGrid(ratio, settings)!
  const { columns, rows } = grid

  const plain = Object.fromEntries(Object.entries(parameters).filter(([key]) => key !== PALETTE_PARAMETER))
  const config = exportConfig(tool, { seed, t: 0, inputs, parameters: plain, timeline: emptyTimeline(), ratio }, { output: {} })
  const page: AxisPage = { format: 'axis/2', canvas: ratio, palette: String(parameters[PALETTE_PARAMETER] ?? DEFAULT_PALETTE), ...(settings ? { grid: settings } : {}), elements: [] }

  const words = Object.fromEntries(LAYOUT_TEXTS.map((part) => [part, (inputs[`${LAYOUT_PREFIX}${part}`] ?? '').trim()])) as Record<LayoutText, string>
  const half = Math.max(1, Math.floor(columns / 2))
  const pictureEnd = Math.max(1, Math.round(rows * 0.55))
  const titleEnd = Math.min(rows, pictureEnd + Math.max(1, Math.round(rows * 0.2)))
  const small = Math.min(rows, titleEnd + 1)
  const middle = Math.min(rows, small + Math.floor((rows - small) / 2))
  const frames: Record<LayoutText, Frame> = {
    title: { columns: [1, columns], rows: [Math.min(rows, pictureEnd + 1), titleEnd] },
    subtitle: { columns: [1, half], rows: [small, middle] },
    meta: { columns: [1, half], rows: [Math.min(rows, middle + 1), rows] },
    body: { columns: [Math.min(columns, half + 1), columns], rows: [small, rows] },
  }
  const picture = configElement(page, config, { columns: [1, columns], rows: [1, pictureEnd] })
  const texts = LAYOUT_TEXTS.flatMap((part): TextElement[] => {
    if (!words[part]) return []
    const [share, leading] = SIZES[part]
    const size = fitting(words[part], Math.floor(share * short), leading, frameRect(grid, frames[part]), part === 'title')
    return [{ id: part, text: words[part], face: part === 'subtitle' ? 'grotesk' : 'hanText', size, leading, frame: frames[part], ...(part === 'meta' || part === 'body' ? { anchor: 'end' as const } : {}) }]
  })
  const typed: AxisPage = {
    ...page,
    elements: [{ ...picture, canvas: ratio }, ...texts],
    layout: { ...Object.fromEntries(texts.map(({ id, text }) => [id, text])), picture: picture.id, made: Object.fromEntries(texts.map(({ id }) => [id, id as LayoutText])) },
  }
  return carryOver(typed, picture.id, { tool, timeline, separation })
}
