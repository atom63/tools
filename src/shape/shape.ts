import { isRecord } from '../config/resolve'
import type { ConfigIssue } from '../config/types'
import type { Rect } from '../page/grid'
import { TEXT_COLORS, type ResolvedShape, type ShapeColor, type ShapePart, type TextColor } from '../page/types'
import type { ToolPalettePreset } from '../tools/types'
import { parsePath, pathBounds, writePath } from './path'

/* A flat shape: paths in the palette's colours, drawn under the type. */

/** The accepted numbers, ends included. */
export const SHAPE_LIMITS = { parts: 400, data: 200_000, width: [0.5, 2000] } as const
export const STROKE_WIDTH = 12
const HEX = /^#[0-9a-f]{6}$/i
const PART_KEYS = new Set(['d', 'fill', 'stroke', 'width', 'round', 'evenodd'])

export const isRole = (value: unknown): value is TextColor => TEXT_COLORS.includes(value as TextColor)
type Roles = ToolPalettePreset['roles']
const isColor = (value: unknown): value is ShapeColor => isRole(value) || (typeof value === 'string' && HEX.test(value))

/** Reads an element's `shape`; undefined, with an error, when it cannot be drawn. */
export function readShape(raw: Record<string, unknown>, at: string, issues: ConfigIssue[]): ResolvedShape | undefined {
  const refuse = (path: string, message: string) => {
    issues.push({ level: 'error', path: `${at}.${path}`, message })
    return undefined
  }
  const warn = (path: string, message: string) => issues.push({ level: 'warning', path: `${at}.${path}`, message })
  if (!Array.isArray(raw.shape) || !raw.shape.length || raw.shape.length > SHAPE_LIMITS.parts) return refuse('shape', `needs a list of 1 to ${SHAPE_LIMITS.parts} parts, each with path data in \`d\``)
  let data = 0
  const parts: ResolvedShape['parts'] = []
  const paths = []
  for (const [index, part] of raw.shape.entries()) {
    const path = `shape.${index}`
    const d = isRecord(part) && typeof part.d === 'string' ? part.d : ''
    data += d.length
    if (data > SHAPE_LIMITS.data) return refuse('shape', `holds more than ${SHAPE_LIMITS.data} characters of path data`)
    const segments = parsePath(d)
    if (!isRecord(part) || !segments) return refuse(`${path}.d`, 'not SVG path data')
    for (const key of Object.keys(part)) if (!PART_KEYS.has(key)) warn(`${path}.${key}`, 'not a field of a part; ignored')
    const color = (key: 'fill' | 'stroke') => {
      if (part[key] === undefined || isColor(part[key])) return part[key] as ShapeColor | undefined
      warn(`${path}.${key}`, `must be one of ${TEXT_COLORS.join(', ')}, or #rrggbb; ignored`)
      return undefined
    }
    const [fill, stroke] = [color('fill'), color('stroke')]
    const [least, most] = SHAPE_LIMITS.width
    const wide = typeof part.width === 'number' && part.width >= least && part.width <= most
    if (part.width !== undefined && !wide) warn(`${path}.width`, `must be a number from ${least} to ${most}; ${STROKE_WIDTH} is used`)
    paths.push(segments)
    parts.push({
      d: writePath(segments),
      ...(fill || !stroke ? { fill: fill ?? 'ink' } : {}),
      ...(stroke ? { stroke } : {}),
      width: wide ? (part.width as number) : STROKE_WIDTH,
      round: part.round === true,
      evenodd: part.evenodd === true,
    })
  }
  if (raw.textOver !== undefined && !isRole(raw.textOver)) warn('textOver', `must be one of ${TEXT_COLORS.join(', ')}; ignored`)
  return { parts, box: pathBounds(paths), ...(isRole(raw.textOver) ? { textOver: raw.textOver } : {}) }
}

/** The shape's paths in its own px. With `flat`, all of it in that one colour, as a mask needs it. */
export function shapeBody({ parts }: Pick<ResolvedShape, 'parts'>, roles: Roles, flat?: string): string {
  const paint = (color: ShapeColor) => flat ?? (isRole(color) ? (roles[color] ?? roles.ink) : color)
  return parts
    .map(({ d, fill, stroke, width, round, evenodd }) => {
      const line = stroke ? ` stroke="${paint(stroke)}" stroke-width="${width}"${round ? ' stroke-linecap="round" stroke-linejoin="round"' : ''}` : ''
      return `<path d="${d}" fill="${fill ? paint(fill) : 'none'}"${evenodd ? ' fill-rule="evenodd"' : ''}${line} />`
    })
    .join('')
}

/** The shape in black, drawn in by `by` of its own px along every edge, the rest of it white: where what lies under it may go. */
export function shapeCore({ parts }: Pick<ResolvedShape, 'parts'>, by: number): string {
  return parts
    .map(({ d, fill, stroke, width, round, evenodd }) => {
      const line = stroke ? { color: '#000', width: Math.max(0, width - 2 * by) } : { color: '#fff', width: 2 * by }
      return `<path d="${d}" fill="${fill ? '#000' : 'none'}"${evenodd ? ' fill-rule="evenodd"' : ''} stroke="${line.color}" stroke-width="${line.width}"${round ? ' stroke-linecap="round" stroke-linejoin="round"' : ''} />`
    })
    .join('')
}

/** The colours a shape is drawn in, each once, in the order they are met. */
export function shapeColors(parts: ShapePart[]): ShapeColor[] {
  return [...new Set(parts.flatMap(({ fill, stroke }) => [...(fill || !stroke ? [fill ?? 'ink'] : []), ...(stroke ? [stroke] : [])]))]
}

/** The shape with one of its colours changed for another. */
export function recolor(parts: ShapePart[], from: ShapeColor, to: ShapeColor): ShapePart[] {
  return parts.map((part) => {
    const next = { ...part }
    if ((part.fill ?? (part.stroke ? undefined : 'ink')) === from) next.fill = to
    if (part.stroke === from) next.stroke = to
    return next
  })
}

/** Where a shape without a frame stands: where its paths are, in whole px, a line's empty side at least 1. */
export const shapeFrame = ({ x, y, w, h }: Rect): Rect => ({ x: Math.round(x), y: Math.round(y), w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) })
