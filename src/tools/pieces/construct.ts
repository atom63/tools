import { fmt } from './draw'

/* Construction lines: a layout's own geometry, drawn from the boxes its elements take. Nothing here is made up: every line
 * lies on an edge, a corner or a middle, and every number is a length on the page. */

export const CONSTRUCT_STYLES = ['edges', 'nodes', 'measure', 'rays'] as const
export type ConstructStyle = (typeof CONSTRUCT_STYLES)[number]

export interface ConstructSettings {
  style: ConstructStyle
  /** How many elements it is drawn from, the largest first. */
  count: number
  /** How far the lines run past the elements, 0 to 1: at 1 to the page's edge. */
  reach: number
  /** The width of a line, page px. */
  weight: number
  color: string
  /** Lengths and places are written beside the lines. */
  numbers: boolean
}

/** Where an element stands: its middle, its size, and its turn in radians. */
export interface Standing {
  x: number
  y: number
  w: number
  h: number
  turn: number
  /** Small type: a line stops short of it and goes on behind it. */
  small?: boolean
}

type Point = [number, number]

/** An element cut at a fold, as the two boxes its halves stand in, the lower one `gap` further down. */
export function cutStanding(box: Standing, { at, gap }: { at: number; gap: number }): Standing[] {
  const corners = cornersOf(box)
  const halves = [-1, 1].map((side) => corners.flatMap((from, i): Point[] => {
    const to = corners[(i + 1) % 4]
    const [a, b] = [(from[1] - at) * side, (to[1] - at) * side]
    const cross: Point[] = a * b < 0 ? [[from[0] + ((to[0] - from[0]) * a) / (a - b), at]] : []
    return [...(a >= 0 ? [from] : []), ...cross]
  }))
  // Whole on one side of the line, it keeps its turn.
  if (corners.every(([, y]) => y <= at)) return [box]
  if (corners.every(([, y]) => y >= at)) return [{ ...box, y: box.y + gap }]
  return halves.map((points, i) => {
    const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y + i * gap)]
    const [left, right, top, foot] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    return { ...box, x: (left + right) / 2, y: (top + foot) / 2, w: right - left, h: foot - top, turn: 0 }
  })
}

/** Digits as strokes on a field 4 wide and 6 high, so that a number needs no typeface: a plotter's hand. */
const STROKES: Record<string, string> = {
  0: 'M1 0H3L4 1V5L3 6H1L0 5V1Z',
  1: 'M1 1L2 0V6M1 6H3',
  2: 'M0 1L1 0H3L4 1V2L0 6H4',
  3: 'M0 0H4L2 2.4H3L4 3.4V5L3 6H1L0 5',
  4: 'M3 6V0L0 4H4',
  5: 'M4 0H0V2.6H3L4 3.6V5L3 6H0',
  6: 'M3 0H2L0 2.4V5L1 6H3L4 5V3.6L3 2.6H0',
  7: 'M0 0H4L1.5 6',
  8: 'M1 0H3L4 1V2L3 2.8H1L0 2V1ZM1 2.8H3L4 3.8V5L3 6H1L0 5V3.8Z',
  9: 'M1 6H2L4 3.6V1L3 0H1L0 1V2.4L1 3.4H4',
  x: 'M.5 2L3.5 5M3.5 2L.5 5',
}
/** From one digit to the next, in the same field. */
const STEP = 5.6

const widthOf = (text: string, size: number) => (text.length * STEP - (STEP - 4)) * (size / 6)

/** A number `size` px high whose top left corner is at a point. */
function written(text: string, [x, y]: Point, size: number, weight: number): string {
  const s = size / 6
  return [...text].map((sign, i) => (STROKES[sign] ? `<path d="${STROKES[sign]}" transform="translate(${fmt(x + i * STEP * s)} ${fmt(y)}) scale(${fmt(s)})" stroke-width="${fmt(weight / s)}" />` : '')).join('')
}

const cornersOf = ({ x, y, w, h, turn }: Standing): Point[] => {
  const [c, s] = [Math.cos(turn), Math.sin(turn)]
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as Point[]).map(([i, j]) => [x + (i * w * c) / 2 - (j * h * s) / 2, y + (i * w * s) / 2 + (j * h * c) / 2])
}

/** Two edges this near are one line, px. */
const SAME = 6

