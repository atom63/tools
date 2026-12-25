import { textTurns, type Layer } from '../../src/page/render'
import { resolvePage } from '../../src/page/resolve'
import { parsePath, pathBounds, transformPath, writePath, type Matrix, type PathPoint, type Segment } from '../../src/shape/path'
import { recolor, shapeColors } from '../../src/shape/shape'
import { readSvgShapes } from '../../src/shape/svg'
import { SHAPE_IDS, SHAPE_STYLES } from '../../src/layout-editor/shapeStyles'
import type { ResolvedPage, ShapePart } from '../../src/page/types'
import { tools } from '../../src/tools'
import { assert, fc, holds, type Property } from './harness'

const n = fc.integer({ min: -2000, max: 2000 })
const list = (count: number) => fc.tuple(...Array.from({ length: count }, () => n)).map((values) => values.join(' '))
const command = fc.oneof(
  ...[['L', 2], ['l', 2], ['H', 1], ['h', 1], ['V', 1], ['v', 1], ['C', 6], ['c', 6], ['S', 4], ['s', 4], ['Q', 4], ['q', 4], ['T', 2], ['t', 2]].map(([letter, count]) => list(count as number).map((values) => `${letter}${values}`)),
  fc.tuple(fc.constantFrom('A', 'a'), fc.integer({ min: 0, max: 900 }), fc.integer({ min: 0, max: 900 }), fc.integer({ min: 0, max: 180 }), fc.constantFrom('0', '1'), fc.constantFrom('0', '1'), n, n).map(([letter, rx, ry, turn, large, sweep, x, y]) => `${letter}${rx} ${ry} ${turn} ${large}${sweep}${x} ${y}`),
  fc.constantFrom('Z', 'z'),
)
/** Path data as people write it; after a close comes a move, as a number may not follow one. */
const data = fc.tuple(list(2), fc.array(command, { minLength: 1, maxLength: 12 })).map(([start, rest]) => `M${start}${rest.join('')}`)

/** Points along every piece of a path, worked out without the code under test. */
function along(segments: Segment[]): PathPoint[] {
  let [at, start]: PathPoint[] = [{ x: 0, y: 0 }, { x: 0, y: 0 }]
  return segments.flatMap(({ to, points }) => {
    const from = at
    at = to === 'Z' ? start : points.at(-1)!
    if (to === 'M') start = at
    if (to !== 'C') return []
    const [one, two, end] = points as [PathPoint, PathPoint, PathPoint]
    return Array.from({ length: 21 }, (_, i) => {
      const t = i / 20
      const mix = (key: 'x' | 'y') => from[key] * (1 - t) ** 3 + 3 * one[key] * t * (1 - t) ** 2 + 3 * two[key] * t * t * (1 - t) + end[key] * t ** 3
      return { x: mix('x'), y: mix('y') }
    })
  })
}

const color = fc.constantFrom('ink', 'accent', 'secondary', 'background', '#a1b2c3')
const anything = fc.oneof(fc.string(), fc.double(), fc.constant(null), fc.boolean(), fc.constant('"><script>x</script>'))
const rawPart = fc.record({ d: data, fill: fc.oneof(color, anything), stroke: fc.oneof(color, anything), width: fc.oneof(fc.double({ min: 1, max: 100, noNaN: true }), anything), round: anything, evenodd: anything }, { requiredKeys: ['d'] })

const read = (element: object) => resolvePage({ format: 'axis/2', elements: [{ id: 's', ...element }] }, tools)

