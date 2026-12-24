import type { FaceGlyph } from '../face'

/**
 * Symbols set in a line of type are drawn, not taken from a font, and only the approved set is drawn
 * (circles, squares, triangles, stars and crosses, line arrows, numbers, brackets,
 * separators, ♥ ☺ ✓; no solid arrow heads, no long arrows). Any other symbol stays the face's own glyph:
 * faces carry few of them, and never at the weight and size of the text beside them. A symbol is made to
 * the text it stands in: between that text's two lines (the top and bottom of a square Han character, or
 * the cap height and the baseline), with the text's stem as its stroke and the text's side bearing.
 *
 * A symbol is fitted to its text by its optical shape, not by its box, in three ways:
 *
 * - Size. Shapes of one height do not read as one size: a circle touches the lines at one point and reads
 *   small, a square fills its corners and reads large, a star is mostly air. `OPTICAL` is each shape's
 *   height as a share of the text's.
 * - Centre. A shape stands on the text's centre line by its optical centre, halfway between its box's
 *   centre and its centre of mass (the rule the page uses for a lockup), so a star or an arrow whose mass
 *   lies off its box's centre does not look dropped or raised. A triangle stands on the bottom line.
 * - Edges. A round or pointed side carries less ink at its extreme than a flat one, so set flush by its
 *   box it reads as set in. Each side's optical edge lies inside the box by half the ink a flat side would
 *   have in a thin strip there and this one lacks (`inset`). Layout, spacing and every alignment count the
 *   optical edges (`lines`): a ring that starts a line hangs past the line's edge by 3% of its size, an
 *   arrow's point by 6%, a square by nothing, and the gaps on a symbol's two sides read equal.
 */
/** Each shape's height (an arrow's length) as a share of the height between the text's lines. */
export const OPTICAL = {
  ring: 1.04, disc: 0.9, bullseye: 1.04, half: 1.04, thin: 1.04, bullet: 0.4,
  square: 0.8, box: 0.9, diamond: 1.06, lozenge: 1.1, dot: 0.36,
  triangle: 0.98, triangleOpen: 1, play: 0.9, playOpen: 0.94, triangleDown: 0.98,
  star: 1.1, starOpen: 1.12, spark: 1.12, asterisk: 1, asterisk8: 1.02, cross: 0.82, plus: 0.86, reference: 0.92,
  diagonal: 0.94, arrow: 1.15, chevron: 0.86, turn: 0.9, both: 1,
  number: 1.1, numberDisc: 1.1,
  corner: 1.08, cornerDouble: 1.08, lenticular: 1.12, angle: 1.12, bracket: 1.14, paren: 1.14,
  middot: 0.24, slash: 1.1, bar: 1.14, wave: 1,
  heart: 0.94, smile: 1.06, check: 0.92,
}
export type SymbolShape = keyof typeof OPTICAL
/** The first nine shapes exactly as tall as the text: the geometric control of the optical sizes. */
export const GEOMETRIC: Record<SymbolShape, number> = { ...OPTICAL, ring: 1, disc: 1, square: 1, box: 1, triangle: 1, star: 1, diagonal: 1, arrow: 1, number: 1 }

let optics: Record<SymbolShape, number> = OPTICAL
let shaped = true
let hang = 1
let version = 0
const cache = new Map<string, FaceGlyph>()

/**
 * Review and tests only: sets the size table, and whether a symbol is centred and aligned by its optical
 * shape (false: by its box, the control), and the share of the optical edge's inset in force. Callers clear the setter's caches (`resetInk`).
 */
export function setOptics(table: Record<SymbolShape, number>, byShape = true, edge = 1) {
  optics = table
  shaped = byShape
  hang = edge
  version += 1
  cache.clear()
}

/** The height share in force for a shape. */
export function optical(shape: SymbolShape) {
  return optics[shape]
}