/** A line through two points, run on past both by a share of the way to the page's edge. */
function runOn([ax, ay]: Point, [bx, by]: Point, share: number, { width, height }: { width: number; height: number }): [Point, Point] {
  const [dx, dy] = [bx - ax, by - ay]
  const until = (x: number, y: number, dx: number, dy: number) => Math.max(0, Math.min(dx > 1e-6 ? (width - x) / dx : dx < -1e-6 ? -x / dx : Infinity, dy > 1e-6 ? (height - y) / dy : dy < -1e-6 ? -y / dy : Infinity))
  const [on, back] = [until(bx, by, dx, dy) * share, until(ax, ay, -dx, -dy) * share]
  return [[ax - dx * back, ay - dy * back], [bx + dx * on, by + dy * on]]
}

/** Room between small type and the end of a line that would cross it, px. */
const CLEAR = 14

/** What is left of a line outside a box, `pad` px larger on every side: none, one or two pieces. */
function outside([from, to]: [Point, Point], { x, y, w, h, turn }: Standing, pad: number): [Point, Point][] {
  const [c, s] = [Math.cos(turn), Math.sin(turn)]
  const own = ([px, py]: Point): Point => [(px - x) * c + (py - y) * s, (py - y) * c - (px - x) * s]
  const [a, b] = [own(from), own(to)]
  let [enter, leave] = [0, 1]
  for (const [i, half] of [[0, w / 2 + pad], [1, h / 2 + pad]]) {
    const by = b[i] - a[i]
    if (Math.abs(by) < 1e-6) {
      if (Math.abs(a[i]) >= half) return [[from, to]]
      continue
    }
    const [near, far] = [(-half - a[i]) / by, (half - a[i]) / by].sort((p, q) => p - q)
    enter = Math.max(enter, near)
    leave = Math.min(leave, far)
  }
  if (enter >= leave) return [[from, to]]
  const at = (t: number): Point => [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]
  return [...(enter > 0 ? [[from, at(enter)] as [Point, Point]] : []), ...(leave < 1 ? [[at(leave), to] as [Point, Point]] : [])]
}

