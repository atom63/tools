import type { ShapeColor, ShapeElement, ShapePart, TextColor } from '../page/types'
import { multiply, parsePath, pathBounds, transformPath, writePath, type Matrix } from './path'
import { isRole, SHAPE_LIMITS } from './shape'

/*
 * An SVG drawing as flat shapes. Its paths and basic forms come over with their transforms worked in; gradients,
 * pictures, text, clips and see-through paint do not. `@ink` and the palette's other names stand for its colours,
 * and `data-type` on a group names the colour text takes over it.
 */

/** What an element hands down to those inside it. */
interface Pen {
  matrix: Matrix
  fill?: ShapeColor
  stroke?: ShapeColor
  width: number
  round: boolean
  evenodd: boolean
  textOver?: TextColor
}

const TAG = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<[?!][^>]*>|<(\/?)([a-z][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/gi
const ATTRIBUTE = /([a-z][\w:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi
/** Whose insides are not drawn where they stand. */
const APART = new Set(['defs', 'metadata', 'clippath', 'mask', 'symbol', 'pattern', 'marker', 'style', 'script', 'title', 'desc', 'text', 'foreignobject', 'lineargradient', 'radialgradient', 'filter'])

function attributes(text: string): Record<string, string> {
  const found: Record<string, string> = {}
  for (const [, name, double, single] of text.matchAll(ATTRIBUTE)) found[name.toLowerCase()] = double ?? single
  // A style wins over an attribute of the same name.
  for (const rule of (found.style ?? '').split(';')) {
    const [name, value] = rule.split(':')
    if (value) found[name.trim().toLowerCase()] = value.trim()
  }
  return found
}

const numbers = (text = '') => (text.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) ?? []).map(Number)

function readTransform(text = ''): Matrix {
  let matrix: Matrix = [1, 0, 0, 1, 0, 0]
  for (const [, name, list] of text.matchAll(/([a-z]+)\s*\(([^)]*)\)/gi)) {
    const [a = 0, b, c, d = 0, e = 0, f = 0] = numbers(list)
    const angle = (a * Math.PI) / 180
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
    const step: Record<string, () => Matrix> = {
      matrix: () => [a, b ?? 0, c ?? 0, d, e, f],
      translate: () => [1, 0, 0, 1, a, b ?? 0],
      scale: () => [a, 0, 0, b ?? a, 0, 0],
      rotate: () => multiply([1, 0, 0, 1, b ?? 0, c ?? 0], multiply([cos, sin, -sin, cos, 0, 0], [1, 0, 0, 1, -(b ?? 0), -(c ?? 0)])),
      skewx: () => [1, 0, Math.tan(angle), 1, 0, 0],
      skewy: () => [1, Math.tan(angle), 0, 1, 0, 0],
    }
    const next = step[name.toLowerCase()]?.()
    if (next) matrix = multiply(matrix, next)
  }
  return matrix
}

/** A paint as a shape has it: `undefined` = none. A gradient, or a name this does not know, is ink. */
function readColor(text: string): ShapeColor | undefined {
  const value = text.trim().toLowerCase()
  if (value === 'none' || value === 'transparent') return undefined
  if (value.startsWith('@') && isRole(value.slice(1))) return value.slice(1) as TextColor
  if (value === 'white') return 'background'
  if (/^#[0-9a-f]{6}$/.test(value)) return value as ShapeColor
  if (/^#[0-9a-f]{3}$/.test(value)) return `#${[...value.slice(1)].map((digit) => digit + digit).join('')}`
  const rgb = /^rgb\(/.test(value) ? numbers(value) : []
  if (rgb.length === 3 && !value.includes('%')) return `#${rgb.map((part) => Math.min(255, Math.max(0, Math.round(part))).toString(16).padStart(2, '0')).join('')}`
  return 'ink'
}

function inherit(pen: Pen, given: Record<string, string>): Pen {
  const width = numbers(given['stroke-width'])[0]
  const over = given['data-type']?.replace(/^@/, '')
  return {
    matrix: given.transform ? multiply(pen.matrix, readTransform(given.transform)) : pen.matrix,
    fill: given.fill === undefined || given.fill === 'inherit' ? pen.fill : readColor(given.fill),
    stroke: given.stroke === undefined || given.stroke === 'inherit' ? pen.stroke : readColor(given.stroke),
    width: width ?? pen.width,
    round: given['stroke-linecap'] ? given['stroke-linecap'] === 'round' : pen.round,
    evenodd: given['fill-rule'] ? given['fill-rule'] === 'evenodd' : pen.evenodd,
    textOver: over === undefined ? pen.textOver : isRole(over) ? over : undefined,
  }
}

/** The path data of a basic form; undefined for anything that draws nothing. */
function outline(tag: string, given: Record<string, string>): string | undefined {
  const n = (key: string) => numbers(given[key])[0] ?? 0
  const oval = (cx: number, cy: number, rx: number, ry: number) => (rx > 0 && ry > 0 ? `M${cx - rx},${cy}A${rx},${ry} 0 1 1 ${cx + rx},${cy}A${rx},${ry} 0 1 1 ${cx - rx},${cy}Z` : undefined)
  if (tag === 'path') return given.d
  if (tag === 'circle') return oval(n('cx'), n('cy'), n('r'), n('r'))
  if (tag === 'ellipse') return oval(n('cx'), n('cy'), n('rx'), n('ry'))
  if (tag === 'line') return `M${n('x1')},${n('y1')}L${n('x2')},${n('y2')}`
  if (tag === 'polygon' || tag === 'polyline') {
    const points = numbers(given.points)
    return points.length >= 4 ? `M${points.slice(0, points.length - (points.length % 2)).join(' ')}${tag === 'polygon' ? 'Z' : ''}` : undefined
  }
  if (tag !== 'rect') return undefined
  const [x, y, w, h] = [n('x'), n('y'), n('width'), n('height')]
  if (!(w > 0 && h > 0)) return undefined
  const rx = Math.min(w / 2, given.rx === undefined ? n('ry') : n('rx'))
  const ry = Math.min(h / 2, given.ry === undefined ? n('rx') : n('ry'))
  if (!rx || !ry) return `M${x},${y}h${w}v${h}h${-w}Z`
  const corner = (dx: number, dy: number) => `a${rx},${ry} 0 0 1 ${dx},${dy}`
  return `M${x + rx},${y}H${x + w - rx}${corner(rx, ry)}V${y + h - ry}${corner(-rx, ry)}H${x + rx}${corner(-rx, -ry)}V${y + ry}${corner(rx, -ry)}Z`
}

/**
 * Reads a drawing for a page of this size. `asDrawn` = it was drawn on such a page, so its shapes stand where they
 * are; any other drawing comes over as large as the page and is meant for a frame. Shapes that turn text over them
 * to different colours come apart, back to front. Undefined when nothing in it can be drawn.
 */
export function readSvgShapes(svg: string, page: { width: number; height: number }): { asDrawn: boolean; shapes: Pick<ShapeElement, 'shape' | 'textOver'>[] } | undefined {
  const shapes: { shape: ShapePart[]; textOver?: TextColor }[] = []
  const open: { tag: string; pen: Pen; apart: boolean }[] = []
  let pen: Pen = { matrix: [1, 0, 0, 1, 0, 0], fill: 'ink', width: 1, round: false, evenodd: false }
  let apart = false
  let asDrawn = false
  let [count, data] = [0, 0]
  for (const [, close, name, rest, alone] of svg.matchAll(TAG)) {
    if (!name) continue
    const tag = name.toLowerCase()
    if (close) {
      // An end without its start says nothing.
      const from = open.findLastIndex((item) => item.tag === tag)
      if (from >= 0) ({ pen, apart } = open.splice(from)[0])
      continue
    }
    const given = attributes(rest)
    if (!alone) open.push({ tag, pen, apart })
    if (tag === 'svg' && open.length <= 1) {
      const box = numbers(given.viewbox)
      const [x, y, w, h] = box.length === 4 ? box : [0, 0, numbers(given.width)[0] ?? 0, numbers(given.height)[0] ?? 0]
      asDrawn = !x && !y && w === page.width && h === page.height
      const grow = asDrawn || !(w > 0 && h > 0) ? 1 : Math.min(page.width / w, page.height / h)
      pen = inherit({ ...pen, matrix: [grow, 0, 0, grow, 0, 0] }, given)
      continue
    }
    const own = inherit(pen, given)
    const hidden = apart || APART.has(tag) || given.display === 'none'
    if (!alone) [pen, apart] = [own, hidden]
    const drawn = hidden ? undefined : outline(tag, given)
    const segments = drawn && (own.fill || own.stroke) ? parsePath(drawn) : undefined
    if (!segments) continue
    const d = writePath(transformPath(segments, own.matrix))
    count += 1
    data += d.length
    if (count > SHAPE_LIMITS.parts || data > SHAPE_LIMITS.data) return undefined
    const [a, b, c, e] = own.matrix
    const [least, most] = SHAPE_LIMITS.width
    const width = Math.min(most, Math.max(least, Number((own.width * Math.sqrt(Math.abs(a * e - b * c))).toFixed(2))))
    const part: ShapePart = { d, ...(own.fill ? { fill: own.fill } : {}), ...(own.stroke ? { stroke: own.stroke, width, ...(own.round ? { round: true } : {}) } : {}), ...(own.evenodd ? { evenodd: true } : {}) }
    const last = shapes.at(-1)
    if (last && last.textOver === own.textOver) last.shape.push(part)
    else shapes.push({ shape: [part], ...(own.textOver ? { textOver: own.textOver } : {}) })
  }
  const box = pathBounds(shapes.flatMap(({ shape }) => shape.map(({ d }) => parsePath(d)!)))
  return box.w > 0 || box.h > 0 ? { asDrawn, shapes } : undefined
}