/** Degrees clockwise from ↘ (y runs down). */
const ARROWS: Record<string, number> = { '↘': 0, '↓': 45, '↙': 90, '←': 135, '↖': 180, '↑': 225, '↗': 270, '→': 315 }
const NUMBERS = '①②③④⑤⑥⑦⑧⑨'
const NUMBERS_DISC = '❶❷❸❹❺❻❼❽❾'
const SHAPES: Record<string, SymbolShape> = {
  '○': 'ring', '●': 'disc', '◎': 'bullseye', '◐': 'half', '◯': 'thin', '•': 'bullet',
  '■': 'square', '□': 'box', '◆': 'diamond', '◇': 'lozenge', '▪': 'dot',
  '▲': 'triangle', '△': 'triangleOpen', '▶': 'play', '▷': 'playOpen', '▼': 'triangleDown',
  '★': 'star', '☆': 'starOpen', '✦': 'spark', '✳': 'asterisk', '✺': 'asterisk8', '✕': 'cross', '+': 'plus', '＋': 'plus', '※': 'reference',
  '›': 'chevron', '↳': 'turn', '↔': 'both',
  '「': 'corner', '」': 'corner', '『': 'cornerDouble', '』': 'cornerDouble', '【': 'lenticular', '】': 'lenticular',
  '〈': 'angle', '〉': 'angle', '［': 'bracket', '］': 'bracket', '（': 'paren', '）': 'paren',
  '·': 'middot', '／': 'slash', '｜': 'bar', '～': 'wave',
  '♥': 'heart', '☺': 'smile', '✓': 'check',
}
for (const char of Object.keys(ARROWS)) SHAPES[char] = ARROWS[char] % 90 === 0 ? 'diagonal' : 'arrow'
for (const char of NUMBERS) SHAPES[char] = 'number'
for (const char of NUMBERS_DISC) SHAPES[char] = 'numberDisc'

/** Closing brackets: the opening one turned half round (corners) or mirrored. */
const CLOSING: Record<string, 'turn' | 'mirror'> = { '」': 'turn', '』': 'turn', '】': 'mirror', '〉': 'mirror', '］': 'mirror', '）': 'mirror' }
/** Set by their box: brackets, separators and arrows of several strokes have no one silhouette to weigh. */
const BOXED = new Set<SymbolShape>(['corner', 'cornerDouble', 'lenticular', 'angle', 'bracket', 'paren', 'slash', 'bar', 'wave', 'turn', 'both'])
/** Turn a quarter with a vertical line, as vertical setting turns them. */
const TURNING = new Set<SymbolShape>(['corner', 'cornerDouble', 'lenticular', 'angle', 'bracket', 'paren', 'slash', 'bar', 'wave', 'chevron', 'both'])
/** A plus sign does not stand with Chinese. It is drawn in Latin and figures only. */
const LATIN_ONLY = new Set<SymbolShape>(['plus'])
/** Room on each side, as a share of the text's height (a bar needs padding left and right). */
const PADDING: Partial<Record<SymbolShape, number>> = { bar: 0.16 }

const escaped = (chars: string[]) => chars.map((char) => (/[\]\\^-]/.test(char) ? `\\${char}` : char)).join('')
/** The symbols outside ASCII, as the inside of a character class: each stands upright in a vertical line. */
export const SYMBOL_CLASS = escaped(Object.keys(SHAPES).filter((char) => char.codePointAt(0)! > 0x7f))
export const SYMBOLS = new RegExp(`[${escaped(Object.keys(SHAPES))}]`, 'u')

export function isSymbol(char: string) {
  return SYMBOLS.test(char)
}

export function shapeOf(char: string): SymbolShape | undefined {
  return SHAPES[char]
}

/** In a vertical line an arrow turns a quarter clockwise with the line, as vertical setting turns it. */
function turned(char: string) {
  if (!(char in ARROWS)) return char
  const angle = (ARROWS[char] + 90) % 360
  return Object.keys(ARROWS).find((key) => ARROWS[key] === angle) ?? char
}

/** The text a symbol is made to, in font units (y down, baseline at 0). */
export interface SymbolLines {
  top: number
  bottom: number
  stem: number
  bearing: number
  /** The face's own digit, for ① to ⑨. */
  digit?: (char: string) => FaceGlyph | undefined
}

type Point = [number, number]
const f = (v: number) => (Math.round(v * 100) / 100).toString()
const polygon = (points: Point[]) => `M${points.map((q) => q.map(f).join(' ')).join('L')}Z`