export function drawConstruct(standing: Standing[], page: { width: number; height: number }, { style, count, reach, weight, color, numbers }: ConstructSettings): string {
  // A picture that fills the page has no edges to draw.
  const boxes = standing
    .filter(({ w, h }) => w > 1 && h > 1 && !(w > page.width * 0.96 && h > page.height * 0.96))
    .sort((a, b) => b.w * b.h - a.w * a.h)
    .slice(0, Math.max(1, Math.round(count)))
  const out: string[] = []
  // The lines a small text is itself measured by lie on its edges, so only its inside is kept free of them.
  const small = standing.filter((box) => box.small && box.w > 1 && box.h > 1).map((box) => ({ box, pad: boxes.includes(box) ? -1 : CLEAR }))
  const line = (from: Point, to: Point, more = '') => {
    const pieces = small.reduce((left, { box, pad }) => left.flatMap((piece) => outside(piece, box, pad)), [[from, to]] as [Point, Point][])
    for (const [[ax, ay], [bx, by]] of pieces) out.push(`<path d="M${fmt(ax)} ${fmt(ay)}L${fmt(bx)} ${fmt(by)}"${more} />`)
  }
  /** A drawing given as its points as well: whole where no small type is in its way, else what is left of it. */
  const trace = (drawing: string, points: Point[]) => {
    const pieces = points.slice(1).map((to, i) => small.reduce((left, { box, pad }) => left.flatMap((piece) => outside(piece, box, pad)), [[points[i], to]] as [Point, Point][]))
    if (pieces.every((left, i) => left.length === 1 && left[0][0] === points[i] && left[0][1] === points[i + 1])) return out.push(drawing)
    let d = ''
    let last: Point | undefined
    for (const [from, to] of pieces.flat()) {
      d += `${last === from ? '' : `M${fmt(from[0])} ${fmt(from[1])}`}L${fmt(to[0])} ${fmt(to[1])}`
      last = to
    }
    return d && out.push(`<path d="${d}" />`)
  }
  const circle = ([cx, cy]: Point, r: number) => {
    const points = Array.from({ length: 120 }, (_, i): Point => [cx + r * Math.cos((i * Math.PI) / 60), cy + r * Math.sin((i * Math.PI) / 60)])
    trace(`<circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(r)}" />`, [...points, points[0]])
  }
  /** Whether a mark at a point would lie on small type. */
  const onSmall = ([x, y]: Point) => small.some(({ box, pad }) => {
    const [c, s] = [Math.cos(box.turn), Math.sin(box.turn)]
    return Math.abs((x - box.x) * c + (y - box.y) * s) < box.w / 2 + pad && Math.abs((y - box.y) * c - (x - box.x) * s) < box.h / 2 + pad
  })
  const size = 15 + 3 * weight
  const heavy = weight * 1.7
  /** The upright box round an element. */
  const round = (box: Standing) => {
    const [xs, ys] = [cornersOf(box).map(([x]) => x), cornersOf(box).map(([, y]) => y)]
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }
  }
  /** What no number may lie on: the page's own type and pictures, and the numbers that stand already. One that would is left out. */
  const solid = standing.filter(({ w, h }) => w > 1 && h > 1 && w * h < page.width * page.height * 0.9)
  const upright = ({ turn }: Standing) => Math.abs(Math.sin(2 * turn)) < 0.05
  const said = solid.filter(upright).map(round)
  const turned = solid.filter((box) => !upright(box))
  /** Whether a number's box meets a turned element: it is the smaller of the two, so a few of its points tell. */
  const onTurned = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }) =>
    turned.some((box) => {
      const [c, s] = [Math.cos(box.turn), Math.sin(box.turn)]
      return [0, 0.25, 0.5, 0.75, 1].some((i) => [0, 0.5, 1].some((j) => {
        const [dx, dy] = [x + i * w - box.x, y + j * h - box.y]
        return Math.abs(dx * c + dy * s) < box.w / 2 + 4 && Math.abs(dy * c - dx * s) < box.h / 2 + 4
      }))
    })
  const say = (text: string, x: number, y: number) => {
    if (!numbers) return
    const own = { x: Math.min(page.width - 12 - widthOf(text, size), Math.max(12, x)), y: Math.min(page.height - 12 - size, Math.max(12, y)), w: widthOf(text, size), h: size }
    if (said.some((other) => own.x < other.x + other.w + CLEAR && other.x < own.x + own.w + CLEAR && own.y < other.y + other.h + 4 && other.y < own.y + own.h + 4)) return
    if (onTurned(own)) return
    said.push(own)
    out.push(written(text, [own.x, own.y], size, Math.max(1.4, weight)))
  }
  const cross = ([x, y]: Point, arm: number, turn = 0) => {
    const [c, s] = [Math.cos(turn) * arm, Math.sin(turn) * arm]
    line([x - c, y - s], [x + c, y + s], ` stroke-width="${fmt(heavy)}"`)
    line([x + s, y - c], [x - s, y + c], ` stroke-width="${fmt(heavy)}"`)
  }
  const handle = ([x, y]: Point, half: number, full = false) => onSmall([x, y]) || out.push(`<rect x="${fmt(x - half)}" y="${fmt(y - half)}" width="${fmt(2 * half)}" height="${fmt(2 * half)}" stroke-width="${fmt(heavy)}"${full ? ` fill="${color}"` : ''} />`)
  const px = (value: number) => String(Math.round(value))

  if (style === 'edges') {
    const known: [Point, Point][] = []
    for (const box of boxes) {
      const corners = cornersOf(box)
      corners.forEach((from, i) => {
        const [a, b] = runOn(from, corners[(i + 1) % 4], reach, page)
        // Elements that share an edge share its line, which is what the drawing is there to show.
        const twin = known.find(([c, d]) => Math.min(Math.hypot(a[0] - c[0], a[1] - c[1]) + Math.hypot(b[0] - d[0], b[1] - d[1]), Math.hypot(a[0] - d[0], a[1] - d[1]) + Math.hypot(b[0] - c[0], b[1] - c[1])) < 2 * SAME)
        if (twin) return
        known.push([a, b])
        line(a, b)
      })
      for (const corner of corners) cross(corner, 11 + 2 * weight, box.turn)
    }
    // Where each line meets the page's edge, how far along it is.
    for (const [a, b] of known) {
      if (Math.abs(a[0] - b[0]) < 1) say(px(a[0]), a[0] + 8, 14)
      if (Math.abs(a[1] - b[1]) < 1) say(px(a[1]), 14, a[1] + 8)
    }
  }

  if (style === 'nodes') {
    for (const box of boxes) {
      const corners = cornersOf(box)
      trace(`<path d="M${corners.map(([x, y]) => `${fmt(x)} ${fmt(y)}`).join('L')}Z" />`, [...corners, corners[0]])
      corners.forEach((corner, i) => {
        handle(corner, 5 + 1.5 * weight)
        const next = corners[(i + 1) % 4]
        if (Math.hypot(next[0] - corner[0], next[1] - corner[1]) > 160) handle([(corner[0] + next[0]) / 2, (corner[1] + next[1]) / 2], 3 + weight, true)
      })
      say(`${px(box.w)}x${px(box.h)}`, corners[3][0], corners[3][1] + 16 + 2 * weight)
    }
    // From the middle of one to the middle of the next as they come down the page, a curve with its handles showing.
    const down = [...boxes].sort((a, b) => a.y - b.y || a.x - b.x)
    down.slice(1).forEach((to, i) => {
      const from = down[i]
      const pull = (to.y - from.y) * (0.25 + 0.6 * reach)
      // A handle is there to be seen, so it ends on the page.
      const within = (x: number) => Math.min(page.width - 40, Math.max(40, x))
      const [a, b]: Point[] = [[within(from.x + pull), from.y], [within(to.x - pull), to.y]]
      const along = Array.from({ length: 61 }, (_, k): Point => {
        const [t, u] = [k / 60, 1 - k / 60]
        const at = (p: number, q: number, r: number, s: number) => u * u * u * p + 3 * u * u * t * q + 3 * u * t * t * r + t * t * t * s
        return [at(from.x, a[0], b[0], to.x), at(from.y, a[1], b[1], to.y)]
      })
      trace(`<path d="M${fmt(from.x)} ${fmt(from.y)}C${fmt(a[0])} ${fmt(a[1])} ${fmt(b[0])} ${fmt(b[1])} ${fmt(to.x)} ${fmt(to.y)}" />`, along)
      line([from.x, from.y], a, ' stroke-dasharray="3 7"')
      line([to.x, to.y], b, ' stroke-dasharray="3 7"')
      for (const [x, y] of [a, b]) if (!onSmall([x, y])) out.push(`<circle cx="${fmt(x)}" cy="${fmt(y)}" r="${fmt(4 + weight)}" fill="${color}" />`)
    })
    for (const { x, y } of boxes) handle([x, y], 5 + 1.5 * weight)
  }

  if (style === 'measure') {
    const off = 26 + 6 * weight
    const tick = 8 + 2 * weight
    for (const { x, y, w, h, turn } of boxes) {
      const [c, s] = [Math.cos(turn), Math.sin(turn)]
      const at = (i: number, j: number): Point => [x + i * c - j * s, y + i * s + j * c]
      const [left, right, top, foot] = [-w / 2, w / 2, -h / 2, h / 2]
      // The width stands above and the height at the left, on the other side where the page has no room.
      const over = at(0, top - off)[1] > 16 ? top - off : foot + off
      const beside = at(left - off, 0)[0] > 16 ? left - off : right + off
      const past = 2 + reach * 60
      const inner = over < 0 ? top : foot
      const side = beside < 0 ? left : right
      line(at(left, over), at(right, over))
      line(at(beside, top), at(beside, foot))
      for (const i of [left, right]) {
        line(at(i, inner), at(i, over + Math.sign(over) * past))
        line(at(i - tick, over + tick), at(i + tick, over - tick), ` stroke-width="${fmt(heavy)}"`)
      }
      for (const j of [top, foot]) {
        line(at(side, j), at(beside + Math.sign(beside) * past, j))
        line(at(beside - tick, j + tick), at(beside + tick, j - tick), ` stroke-width="${fmt(heavy)}"`)
      }
      const [wx, wy] = at(0, over)
      const [hx, hy] = at(beside, 0)
      say(px(w), wx - widthOf(px(w), size) / 2, over < 0 ? wy - size - 8 : wy + 8)
      say(px(h), beside < 0 ? hx + 10 : hx - 10 - widthOf(px(h), size), hy - size / 2)
    }
  }

  if (style === 'rays' && boxes.length) {
    // From the middle of the largest, the two rays that just touch each of the others, so none runs through what it measures.
    const [first, ...rest] = boxes
    const from: Point = [first.x, first.y]
    for (const box of rest.length ? rest : [first]) {
      const ahead = Math.atan2(box.y - from[1], box.x - from[0])
      const aside = ([x, y]: Point) => Math.sin(Math.atan2(y - from[1], x - from[0]) - ahead)
      const corners = cornersOf(box).sort((a, b) => aside(a) - aside(b))
      for (const point of rest.length ? [corners[0], corners[3]] : corners) {
        const [, end] = runOn(from, point, reach, page)
        line(from, end)
        cross(point, 9 + 2 * weight, Math.atan2(point[1] - from[1], point[0] - from[0]))
        const degrees = Math.round((Math.atan2(from[1] - point[1], point[0] - from[0]) * 180) / Math.PI + 360) % 360
        const text = String(degrees)
        say(text, point[0] > box.x ? point[0] + 14 : point[0] - 14 - widthOf(text, size), point[1] > box.y ? point[1] + 12 : point[1] - 12 - size)
      }
    }
    for (const r of [0.16, 0.5]) circle(from, r * Math.min(first.w, first.h))
    cross(from, 20 + 3 * weight)
  }
  return `<g fill="none" stroke="${color}" stroke-width="${fmt(weight)}">${out.join('')}</g>`
}
