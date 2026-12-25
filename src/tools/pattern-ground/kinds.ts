import type { Rng } from '../../engine/rng'
import { fmt } from '../pieces/draw'

/*
 * The five patterns. Each draws the whole page twice from the same places: once for the ground and once for the inside
 * of the word (`inside`), where the stripes turn, the colours change places or the layers slip. So the word needs no
 * outline of its own: it is where the pattern breaks. Every kind is the same picture again after a whole `shift`.
 */

export interface PatternRequest {
  width: number
  height: number
  /** How many across. */
  count: number
  fine: number
  /** The share of the pattern that is drawn, 0 to 1. */
  weight: number
  /** 0 is all alike, 1 is each its own. */
  change: number
  shift: number
  /** The ground first, then the colours that stand out from it. */
  colors: string[]
  /** There is a word in it. */
  word: boolean
}

/** How far a cell runs under its neighbours, px. */
const UNDER = 0.8

type Point = [number, number]
type Draw = (inside: boolean) => string

const poly = (points: Point[]) => (points.length > 2 ? `M${points.map(([x, y]) => `${fmt(x)} ${fmt(y)}`).join('L')}Z` : '')
const wrap = (value: number, by: number) => ((value % by) + by) % by

/** The part of a convex shape where `nx x + ny y` is at least `from`. */
function halved(points: Point[], nx: number, ny: number, from: number): Point[] {
  const off = ([x, y]: Point) => nx * x + ny * y - from
  return points.flatMap((a, i): Point[] => {
    const b = points[(i + 1) % points.length]
    const [da, db] = [off(a), off(b)]
    const cross: Point[] = da * db < 0 ? [[a[0] + ((b[0] - a[0]) * da) / (da - db), a[1] + ((b[1] - a[1]) * da) / (da - db)]] : []
    return da >= 0 ? [a, ...cross] : cross
  })
}

/** Square cells over the page, cut evenly on both sides where they do not come out whole. */
function cellsOver({ width, height, count }: PatternRequest) {
  const size = width / count
  const rows = Math.ceil(height / size - 0.02)
  const top = (height - rows * size) / 2
  return { size, cells: Array.from({ length: rows * count }, (_, at) => ({ i: at % count, j: Math.floor(at / count), x: (at % count) * size, y: top + Math.floor(at / count) * size })) }
}

/** Cells of several sizes: two by two of them grown into one where the chance falls. */
function mixedCells(request: PatternRequest, rng: Rng) {
  const { size, cells } = cellsOver(request)
  const rows = cells.length / request.count
  const taken = new Set<number>()
  return cells.flatMap(({ i, j, x, y }, at) => {
    const grows = rng.next() < request.change * 0.55
    if (taken.has(at)) return []
    const four = [at, at + 1, at + request.count, at + request.count + 1]
    if (!grows || i + 1 >= request.count || j + 1 >= rows || four.some((cell) => taken.has(cell))) return [{ x, y, size }]
    four.forEach((cell) => taken.add(cell))
    return [{ x, y, size: size * 2 }]
  })
}

/** With a word the ground keeps to the first two colours and the word has the others, or it could not be read. */
function inksOf({ colors, word }: PatternRequest, inside: boolean): string[] {
  if (!word) return colors
  return inside ? colors.slice(2) : colors.slice(0, 2)
}

interface Cell { x: number; y: number; size: number }

/**
 * Cells side by side, each cut to its square. They are drawn twice, first a little larger: where the edge of two cells
 * falls inside a pixel, what shows through is the cell itself and not a line of the ground.
 */
function tiled<T extends Cell>(cells: T[], name: string, inner: (cell: T, x: number, y: number, size: number) => string): string {
  return [UNDER, 0].map((under) => cells.map((cell, at) => {
    const [x, y, size] = [cell.x - under, cell.y - under, cell.size + 2 * under]
    const id = `cell-${name}-${under ? 'under' : 'over'}-${at}`
    return `<clipPath id="${id}"><rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(size)}" height="${fmt(size)}" /></clipPath><g clip-path="url(#${id})">${inner(cell, x, y, size)}</g>`
  }).join('')).join('')
}

const group = (paths: Map<string, string>) => [...paths].filter(([, d]) => d).map(([color, d]) => `<path fill="${color}" d="${d}" />`).join('')