function circlePath(cx: number, cy: number, r: number, clockwise: boolean) {
  const k = 0.5522847 * r
  const pts = clockwise
    ? [[cx, cy - r], [cx + k, cy - r, cx + r, cy - k, cx + r, cy], [cx + r, cy + k, cx + k, cy + r, cx, cy + r], [cx - k, cy + r, cx - r, cy + k, cx - r, cy], [cx - r, cy - k, cx - k, cy - r, cx, cy - r]]
    : [[cx, cy - r], [cx - k, cy - r, cx - r, cy - k, cx - r, cy], [cx - r, cy + k, cx - k, cy + r, cx, cy + r], [cx + k, cy + r, cx + r, cy + k, cx + r, cy], [cx + r, cy - k, cx + k, cy - r, cx, cy - r]]
  return `M${pts[0].map(f).join(' ')}${pts.slice(1).map((q) => `C${q.map(f).join(' ')}`).join('')}Z`
}

/** A circle as a polygon, for its silhouette. */
function circlePoints(cx: number, cy: number, r: number): Point[] {
  return Array.from({ length: 72 }, (_, i): Point => [cx + r * Math.cos((i * Math.PI) / 36), cy + r * Math.sin((i * Math.PI) / 36)])
}

/** ↘ in a square of side H at the origin: a diagonal shaft into the inner corner of a head with legs of length a. One outline. */
function diagonal(H: number, s: number, a: number): Point[] {
  const e = s / Math.SQRT2
  return [[0, e], [0, 0], [e, 0], [H - s, H - s - e], [H - s, H - a], [H, H - a], [H, H], [H - a, H], [H - a, H - s], [H - s - e, H - s]]
}

function boundsOf(points: Point[]) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y] of points) {
    x0 = Math.min(x0, x)
    y0 = Math.min(y0, y)
    x1 = Math.max(x1, x)
    y1 = Math.max(y1, y)
  }
  return { x0, y0, x1, y1 }
}

/** A polygon's area (absolute) and centroid. */
function massOf(points: Point[]) {
  let [a, cx, cy] = [0, 0, 0]
  for (let i = 0; i < points.length; i += 1) {
    const [p, q] = [points[i], points[(i + 1) % points.length]]
    const cross = p[0] * q[1] - q[0] * p[1]
    a += cross
    cx += (p[0] + q[0]) * cross
    cy += (p[1] + q[1]) * cross
  }
  return a ? { area: Math.abs(a / 2), cx: cx / (3 * a), cy: cy / (3 * a) } : { area: 0, cx: 0, cy: 0 }
}

/** The part of a polygon with x <= limit (keep 'below') or x >= limit. */
function clipX(points: Point[], limit: number, below: boolean): Point[] {
  const inside = (p: Point) => (below ? p[0] <= limit : p[0] >= limit)
  const out: Point[] = []
  for (let i = 0; i < points.length; i += 1) {
    const [p, q] = [points[i], points[(i + 1) % points.length]]
    if (inside(p)) out.push(p)
    if (inside(p) !== inside(q)) out.push([limit, p[1] + ((q[1] - p[1]) * (limit - p[0])) / (q[0] - p[0])])
  }
  return out
}

/** The strip at a side where the eye weighs the edge, and the most an edge may stand in, as shares of the shape's height. */
export const EDGE_STRIP = 0.12
export const EDGE_MAX = 0.06

/**
 * How far a silhouette's optical edge lies inside its box on one side: half the ink a flat side would have
 * in the strip and this one lacks. A flat side gives 0, a circle 3% of its height, a point up to 6%.
 */
export function inset(outer: Point[], side: 'left' | 'right') {
  const b = boundsOf(outer)
  const h = b.y1 - b.y0
  const depth = EDGE_STRIP * h
  const strip = side === 'left' ? clipX(outer, b.x0 + depth, true) : clipX(outer, b.x1 - depth, false)
  return Math.max(0, Math.min(EDGE_MAX * h, 0.5 * (depth - massOf(strip).area / h)))
}

