import { facing, from as startingAt, line, long, meet, minus, plus, polygon, quarter, ring, rounded, unit, type Outline, type Point } from './pen'

/*
 * The hands: how a level stroke, an upright, a corner, a leg and a dot look. A hand never moves a stroke; the axes have
 * said where every edge goes. Lengths are in units of a square 20 high.
 */

export interface Hand {
  /** The most an upright and a level stroke weigh. */
  upright: number
  level: number
  /** How much heavier than the level strokes the uprights may be. */
  contrast: number
  /** The rounding of a corner, or how much is cut off it. */
  corner: number
  cut?: true
  /** Legs run straight, and are cut level at the foot. */
  straight?: true
  /** An upright begins with a blade. */
  blade?: true
  dot: 'block' | 'disc' | 'slant' | 'leaf'
  /** How deep the end of a curved leg is. */
  foot: number
  /** How far a crossbar shows past its stem, against the half weights of both. */
  arm: number
  /** How wide a face is at the least, against its height. */
  wide: number
  /** The strokes fill the character until one slit is left between them, up to this many times the hand's own weight. */
  full?: number
  /** The gap between two characters by the numbers, in slits. */
  gap: number
  /** Legs step out: down, over and level at the foot. */
  boot?: true
  /** Degrees. */
  lean: number
}

const hand: Hand = { upright: 4.4, level: 4, contrast: 1.35, corner: 0, dot: 'block', foot: 4, arm: 0.4, wide: 1, gap: 2, lean: 0 }

export const HANDS = {
  full: { ...hand, upright: 4.2, level: 3.8, corner: 5, dot: 'disc', full: 1.6, gap: 1 },
  rake: { ...hand, upright: 4, level: 3.8, contrast: 1.1, straight: true, full: 1.3, wide: 1.25, gap: 1, lean: 32 },
  boot: { ...hand, upright: 3.8, level: 3.8, contrast: 1.05, boot: true, full: 1.2, wide: 1.4, gap: 1 },
  octa: { ...hand, upright: 4.8, level: 4.2, corner: 3.2, cut: true, straight: true, dot: 'slant', full: 1.45, gap: 1 },
  dash: { ...hand, upright: 4.6, level: 4, corner: 3, full: 1.4, blade: true, dot: 'leaf', gap: 1, lean: 9 },
  block: { ...hand, arm: 0.95 },
  soft: { ...hand, upright: 4.6, level: 4.2, corner: 3.8, dot: 'disc' },
} satisfies Record<string, Hand>
export type HandName = keyof typeof HANDS

/**
 * A stroke's outlines and where they lie. The strokes of a character are painted from the lowest layer up; one that
 * keeps `clear` first takes away a slit's width round it, times this, from what lies below.
 */
export interface Shape {
  outlines: Outline[]
  layer: number
  clear: number
}

export const shape = (outlines: Outline[], layer = 3, clear = 0): Shape => ({ outlines, layer, clear })

/** A bent stroke, one weight a run. `corner` is the rounding of its outer corners. */
export function ribbon(points: Point[], weights: number[], { cut, blade }: Hand, corner: number, closed: boolean): Outline[] {
  const count = points.length
  const runs = Array.from({ length: closed ? count : count - 1 }, (_, i) => unit(minus(points[(i + 1) % count], points[i])))
  const before = (i: number) => (closed ? (i + runs.length - 1) % runs.length : i - 1)
  const isEnd = (i: number) => !closed && (i === 0 || i === count - 1)
  const edge = (side: 1 | -1) => points.flatMap((point, i) => {
    const off = (run: number) => plus(point, [-runs[run][1], runs[run][0]], (side * weights[run]) / 2)
    if (isEnd(i)) {
      const run = i ? runs.length - 1 : 0
      const way = runs[run]
      const [dx, dy] = way.map(Math.abs)
      // A slanting end is cut level, or upright where the stroke is flat.
      const at = Math.min(dx, dy) > 0.12 ? meet(off(run), way, point, dy > dx * 0.75 ? [1, 0] : [0, 1]) : undefined
      return [{ at: at ?? off(run), radius: 0 }]
    }
    const [from, to] = [runs[before(i)], runs[i]]
    const crossing = meet(off(before(i)), from, off(i), to)
    if (!crossing) return [{ at: off(i), radius: 0 }]
    const weight = Math.max(weights[before(i)], weights[i])
    if (long(minus(crossing, point)) > 1.15 * weight) return [{ at: off(before(i)), radius: 0 }, { at: off(i), radius: 0 }]
    const turn = from[0] * to[1] - from[1] * to[0]
    const outside = turn > 0 === side < 0
    return [{ at: crossing, radius: Math.abs(turn) < 0.5 ? 0 : Math.max(0, outside ? corner : corner - weight) }]
  })
  const [one, two] = [edge(1), edge(-1)]
  if (closed) return ring(rounded(one, !!cut), rounded(two, !!cut))
  const corners = [...one, ...two.reverse()]
  if (blade && runs[0][1] > 0.95) {
    // The top of an upright falls from its left edge to its right one.
    const [left, right] = one[0].at[0] < corners[corners.length - 1].at[0] ? [0, corners.length - 1] : [corners.length - 1, 0]
    corners[left] = { at: [corners[left].at[0], points[0][1] - 0.55], radius: 0 }
    corners[right] = { at: [corners[right].at[0], points[0][1] + 0.3], radius: 0 }
  }
  return [facing(rounded(corners, !!cut))]
}