function stripes(request: PatternRequest, rng: Rng): Draw {
  const { size, cells } = cellsOver(request)
  const { fine, weight, change, shift, colors } = request
  const pitch = size / Math.max(1, fine)
  const drawn = cells.map((cell) => {
    const [turns, way, tinted, tint] = [rng.next() < change, rng.next(), rng.next() < change * 0.3, rng.next()]
    // Round a word the ground stays as it is and only the letters change, each cell to one of the three other ways.
    return { ...cell, way: request.word ? 1 : turns ? Math.floor(way * 4) : 1, within: turns ? 2 + Math.floor(way * 3) : 3, color: tinted ? 1 + Math.floor(tint * (colors.length - 1)) : 1 }
  })
  // Across, up and down the lines meet from cell to cell; so do the slanted ones, whose pitch is measured along the side.
  const NORMALS: Point[] = [[0, 1], [1, 1], [1, 0], [1, -1]]
  return (inside) => {
    const paths = new Map<string, string>()
    for (const { x, y, way, within, color: tinted } of drawn) {
      const color = request.word && !inside ? 1 : tinted
      const [nx, ny] = NORMALS[(inside ? within : way) % 4]
      const square: Point[] = [[x, y], [x + size, y], [x + size, y + size], [x, y + size]]
      const along = square.map(([px, py]) => nx * (px - cells[0].x) + ny * (py - cells[0].y))
      const start = wrap(shift, 1) * pitch
      let d = ''
      for (let k = Math.floor((Math.min(...along) - start) / pitch) - 1; k * pitch + start < Math.max(...along); k += 1) {
        const from = k * pitch + start + nx * cells[0].x + ny * cells[0].y
        d += poly(halved(halved(square, nx, ny, from), -nx, -ny, -(from + pitch * weight)))
      }
      paths.set(colors[color], (paths.get(colors[color]) ?? '') + d)
    }
    return group(paths)
  }
}

function braid(request: PatternRequest): Draw {
  const { width, height, count, fine, weight, change, shift } = request
  const strands = fine <= 1 ? 1 : fine <= 2 ? 2 : fine <= 4 ? 3 : 5
  const tall = height / count
  const waves = Math.max(1, Math.round(width / (tall * (strands === 1 ? 1.6 : 1.3 + strands * 0.25) * (2.6 - 1.6 * change))))
  const length = width / waves
  const thick = (tall * (0.25 + 0.6 * weight)) / (strands === 1 ? 1.2 : 1 + strands * 0.45)
  const reach = Math.max(0, (tall - thick) / 2) * (strands === 1 ? 0.7 : 0.98)
  const parts = 10
  // A strand is over the others through one half of its way and under them through the next, and never crosses where it changes.
  const half = strands === 2 ? Math.PI : Math.PI / 2
  const first = strands === 2 ? -Math.PI / 2 : 0
  return (inside) => {
    const [ground, ...own] = inksOf(request, inside)
    const ink = (strand: number, row: number) => own[(strand + (strands === 1 ? row : 0)) % own.length]
    let body = inside ? `<rect width="${width}" height="${height}" fill="${ground}" />` : ''
    for (let row = 0; row < count; row += 1) {
      const layers: [string, string] = ['', '']
      for (let strand = 0; strand < strands; strand += 1) {
        const phase = (2 * Math.PI * strand) / strands + (row % 2 ? Math.PI : 0) * (strands === 1 ? 1 : 0)
        const goes = 2 * Math.PI * (wrap(shift, 1) + 1)
        const start = Math.floor((phase - goes - first) / half) - 1
        const ds: [string, string] = ['', '']
        let edges = ''
        for (let k = start; ; k += 1) {
          const from = first + k * half
          const at = (angle: number): Point => [((angle - phase + goes) / (2 * Math.PI)) * length, tall * (row + 0.5) - reach * Math.sin(angle)]
          if (at(from)[0] > width) break
          // The ends run on a little, so that no light shows between two pieces; the edge that keeps them apart does not.
          const line = (on: number) => `M${Array.from({ length: parts + 1 }, (_, i) => at(from - on + ((half + 2 * on) * i) / parts)).map(([x, y]) => `${fmt(x)} ${fmt(y)}`).join('L')}`
          const over = wrap(k, 2) === 0
          ds[over ? 1 : 0] += line(0.06)
          if (over) edges += line(-0.06)
        }
        const pen = (d: string, color: string, w: number) => `<path fill="none" stroke="${color}" stroke-width="${fmt(w)}" stroke-linejoin="round" d="${d}" />`
        layers[0] += pen(ds[0], ink(strand, row), thick)
        layers[1] += (strands > 1 ? pen(edges, ground, thick + tall * 0.07) : '') + pen(ds[1], ink(strand, row), thick)
      }
      body += layers.join('')
    }
    return body
  }
}