/** A path (M L Q C Z, absolute) scaled by k, then moved by (dx, dy). */
function moved(d: string, k: number, dx: number, dy: number) {
  let i = 0
  // A space before every number: a font path leans on minus signs to part its numbers, and a moved one may lose them.
  return d.replace(/-?[\d.]+(?:e-?\d+)?/gi, (n) => ` ${f(Number(n) * k + (i++ % 2 === 0 ? dx : dy))}`)
}

/** Twice the signed area of a path's control polygon: its sign is the winding of the outer contours. */
function winding(d: string) {
  const nums = (d.match(/-?[\d.]+(?:e-?\d+)?/gi) ?? []).map(Number)
  let a = 0
  for (let i = 0; i + 3 < nums.length; i += 2) a += nums[i] * nums[i + 3] - nums[i + 2] * nums[i + 1]
  return a
}

/** A stroke of width s along a line of points, with mitred corners and butt ends: one outline. */
function band(points: Point[], s: number): Point[] {
  const [left, right]: [Point[], Point[]] = [[], []]
  const normal = (p: Point, q: Point): Point => {
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1
    return [-(q[1] - p[1]) / l, (q[0] - p[0]) / l]
  }
  for (let i = 0; i < points.length; i += 1) {
    const a = i > 0 ? normal(points[i - 1], points[i]) : normal(points[i], points[i + 1])
    const b = i < points.length - 1 ? normal(points[i], points[i + 1]) : a
    const m: Point = [a[0] + b[0], a[1] + b[1]]
    const l = Math.hypot(m[0], m[1]) || 1
    const k = s / 2 / Math.max(0.3, (m[0] * a[0] + m[1] * a[1]) / l) / l
    left.push([points[i][0] + m[0] * k, points[i][1] + m[1] * k])
    right.push([points[i][0] - m[0] * k, points[i][1] - m[1] * k])
  }
  return [...left, ...right.reverse()]
}

/** Spokes of half width w and length r about the origin, the first at `turn` degrees: one outline (＋ ✕ ✳). */
function spokes(count: number, r: number, w: number, turn: number): Point[] {
  const out: Point[] = []
  const notch = w / Math.sin(Math.PI / count)
  for (let i = 0; i < count; i += 1) {
    const a = (turn * Math.PI) / 180 + (i * 2 * Math.PI) / count
    const [u, v]: [Point, Point] = [[Math.cos(a), Math.sin(a)], [-Math.sin(a), Math.cos(a)]]
    const mid = a + Math.PI / count
    out.push([u[0] * r - v[0] * w, u[1] * r - v[1] * w], [u[0] * r + v[0] * w, u[1] * r + v[1] * w], [Math.cos(mid) * notch, Math.sin(mid) * notch])
  }
  return out
}

/** The hole that leaves a rim of width t in a shape whose sides are all as far from `centre`. */
function hollow(outer: Point[], centre: Point, t: number): Point[] {
  let d = Infinity
  for (let i = 0; i < outer.length; i += 1) {
    const [p, q] = [outer[i], outer[(i + 1) % outer.length]]
    d = Math.min(d, Math.abs((q[0] - p[0]) * (p[1] - centre[1]) - (p[0] - centre[0]) * (q[1] - p[1])) / (Math.hypot(q[0] - p[0], q[1] - p[1]) || 1))
  }
  const k = Math.max(0.12, 1 - t / d)
  return outer.map(([x, y]): Point => [centre[0] + (x - centre[0]) * k, centre[1] + (y - centre[1]) * k])
}

function incentre([a, b, c]: Point[]): Point {
  const [la, lb, lc] = [Math.hypot(b[0] - c[0], b[1] - c[1]), Math.hypot(a[0] - c[0], a[1] - c[1]), Math.hypot(a[0] - b[0], a[1] - b[1])]
  return [(la * a[0] + lb * b[0] + lc * c[0]) / (la + lb + lc), (la * a[1] + lb * b[1] + lc * c[1]) / (la + lb + lc)]
}