/**
 * A leg: down its trunk to where it bends, then out to a foot cut level. One that is `stemmed` starts from a stem that
 * goes on to `stem`: nothing of it may show on the far side of that stem.
 */
export function leg({ straight, boot }: Hand, [x, top]: Point, bend: number, [end, foot]: Point, weight: number, level: number, deep: number, stemmed = false, stem = -Infinity): Outline {
  const half = weight / 2
  const way = end < x ? -1 : 1
  const low = foot + level / 2
  const across = Math.abs(end - x)
  if (boot) {
    const thick = Math.min(weight * 0.92, (low - bend) * 0.62)
    const rise = Math.min(thick * 0.95, low - thick - bend)
    // Flat, down a slope, and flat again, as thick all along.
    const [near, far] = [x + way * across * 0.32, x + way * across * 0.62]
    const out = end + way * half
    if (stemmed && across > weight) return facing(polygon([[x, low - thick - rise], [near, low - thick - rise], [far, low - thick], [out, low - thick], [out, low], [far, low], [near, low - rise], [x, low - rise]]))
    if (across > weight) return facing(polygon([[x - way * half, top], [x + way * half, top], [x + way * half, low - thick - rise * 0.5], [x + way * (half + rise * 0.8), low - thick], [out, low - thick], [out, low], [x + way * (half + rise * 0.8 - thick * 0.45), low], [x - way * half, low - thick * 0.45 - rise * 0.5]]))
  }
  if (straight) {
    const down = foot - bend
    const flat = across >= down
    // A flat leg is measured across itself, not along its foot.
    const wide = Math.max(1, Math.min(weight * 1.08 * (flat ? Math.min(2, Math.hypot(1, across / Math.max(0.1, down))) : 1), across - half * 0.4 - (flat ? 0.4 : 1)))
    const [inner, outer] = [end - way * (wide - half * 0.6), end + way * half * 0.6]
    const [left, right] = way < 0 ? [outer, inner] : [inner, outer]
    const [near, far] = way < 0 ? [left, right] : [right, left]
    const under = startingAt([x - way * half, bend], line([far, low]), x).start
    // It leaves its stem at a slant from the start: a bit of trunk beside the stem would be a stray line.
    if (way * (far - x) > 0 && under[1] < stem) return facing(polygon([[x, top], [x + way * half, top], [near, low], [far, low], under]))
    return facing(polygon([[x - half, top], [x + half, top], [x + half, bend], [right, low], [left, low], [x - half, bend]]))
  }
  const high = low - deep
  const turn = Math.max(bend, low - across * 2)
  const [outside, inside] = [x - way * half, x + way * half]
  const [from, to]: Point[] = [[outside, turn], [end, low]]
  const [back, root]: Point[] = [[inside + way * Math.max(across - half, 0.1), high], [inside, high - Math.max(high - turn, 0.1)]]
  // A foot that hardly leaves the trunk has no end of its own: the edge runs straight down to it.
  const slim = across < half + 0.6
  const sole = quarter(from, [outside, low], slim ? [inside, low] : to)
  const inner = slim ? [line([inside, top])] : [line([end, high]), line(back), quarter(back, [inside, high], root), line([inside, top])]
  const under = startingAt(from, sole, x)
  if (under.start[1] < stem) return facing({ start: [x, top], sides: [line(under.start), under.side, ...inner, line([x, top])] })
  return facing({ start: [outside, top], sides: [line(from), sole, ...inner, line([outside, top])] })
}

/** A dot in a box twice `half` wide. `turned` is the right one of a pair, leaning to the left one. */
export function dot({ dot: kind }: Hand, [x, y]: Point, half: number, turned: boolean): Outline {
  const [left, right, top, foot] = [x - half, x + half, y - half, y + half]
  if (kind === 'disc') {
    return { start: [right, y], sides: [quarter([right, y], [right, foot], [x, foot]), quarter([x, foot], [left, foot], [left, y]), quarter([left, y], [left, top], [x, top]), quarter([x, top], [right, top], [right, y])] }
  }
  if (kind === 'leaf') {
    const [near, far] = turned ? [right, left] : [left, right]
    return facing({ start: [near, top], sides: [line([x, top]), quarter([x, top], [far, top], [far, foot]), line([x, foot]), quarter([x, foot], [near, foot], [near, top]), line([near, top])] })
  }
  const slip = kind === 'slant' ? (turned ? -0.3 : 0.3) * half : 0
  return facing(polygon([[left - slip, top], [right - slip, top], [right + slip, foot], [left + slip, foot]]))
}
