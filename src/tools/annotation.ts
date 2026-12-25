import { getToolImage } from './image/store'
import type { PaletteAxis } from '../engine/types'
import type { ToolCanvas, ToolDefinition, ToolInputDefinition, ToolInputValues } from './types'

/**
 * Annotation layer shared by the image tools: a one-line tag in the bottom margin (subject,
 * what the tool did, an edition number from the seed) plus tool-specific marks such as a
 * scale bar or a ruler of the cuts. Everything is set in the glyph font as paths, so exports
 * stay font-free and identical on every machine.
 *
 * The tag is driven by one text input: empty = automatic, "-" = hidden, anything else
 * replaces the subject name with the user's own title.
 */
export const CAPTION_INPUT: ToolInputDefinition = {
  id: 'caption',
  kind: 'text',
  label: '标注 Caption（空 = 自动，- = 关）',
  defaultValue: '',
  minLength: 0,
  maxLength: 16,
}

type Roles = PaletteAxis['roles']

function fmt(value: number) {
  return Number(value.toFixed(2)).toString()
}

/** Chinese part of a sample label ("台灯 Table lamp" → "台灯"); uploads keep their file name without extension. */
function subjectName(inputs: ToolInputValues, inputId: string) {
  const image = getToolImage(inputs[inputId])
  if (!image) return ''
  if (image.key.startsWith('sample:')) return image.label.split(' ')[0]
  return image.label.replace(/\.[a-z0-9]+$/i, '').slice(0, 12)
}

export function captionTitle(inputs: ToolInputValues, fallback: string, inputId = 'subject') {
  const value = (inputs[CAPTION_INPUT.id] ?? '').trim()
  if (value === '-') return undefined
  return value || subjectName(inputs, inputId) || fallback
}

/** Edition number for a seed: 7 → "No.0007". */
export function editionNumber(seed: number) {
  return `No.${String(Math.abs(Math.trunc(seed)) % 10000).padStart(4, '0')}`
}

/**
 * The caption line: title, what the tool did, the edition number. The tool only reports it
 * (`ToolOutput.caption`); the Type Layout layer sets it on the page grid, so every piece of text on
 * the page comes from the one layout engine.
 */
export function captionLine(tag: { title: string; meta: string; seed: number }) {
  return [tag.title, tag.meta, editionNumber(tag.seed)].filter((part) => part.trim()).join(' · ')
}

/** The inputs of a picture on a page: the page carries the captions, so the tool draws none and keeps no room for one. */
export const uncaptioned = (tool: Pick<ToolDefinition, 'inputs'>, inputs: ToolInputValues = {}): ToolInputValues =>
  tool.inputs.some(({ id }) => id === CAPTION_INPUT.id) ? { ...inputs, [CAPTION_INPUT.id]: '-' } : inputs

/** Whether a run shows the caption: the caption input is not "-". */
export function captionShown(inputs: ToolInputValues) {
  return (inputs[CAPTION_INPUT.id] ?? '').trim() !== '-'
}

/**
 * A ruler of cuts along one edge of the content box: a tick at every band boundary, and an
 * accent mark beside each band that moved, its length proportional to how far it moved.
 */
export function renderCutRuler(canvas: ToolCanvas, palette: Roles, options: { axis: 'y' | 'x'; cuts: number[]; moved: { from: number; to: number; amount: number }[] }) {
  const { content } = canvas
  const short = Math.min(canvas.width, canvas.height)
  const stroke = Math.max(1.2, short / 1000)
  const tick = Math.max(8, short / 120)
  if (options.axis === 'y') {
    const x = content.x - tick * 1.6
    const ticks = options.cuts
      .filter((c) => c > content.y && c < content.y + content.h)
      .map((c) => `M${fmt(x)} ${fmt(c)}h${fmt(tick)}`)
      .join('')
    const bars = options.moved
      .map((band) => {
        const y0 = Math.max(content.y, band.from + stroke * 2)
        const y1 = Math.min(content.y + content.h, band.to - stroke * 2)
        if (y1 - y0 < stroke * 2) return ''
        return `<rect x="${fmt(x - tick * 0.9 * band.amount)}" y="${fmt(y0)}" width="${fmt(tick * 0.9 * band.amount)}" height="${fmt(y1 - y0)}" />`
      })
      .join('')
    return `<path d="M${fmt(x + tick)} ${fmt(content.y)}V${fmt(content.y + content.h)}${ticks}" fill="none" stroke="${palette.ink}" stroke-opacity="0.6" stroke-width="${fmt(stroke)}" /><g fill="${palette.accent}">${bars}</g>`
  }
  // Columns: along the top edge, bars rising into the top margin.
  const y = content.y - tick * 0.6
  const ticks = options.cuts
    .filter((c) => c > content.x && c < content.x + content.w)
    .map((c) => `M${fmt(c)} ${fmt(y)}v${fmt(-tick)}`)
    .join('')
  const bars = options.moved
    .map((band) => {
      const x0 = Math.max(content.x, band.from + stroke * 2)
      const x1 = Math.min(content.x + content.w, band.to - stroke * 2)
      if (x1 - x0 < stroke * 2) return ''
      const h = tick * 0.9 * band.amount
      return `<rect x="${fmt(x0)}" y="${fmt(y - tick * 1.2 - h)}" width="${fmt(x1 - x0)}" height="${fmt(h)}" />`
    })
    .join('')
  return `<path d="M${fmt(content.x)} ${fmt(y)}H${fmt(content.x + content.w)}${ticks}" fill="none" stroke="${palette.ink}" stroke-opacity="0.6" stroke-width="${fmt(stroke)}" /><g fill="${palette.accent}">${bars}</g>`
}