function quad(p: Point, c: Point, q: Point, n = 12): Point[] {
  return Array.from({ length: n + 1 }, (_, i): Point => {
    const t = i / n
    return [(1 - t) ** 2 * p[0] + 2 * t * (1 - t) * c[0] + t * t * q[0], (1 - t) ** 2 * p[1] + 2 * t * (1 - t) * c[1] + t * t * q[1]]
  })
}

function cubic(p: Point, c: Point, e: Point, q: Point, n = 12): Point[] {
  return Array.from({ length: n + 1 }, (_, i): Point => {
    const t = i / n
    const [a, b, g, h] = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3]
    return [a * p[0] + b * c[0] + g * e[0] + h * q[0], a * p[1] + b * c[1] + g * e[1] + h * q[1]]
  })
}

/** One contour of a symbol: a polygon, a circle, or a face's own path. A hole winds against the solids. */
type Part = { pts: Point[]; hole?: boolean } | { c: [number, number, number]; hole?: boolean } | { d: string }
interface Made {
  parts: Part[]
  /** The silhouette the eye weighs; the first part when left out. */
  outer?: Point[]
  /** The span, up and down, a bracket is centred by. */
  frame?: [number, number]
  /** -1: the solids wind against the face's path (it cuts a hole in them). */
  sign?: 1 | -1
}

function partBounds(parts: Part[]) {
  const points: Point[] = []
  for (const part of parts) {
    if ('pts' in part) points.push(...part.pts)
    else if ('c' in part) points.push([part.c[0] - part.c[2], part.c[1] - part.c[2]], [part.c[0] + part.c[2], part.c[1] + part.c[2]])
  }
  return boundsOf(points)
}

function mapped(parts: Part[], to: (p: Point) => Point): Part[] {
  return parts.map((part) => ('pts' in part ? { ...part, pts: part.pts.map(to) } : 'c' in part ? { ...part, c: [...to([part.c[0], part.c[1]]), part.c[2]] as [number, number, number] } : part))
}

function pathOf(parts: Part[], sign: number) {
  return parts
    .map((part) => {
      if ('d' in part) return part.d
      const positive = sign > 0 !== Boolean(part.hole)
      if ('c' in part) return circlePath(part.c[0], part.c[1], part.c[2], positive)
      let a = 0
      for (let i = 0; i < part.pts.length; i += 1) a += part.pts[i][0] * part.pts[(i + 1) % part.pts.length][1] - part.pts[(i + 1) % part.pts.length][0] * part.pts[i][1]
      return polygon(a > 0 === positive ? part.pts : [...part.pts].reverse())
    })
    .join('')
}