export const properties: Property[] = [
  {
    name: 'page shapes: path data reads, writes back the same, and its box holds every point of it',
    fix: 'no past bug: written with the shapes',
    check: () =>
      holds(data, 400, (d) => {
        const segments = parsePath(d)
        assert(segments, `not read: ${d}`)
        const written = writePath(segments)
        assert(writePath(parsePath(written)!) === written, 'what is written reads as something else')
        // A move alone draws nothing, so it has no place.
        if (!segments.some(({ to }) => to === 'L' || to === 'C')) return
        const { x, y, w, h } = pathBounds([segments])
        for (const point of along(segments)) assert(point.x >= x - 0.01 && point.x <= x + w + 0.01 && point.y >= y - 0.01 && point.y <= y + h + 0.01, 'the path leaves its box')
        const moved = pathBounds([transformPath(segments, [2, 0, 0, 3, 40, -7])])
        assert(Math.abs(moved.x - (2 * x + 40)) < 0.01 && Math.abs(moved.w - 2 * w) < 0.01 && Math.abs(moved.y - (3 * y - 7)) < 0.01 && Math.abs(moved.h - 3 * h) < 0.01, 'the box does not scale with its path')
      }),
  },
  {
    name: 'page shapes: a full circle of arcs is round, whatever its size and turn',
    fix: 'no past bug: written with the shapes',
    check: () =>
      holds(fc.record({ r: fc.integer({ min: 1, max: 3000 }), degrees: fc.integer({ min: 0, max: 359 }), sweep: fc.constantFrom(0, 1) }), 200, ({ r, degrees, sweep }) => {
        const turn = (degrees * Math.PI) / 180
        const [x, y] = [r * Math.cos(turn), r * Math.sin(turn)]
        const segments = parsePath(`M${x} ${y}A${r} ${r} 0 1 ${sweep} ${-x} ${-y}A${r} ${r} 0 1 ${sweep} ${x} ${y}Z`)!
        for (const point of along(segments)) assert(Math.abs(Math.hypot(point.x, point.y) / r - 1) < 2e-5, 'a point is off the circle')
      }),
  },
  {
    name: 'page shapes: no file can put markup in the picture, and whatever is wrong is said',
    fix: 'no past bug: written with the shapes',
    check: () => {
      holds(fc.record({ shape: fc.array(rawPart, { minLength: 1, maxLength: 4 }), textOver: fc.oneof(color, anything) }, { requiredKeys: ['shape'] }), 200, (element) => {
        const page = read(element)
        assert('elements' in page, 'a page with paths that read is refused')
        const [shape] = (page as ResolvedPage).elements
        assert(shape.kind === 'shape', 'not a shape')
        for (const { d, fill, stroke, width } of shape.shape.parts) {
          assert(/^[MLCZ0-9 .-]+$/.test(d), `path data holds ${d}`)
          for (const paint of [fill, stroke]) assert(paint === undefined || /^(ink|accent|secondary|background|#[0-9a-f]{6})$/.test(paint), `a paint is ${String(paint)}`)
          assert(fill || stroke, 'a part that nothing draws')
          assert(Number.isFinite(width) && width > 0, 'a stroke has no width')
        }
      })
      holds(fc.oneof(anything, fc.string().map((text) => `M0 0${text}<`)), 200, (d) => assert(!('elements' in read({ shape: [{ d }] })), 'junk is taken for path data'))
    },
  },
  {
    name: 'page shapes: a drawing comes in where its transforms put it',
    fix: 'no past bug: written with the shapes',
    check: () =>
      holds(fc.record({ x: n, y: n, w: fc.integer({ min: 1, max: 900 }), h: fc.integer({ min: 1, max: 900 }), dx: n, dy: n, turn: fc.constantFrom(0, 90, 180, 270), scale: fc.constantFrom(1, 2) }), 200, ({ x, y, w, h, dx, dy, turn, scale }) => {
        const svg = `<svg viewBox="0 0 1600 2000"><defs><rect width="9" height="9"/></defs><g transform="translate(${dx} ${dy}) rotate(${turn})" fill="@accent" data-type="@background"><rect x="${x}" y="${y}" width="${w}" height="${h}" transform="scale(${scale})"/></g><circle r="0"/></svg>`
        const drawing = readSvgShapes(svg, { width: 1600, height: 2000 })
        assert(drawing?.asDrawn && drawing.shapes.length === 1 && drawing.shapes[0].shape.length === 1, 'one rect is not one shape')
        const [{ shape, textOver }] = drawing!.shapes
        assert(textOver === 'background' && shape[0].fill === 'accent', 'its colours are lost')
        const [cos, sin] = [Math.round(Math.cos((turn * Math.PI) / 180)), Math.round(Math.sin((turn * Math.PI) / 180))]
        const matrix: Matrix = [scale * cos, scale * sin, -scale * sin, scale * cos, dx, dy]
        const want = pathBounds([transformPath(parsePath(`M${x} ${y}h${w}v${h}h${-w}Z`)!, matrix)])
        const got = pathBounds([parsePath(shape[0].d)!])
        for (const key of ['x', 'y', 'w', 'h'] as const) assert(Math.abs(want[key] - got[key]) < 0.02, `${key} is ${got[key]}, not ${want[key]}`)
      }),
  },
  {
    name: 'page shapes: a colour changes everywhere it is used and nowhere else',
    fix: 'no past bug: written with the shapes',
    check: () =>
      holds(fc.record({ parts: fc.array(fc.record({ d: fc.constant('M0 0L9 9'), fill: color, stroke: color }, { requiredKeys: ['d'] }), { minLength: 1, maxLength: 6 }), to: color }), 200, ({ parts, to }) => {
        const [from, ...others] = shapeColors(parts as ShapePart[])
        const after = shapeColors(recolor(parts as ShapePart[], from, to as typeof from))
        assert(from === to || !after.includes(from), 'the old colour is still there')
        assert([...after].sort().join() === [...new Set([to, ...others])].sort().join(), 'another colour changed')
      }),
  },
  {
    name: 'page shapes: text turns colour on every shape behind it that asks and meets it, and on none in front',
    fix: 'no past bug: written with the shapes',
    check: () =>
      holds(fc.record({ xs: fc.array(fc.record({ x: fc.integer({ min: 0, max: 1500 }), asks: fc.boolean() }), { minLength: 1, maxLength: 4 }), at: fc.nat({ max: 4 }), text: fc.integer({ min: 0, max: 1400 }) }), 200, ({ xs, at, text }) => {
        const shapes = xs.map(({ x, asks }, i) => ({ id: `s${i}`, shape: [{ d: `M${x} 0h100v100h-100Z` }], ...(asks ? { textOver: 'background' } : {}) }))
        const page = resolvePage({ format: 'axis/2', elements: shapes }, tools) as ResolvedPage
        const place = (box: Layer['box']) => ({ frame: box, box, rotate: 0, opacity: 1, shift: { x: 0, y: 0 }, zoom: 1, clipped: false })
        const layers = page.elements.map((element) => ({ ...place(element.kind === 'shape' ? element.shape.box : { x: 0, y: 0, w: 0, h: 0 }), kind: 'shape', id: element.id, shape: element.kind === 'shape' ? element.shape : undefined, x: 0, y: 0, scale: { x: 1, y: 1 } }) as Layer)
        const place0 = Math.min(at, layers.length)
        const { masks, over } = textTurns(layers.toSpliced(place0, 0, { ...place({ x: text, y: 20, w: 200, h: 40 }), kind: 'text', id: 't', runs: [], color: '#000000' }), page, (id) => id, () => '')
        const want = xs.slice(0, place0).flatMap(({ x, asks }, i) => (asks && x < text + 200 && text < x + 100 ? [`s${i}`] : []))
        assert((over.t?.turns ?? []).map(({ mask }) => mask.split('__')[0]).join() === want.join(), 'the wrong shapes turn it')
        for (const { mask } of over.t?.turns ?? []) assert(masks.includes(`<mask id="${mask}"`), 'a mask is missing')
      }),
  },
  {
    name: 'page shapes: every shape of the library is drawn, in a box of a sensible size',
    fix: 'no past bug: written with the shapes',
    check: () => {
      for (const id of SHAPE_IDS) {
        const page = read({ ...SHAPE_STYLES[id], textOver: 'background' })
        assert('elements' in page && !page.issues.length, `${id}: ${JSON.stringify(page.issues)}`)
        const [element] = (page as ResolvedPage).elements
        const box = element.kind === 'shape' ? element.shape.box : undefined
        assert(box && Math.abs(box.x) < 0.01 && Math.abs(box.y) < 0.01 && box.w >= 800 && box.h >= 180, `${id}: its box is ${JSON.stringify(box)}`)
      }
    },
  },
]