function rings(request: PatternRequest, rng: Rng): Draw {
  const { fine, weight, change, shift, colors } = request
  const drawn = mixedCells(request, rng).map((cell) => ({ ...cell, form: rng.next() < change * 0.5 ? 1 + Math.floor(rng.next() * 2) : 0, from: Math.floor(rng.next() * (change > 0 ? colors.length : 1)) }))
  const pair = [1 - weight, weight]
  return (inside) =>
    tiled(drawn, inside ? 'in' : 'out', ({ form, from }, x, y, size) => {
      const [cx, cy, reach] = [x + size / 2, y + size / 2, form === 1 ? size / 2 : size * Math.SQRT1_2]
      const step = size / Math.max(1, fine)
      const own = inksOf(request, inside)
      const color = (ring: number) => own[wrap(ring + from, own.length)]
      let body = ''
      // Two rings a step, a wide and a narrow one; a whole shift brings each colour back to where it was.
      const goes = wrap(shift, 1) * own.length * (own.length % 2 ? 2 : 1)
      const edges: { r: number; ring: number }[] = []
      for (let ring = -2 * colors.length; ; ring += 1) {
        const place = ring + goes
        const [whole, part] = [Math.floor(place / 2), wrap(place, 2)]
        const r = (whole + (part <= 1 ? part * pair[1] : pair[1] + (part - 1) * pair[0])) * step
        edges.push({ r, ring })
        if (r > reach) break
      }
      for (const { r, ring } of edges.reverse()) {
        if (r <= 0) continue
        const fill = color(ring)
        const wide = Math.min(r, reach * 1.02)
        if (form === 0) body += `<circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(wide)}" fill="${fill}" />`
        else if (form === 1) body += `<rect x="${fmt(cx - wide)}" y="${fmt(cy - wide)}" width="${fmt(2 * wide)}" height="${fmt(2 * wide)}" fill="${fill}" />`
        else body += `<path d="${poly([[cx, cy - wide * Math.SQRT2], [cx + wide * Math.SQRT2, cy], [cx, cy + wide * Math.SQRT2], [cx - wide * Math.SQRT2, cy]])}" fill="${fill}" />`
      }
      return body
    })
}

/** The parts, in a place 1 by 1. Each reaches the sides at corners or half way, so neighbours join into larger forms. */
const PARTS: ((lines: number, weight: number) => string)[] = [
  () => 'M0 0H1A1 1 0 0 1 0 1Z',
  () => 'M0 0A.5 .5 0 0 0 1 0Z M0 1A.5 .5 0 0 1 1 1Z',
  () => 'M0 0A1 1 0 0 1 1 1A1 1 0 0 1 0 0Z',
  () => 'M0 0H1L0 1Z',
  () => 'M0 0H1L.5 .5Z M0 1H1L.5 .5Z',
  () => 'M0 .5A.5 .5 0 0 1 1 .5A.5 .5 0 0 1 0 .5Z',
  (lines, weight) => Array.from({ length: lines }, (_, i) => {
    const [out, into] = [(lines - i) / lines, (lines - i - weight) / lines]
    return `M0 0H0V${fmt(out)}A${fmt(out)} ${fmt(out)} 0 0 0 ${fmt(out)} 0H${fmt(Math.max(0, into))}${into > 0.001 ? `A${fmt(into)} ${fmt(into)} 0 0 1 0 ${fmt(into)}Z` : 'Z'}`
  }).join(''),
  (lines, weight) => Array.from({ length: lines }, (_, i) => `M0 ${fmt(i / lines)}H1V${fmt((i + weight) / lines)}H0Z`).join(''),
]