/** A shape of size S and stroke s at the origin. */
function make(shape: SymbolShape, char: string, S: number, s: number, lines: SymbolLines): Made | undefined {
  const r = S / 2
  const thin = Math.max(1, s * 0.8)
  switch (shape) {
    case 'ring':
      return { parts: [{ c: [r, r, r] }, { c: [r, r, r - s], hole: true }] }
    case 'thin':
      return { parts: [{ c: [r, r, r] }, { c: [r, r, r - Math.max(1, s / 2)], hole: true }] }
    case 'disc':
    case 'bullet':
    case 'middot':
      return { parts: [{ c: [r, r, r] }] }
    case 'bullseye':
      return { parts: [{ c: [r, r, r] }, { c: [r, r, r - s], hole: true }, { c: [r, r, Math.max(S * 0.12, Math.min(S * 0.2, r - s * 2.2))] }] }
    case 'half':
      return { parts: [{ c: [r, r, r] }, { pts: Array.from({ length: 37 }, (_, i): Point => [r + (r - s) * Math.cos(-Math.PI / 2 + (i * Math.PI) / 36), r + (r - s) * Math.sin(-Math.PI / 2 + (i * Math.PI) / 36)]), hole: true }] }
    case 'square':
    case 'dot':
    case 'box': {
      const outer: Point[] = [[0, 0], [S, 0], [S, S], [0, S]]
      return { parts: shape === 'box' ? [{ pts: outer }, { pts: hollow(outer, [r, r], s), hole: true }] : [{ pts: outer }] }
    }
    case 'diamond':
    case 'lozenge': {
      const outer: Point[] = [[r, 0], [S, r], [r, S], [0, r]]
      return { parts: shape === 'lozenge' ? [{ pts: outer }, { pts: hollow(outer, [r, r], s), hole: true }] : [{ pts: outer }] }
    }
    case 'triangle':
    case 'triangleOpen':
    case 'triangleDown': {
      const w = (S * 2) / Math.sqrt(3)
      const outer: Point[] = shape === 'triangleDown' ? [[0, 0], [w, 0], [w / 2, S]] : [[w / 2, 0], [w, S], [0, S]]
      return { parts: shape === 'triangleOpen' ? [{ pts: outer }, { pts: hollow(outer, incentre(outer), Math.min(s, S * 0.15)), hole: true }] : [{ pts: outer }] }
    }
    case 'play':
    case 'playOpen': {
      const outer: Point[] = [[0, 0], [S * 0.88, r], [0, S]]
      return { parts: shape === 'playOpen' ? [{ pts: outer }, { pts: hollow(outer, incentre(outer), Math.min(s, S * 0.15)), hole: true }] : [{ pts: outer }] }
    }
    case 'star':
    case 'starOpen': {
      const ro = S / (1 + Math.cos(Math.PI / 5))
      const outer = Array.from({ length: 10 }, (_, i): Point => {
        const [q, t] = [i % 2 ? ro * 0.382 : ro, -Math.PI / 2 + (i * Math.PI) / 5]
        return [q * Math.cos(t), q * Math.sin(t)]
      })
      return { parts: shape === 'starOpen' ? [{ pts: outer }, { pts: hollow(outer, [0, 0], Math.min(thin, S * 0.09)), hole: true }] : [{ pts: outer }] }
    }
    case 'spark': {
      const k = S * 0.065
      const tips: Point[] = [[r, 0], [S, r], [r, S], [0, r]]
      const inner: Point[] = [[r + k, r - k], [r + k, r + k], [r - k, r + k], [r - k, r - k]]
      return { parts: [{ pts: tips.flatMap((tip, i) => quad(tip, inner[i], tips[(i + 1) % 4]).slice(0, -1)) }] }
    }
    case 'asterisk':
      return { parts: [{ pts: spokes(6, r, s / 2, -90) }] }
    case 'asterisk8':
      return { parts: [{ pts: spokes(8, r, thin / 2, -90) }] }
    case 'plus':
      return { parts: [{ pts: spokes(4, r, s / 2, 0) }] }
    case 'cross':
      return { parts: [{ pts: spokes(4, S / Math.SQRT2 - s / 2, s / 2, 45) }] }
    case 'reference': {
      const dot = Math.max(thin * 0.6, S * 0.07)
      return {
        parts: [{ pts: spokes(4, S / Math.SQRT2 - thin / 2, thin / 2, 45) }, { c: [0, dot - r, dot] }, { c: [0, r - dot, dot] }, { c: [dot - r, 0, dot] }, { c: [r - dot, 0, dot] }],
        outer: circlePoints(0, 0, r),
      }
    }
    case 'diagonal':
    case 'arrow': {
      // A straight arrow is the diagonal one turned an eighth: its length is the square's diagonal.
      const H = shape === 'arrow' ? S / Math.SQRT2 : S
      const angle = (ARROWS[char] * Math.PI) / 180
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
      return { parts: [{ pts: diagonal(H, Math.min(s, H * 0.3), Math.max((shape === 'arrow' ? 0.76 : 0.62) * H, s * 2 + 1)).map(([x, y]): Point => [(x - H / 2) * cos - (y - H / 2) * sin, (x - H / 2) * sin + (y - H / 2) * cos]) }] }
    }
    case 'chevron':
      return { parts: [{ pts: band([[0, 0], [S * 0.46, r], [0, S]], s) }] }
    case 'turn': {
      const [y, x, a] = [S * 0.68, S * 1.05, S * 0.3]
      return { parts: [{ pts: band([[s / 2, 0], [s / 2, y], [x - s * 0.7, y]], s) }, { pts: band([[x - a, y - a], [x, y], [x - a, y + a]], s) }] }
    }
    case 'both': {
      const [L, a] = [S * 1.5, S * 0.33]
      return { parts: [{ pts: band([[s * 0.7, r], [L - s * 0.7, r]], s) }, { pts: band([[L - a, r - a], [L, r], [L - a, r + a]], s) }, { pts: band([[a, r - a], [0, r], [a, r + a]], s) }] }
    }
    case 'number':
    case 'numberDisc': {
      const digit = lines.digit?.(String((shape === 'number' ? NUMBERS : NUMBERS_DISC).indexOf(char) + 1))
      if (!digit?.bounds) return undefined
      const k = (S * 0.54) / (digit.bounds.y1 - digit.bounds.y0)
      const inner = moved(digit.d, k, r - ((digit.bounds.x0 + digit.bounds.x1) / 2) * k, r - ((digit.bounds.y0 + digit.bounds.y1) / 2) * k)
      // A ring winds with the digit, so their areas add; a disc winds against it, so the digit is cut out.
      const sign = winding(inner) >= 0 === (shape === 'number') ? 1 : -1
      return { parts: shape === 'number' ? [{ c: [r, r, r] }, { c: [r, r, r - Math.max(1, s * 0.6)], hole: true }, { d: inner }] : [{ c: [r, r, r] }, { d: inner }], sign }
    }
    case 'corner':
      return { parts: [{ pts: band([[s / 2, S * 0.6], [s / 2, s / 2], [S * 0.36, s / 2]], s) }], frame: [0, S] }
    case 'cornerDouble': {
      const t = Math.max(1, s * 0.38)
      const [T, w, h] = [Math.max(s * 1.35, t * 3), S * 0.4, S * 0.62]
      return {
        parts: [
          { pts: [[0, 0], [w, 0], [w, T], [T, T], [T, h], [0, h]] },
          { pts: [[t, t], [w - t, t], [w - t, T - t], [T - t, T - t], [T - t, h - t], [t, h - t]], hole: true },
        ],
        frame: [0, S],
      }
    }
    case 'lenticular': {
      const w = S * 0.34
      return { parts: [{ pts: [[w, 0], [0, 0], [0, S], ...quad([w, S], [w * 0.35, r], [w, 0]).slice(0, -1)] }] }
    }
    case 'angle':
      return { parts: [{ pts: band([[S * 0.3, 0], [0, r], [S * 0.3, S]], thin) }] }
    case 'bracket':
      return { parts: [{ pts: band([[S * 0.28, s / 2], [s / 2, s / 2], [s / 2, S - s / 2], [S * 0.28, S - s / 2]], s) }] }
    case 'paren':
      return { parts: [{ pts: band(quad([S * 0.26, 0], [-S * 0.1, r], [S * 0.26, S], 16), Math.max(1, s * 0.85)) }] }
    case 'slash':
      return { parts: [{ pts: band([[0, S], [S * 0.5, 0]], thin) }] }
    case 'bar':
      return { parts: [{ pts: [[0, 0], [s, 0], [s, S], [0, S]] }] }
    case 'wave':
      return { parts: [{ pts: band([...cubic([0, S * 0.56], [S * 0.28, S * 0.2], [S * 0.4, S * 0.36], [S * 0.55, S * 0.5]).slice(0, -1), ...cubic([S * 0.55, S * 0.5], [S * 0.7, S * 0.64], [S * 0.86, S * 0.78], [S * 1.1, S * 0.44])], s) }] }
    case 'heart': {
      const k = S / 100
      const at = (x: number, y: number): Point => [x * k, y * k]
      return {
        parts: [{
          pts: [
            ...cubic(at(54, 100), at(20, 72), at(0, 54), at(0, 30)).slice(0, -1),
            ...cubic(at(0, 30), at(0, 12), at(13, 0), at(29, 0)).slice(0, -1),
            ...cubic(at(29, 0), at(40, 0), at(49, 6), at(54, 15)).slice(0, -1),
            ...cubic(at(54, 15), at(59, 6), at(68, 0), at(79, 0)).slice(0, -1),
            ...cubic(at(79, 0), at(95, 0), at(108, 12), at(108, 30)).slice(0, -1),
            ...cubic(at(108, 30), at(108, 54), at(88, 72), at(54, 100)).slice(0, -1),
          ],
        }],
      }
    }
    case 'smile': {
      const eye = Math.max(thin * 0.6, S * 0.06)
      return { parts: [{ c: [r, r, r] }, { c: [r, r, r - thin], hole: true }, { c: [S * 0.35, S * 0.4, eye] }, { c: [S * 0.65, S * 0.4, eye] }, { pts: band(quad([S * 0.3, S * 0.6], [r, S * 0.82], [S * 0.7, S * 0.6]), thin) }] }
    }
    case 'check':
      return { parts: [{ pts: band([[0, S * 0.55], [S * 0.4, S], [S * 1.1, 0]], s) }] }
  }
}

/**
 * The glyph of `char` made to `lines`: its path, its real bounds, and `lines`, the optical box layout
 * counts: the text's own lines above and below (whatever the shape's overshoot) and the shape's optical
 * edges left and right. `han`: the text it stands in is Chinese.
 */
export function symbolGlyph(char: string, lines: SymbolLines, id: string, vertical = false, han = false): FaceGlyph | undefined {
  const key = `${id}|${char}|${vertical ? 1 : 0}|${han ? 1 : 0}|${version}`
  const hit = cache.get(key)
  if (hit) return hit
  const drawn = vertical ? turned(char) : char
  const shape = shapeOf(drawn)
  if (!shape || (han && LATIN_ONLY.has(shape))) return undefined
  const R = lines.bottom - lines.top
  const C = (lines.top + lines.bottom) / 2
  const size = R * optics[shape]
  const s = Math.max(1, Math.min(lines.stem, Math.max(size, R * 0.5) * 0.22))
  const made = make(shape, drawn, size, s, lines)
  if (!made) return undefined
  let parts = made.parts
  let frame = made.frame
  if (CLOSING[char]) {
    const b = partBounds(parts)
    const span = frame ?? [b.y0, b.y1]
    parts = mapped(parts, CLOSING[char] === 'turn' ? ([x, y]) => [b.x0 + b.x1 - x, span[0] + span[1] - y] : ([x, y]) => [b.x0 + b.x1 - x, y])
  }
  if (vertical && TURNING.has(shape)) {
    parts = mapped(parts, ([x, y]) => [-y, x])
    frame = undefined
  }
  const boxed = BOXED.has(shape) || !shaped
  const first = parts[0]
  const outer = made.outer ?? ('pts' in first ? first.pts : 'c' in first ? circlePoints(first.c[0], first.c[1], first.c[2]) : [])
  const b = partBounds(parts)
  const [left, right] = boxed ? [0, 0] : [inset(outer, 'left') * hang, inset(outer, 'right') * hang]
  // Up and down: the optical centre on the text's centre line; a triangle on the bottom line.
  const centre = frame ? (frame[0] + frame[1]) / 2 : (b.y0 + b.y1) / 2
  const middle = boxed ? centre : (centre + massOf(outer).cy) / 2
  const dy = shape === 'triangle' || shape === 'triangleOpen' ? lines.bottom - b.y1 : C - middle
  // Left and right: the optical edge a bearing from the origin; the advance ends a bearing past the other one.
  const pad = (PADDING[shape] ?? 0) * R
  const dx = lines.bearing + pad - (b.x0 + left)
  const box = { x0: b.x0 + dx, y0: b.y0 + dy, x1: b.x1 + dx, y1: b.y1 + dy }
  const optical = { x0: box.x0 + left - pad, x1: box.x1 - right + pad, y0: Math.max(box.y0, lines.top), y1: Math.min(box.y1, lines.bottom) }
  const d = pathOf(mapped(parts, ([x, y]) => [x + dx, y + dy]).map((part) => ('d' in part ? { d: moved(part.d, 1, dx, dy) } : part)), made.sign ?? 1)
  const glyph: FaceGlyph = { d, advance: optical.x1 + lines.bearing, bounds: box, lines: optical, key: `sym-${key.replace(/[^\w-]/g, (c) => c.codePointAt(0)!.toString(16))}` }
  if (cache.size > 2000) cache.clear()
  cache.set(key, glyph)
  return glyph
}