function parts(request: PatternRequest, rng: Rng): Draw {
  const { fine, weight, change, shift, colors } = request
  const own = 2 + Math.round(change * (PARTS.length - 2))
  const order = PARTS.map((_, i) => ({ i, by: rng.next() })).sort((a, b) => a.by - b.by).map(({ i }) => i).slice(0, own)
  const drawn = mixedCells(request, rng).map((cell) => {
    const [part, turn, on, under] = [order[Math.floor(rng.next() * order.length)], Math.floor(rng.next() * 4), rng.next(), rng.next()]
    // The ground takes half of the places, so the page keeps one colour that holds it together.
    const base = under < 0.5 ? 0 : 1 + Math.floor(rng.next() * (colors.length - 1))
    return { ...cell, part, turn, base, step: 1 + Math.floor(on * (colors.length - 1)) }
  })
  return (inside) => {
    const own = inksOf(request, inside)
    const inks = ({ base, step }: (typeof drawn)[number]) => {
      const under = base % own.length
      return { under: own[under], on: own[(under + 1 + ((step - 1) % (own.length - 1))) % own.length] }
    }
    // All the squares lie under all the forms, and a form runs a little over its square's edge: two forms of one colour meet without a line.
    const squares = [UNDER, 0].map((over) => drawn.map((cell) => `<rect x="${fmt(cell.x - over)}" y="${fmt(cell.y - over)}" width="${fmt(cell.size + 2 * over)}" height="${fmt(cell.size + 2 * over)}" fill="${inks(cell).under}" />`).join('')).join('')
    const turned = wrap(shift, 1) * 360
    return squares + drawn.map((cell, at) => {
      const [x, y, size] = [cell.x - UNDER, cell.y - UNDER, cell.size + 2 * UNDER].map(fmt)
      const id = `cell-${inside ? 'in' : 'out'}-${at}`
      return `<clipPath id="${id}"><rect x="${x}" y="${y}" width="${size}" height="${size}" /></clipPath><g clip-path="url(#${id})"><path transform="translate(${x} ${y}) scale(${size}) rotate(${fmt(cell.turn * 90 + turned)} .5 .5)" d="${PARTS[cell.part](Math.max(1, fine), weight)}" fill="${inks(cell).on}" /></g>`
    }).join('')
  }
}

function strata(request: PatternRequest, rng: Rng): Draw {
  const { width, height, count, fine, weight, change, shift, colors } = request
  const more = 3
  const tall = height / count
  const raw = Array.from({ length: count + 2 * more }, () => 0.55 + rng.next() * 0.9 * (0.3 + 0.7 * change) + (1 - change) * 0.3)
  const scale = (raw.length * tall) / raw.reduce((sum, value) => sum + value, 0)
  let y = -more * tall
  const layers = raw.map((value, at) => {
    const top = y
    y += value * scale
    return {
      top, tall: value * scale, color: at % colors.length, way: rng.next() < 0.5 ? -1 : 1,
      waves: [1, 2, 3].map((times) => ({ times, high: ((rng.next() * 0.9 + 0.3) * Math.min(tall, width / 8) * (0.1 + 0.9 * change) * 0.62) / times ** 0.8, phase: rng.next() * 2 * Math.PI })),
    }
  })
  const steps = 64
  const edge = (layer: (typeof layers)[number], down: number) => Array.from({ length: steps + 1 }, (_, i): Point => {
    const x = (width * i) / steps
    const rise = layer.waves.reduce((sum, { times, high, phase }) => sum + high * Math.sin(2 * Math.PI * times * (i / steps + layer.way * wrap(shift, 1)) + phase), 0)
    return [x, layer.top + rise + down]
  })
  // Inside the word the ground has slipped, by about a layer and a half.
  const slip = tall * 1.5
  return (inside) => layers.map((layer) => {
    const down = inside ? slip : 0
    const line = edge(layer, down)
    const fill = `<path fill="${colors[layer.color]}" d="${poly([...line, [width, height * 1.4], [0, height * 1.4]])}" />`
    const next = colors[(layer.color + 1) % colors.length]
    const pitch = layer.tall / Math.max(1, fine)
    const ruled = fine > 1 && layer.color !== 0
      ? Array.from({ length: fine - 1 }, (_, k) => `M${edge(layer, down + pitch * (k + 1)).map(([x, at]) => `${fmt(x)} ${fmt(at)}`).join('L')}`).join('')
      : ''
    return fill + (ruled ? `<path fill="none" stroke="${next}" stroke-width="${fmt(pitch * weight * 0.6)}" d="${ruled}" />` : '')
  }).join('')
}

export const KINDS = { stripes, braid, rings, parts, strata } satisfies Record<string, (request: PatternRequest, rng: Rng) => Draw>
export type PatternKind = keyof typeof KINDS
