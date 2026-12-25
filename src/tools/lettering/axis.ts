import type { Stroke } from './strokes'

/*
 * One axis of a character: the levels its strokes stand on, and where they go. Everything is measured from ink to ink.
 * First the whites are evened out, then every edge moves onto the word's grid, half a slit a step.
 */

/** Something that shows on an axis: a stroke seen across, a stroke's end, a dot, or the foot of a leg. */
export interface Mark {
  /** The level it stands on. */
  at: number
  /** Half its weight. */
  half: number
  from: number
  to: number
  kind: 'bar' | 'end' | 'dot' | 'foot'
  stroke: number
  part: number
  span: Stroke['span']
}

/** Two levels that face each other. */
interface Pair {
  i: number
  j: number
  /** How strongly they keep to the distance they want. */
  pull: number
  want: number
  least: number
  white: boolean
  /** Two strokes face each other over it from end to end. */
  open?: boolean
  /** A crossbar that shows past its stem. */
  arm?: boolean
}

export interface Axis {
  drawn: number[]
  at: number[]
  half: number[]
  hasBar: boolean[]
  pairs: Pair[]
  /** Levels the same distance either side of a stem. */
  twins: [i: number, middle: number, j: number][]
  /** Strokes evenly inside two others. */
  frames: [first: number, i: number, j: number, last: number][]
  low: number
  high: number
}

export interface Levels {
  drawn: number[]
  of: (value: number) => number
}

const near = (a: number, b: number, by: number) => Math.abs(a - b) < by
const overlap = (a: number[], b: number[]) => Math.min(a[1], b[1]) - Math.max(a[0], b[0])
/** Whether one part ends about where the other begins. */
const leftOf = (a: { span: Stroke['span'] }, b: { span: Stroke['span'] }) => a.span[1] <= b.span[0] + 0.6

/** The levels of an axis (0 across, 1 down). Two that nearly agree, with no strokes facing each other between them, are one: a near miss is never drawn. */
export function levelsOf(strokes: Stroke[], k: 0 | 1): Levels {
  const o = k ? 0 : 1
  const values = [...new Set(strokes.flatMap(({ points }) => points.map((point) => Math.round(point[k] * 100) / 100)))].sort((a, b) => a - b)
  const bars = strokes.flatMap(({ kind, points }) => (kind === 'dot'
    ? [{ at: points[0][k], reach: [points[0][o] - 1, points[0][o] + 1] }]
    : points.slice(1).flatMap((to, i) => {
      const from = points[i]
      return near(from[k], to[k], 0.15) ? [{ at: from[k], reach: [Math.min(from[o], to[o]), Math.max(from[o], to[o])] }] : []
    })))
  const face = (a: number, b: number) => bars.some((one) => near(one.at, a, 0.02) && bars.some((two) => near(two.at, b, 0.02) && overlap(one.reach, two.reach) > 0.3))
  const touches = ({ points }: Stroke, value: number) => points.some((point) => near(point[k], value, 0.02))
  // The ends of two parts side by side never become one line.
  const apart = (a: number, b: number) => !k && strokes.some((one) => touches(one, a) && strokes.some((two) => two.part !== one.part && leftOf(one, two) && touches(two, b)))
  const groups: number[][] = []
  for (const value of values) {
    const group = groups[groups.length - 1]
    if (group && value - group[0] < 0.5 && !group.some((other) => value - other > 0.05 && (face(other, value) || apart(other, value)))) group.push(value)
    else groups.push([value])
  }
  const index = new Map(groups.flatMap((group, i) => group.map((value) => [value, i] as const)))
  return {
    drawn: groups.map((group) => group.reduce((a, b) => a + b, 0) / group.length),
    of: (value) => index.get(values.reduce((best, one) => (near(one, value, Math.abs(best - value)) ? one : best)))!,
  }
}

export interface Asked {
  drawn: number[]
  marks: Mark[]
  /** Where the ink may begin and end. */
  reach: [low: number, high: number]
  slit: number
  /** Whether ink runs from one of two places to the other, at a height. */
  inked: (at: number, from: number, to: number) => boolean
  /** Levels a slanting stroke joins, and the least room beside a stem that its leg needs. */
  slants: [i: number, j: number, least: number][]
  /** The most room asked for by a slanting stroke. */
  steep: number
  /** Across: the white between two parts side by side. */
  beside?: number
  /** Pairs with a least distance of their own. */
  kept: [i: number, j: number, least: number][]
  /** Parts that keep a share of the width they were drawn with. */
  shares: [i: number, j: number, share: number, pull: number][]
  /** How far a crossbar shows past its stem, against the two half weights. */
  arm: number
}

/** How far whites of different sizes are evened out: 0 makes them all one size, 1 leaves them. */
const EVEN = 0.2

/** The white aimed for between a dot and the stroke under it, in slits. */
const DOT_OVER = 3

export function axisOf({ drawn, marks, reach: [low, high], slit, inked, slants, steep, beside, kept, shares, arm }: Asked): Axis {
  const count = drawn.length
  const on = drawn.map((_, i) => marks.filter(({ at }) => at === i))
  const half = on.map((own) => Math.max(0, ...own.map((mark) => mark.half)))
  const hasBar = on.map((own) => own.some(({ kind }) => kind === 'bar'))
  const tipped = on.map((own) => own.some(({ kind }) => kind !== 'bar'))

  // What faces what, read off lines drawn across the axis.
  const seen = new Map<string, { i: number; j: number; lines: number; ink: number; parts: number }>()
  const end = Math.max(...marks.map(({ to }) => to))
  for (let t = Math.min(...marks.map(({ from }) => from)) + 0.13; t < end; t += 0.25) {
    const row = marks.filter(({ from, to }) => from <= t && to >= t).sort((a, b) => a.at - b.at)
    row.slice(1).forEach((b, n) => {
      const a = row[n]
      if (a.at === b.at) return
      const key = `${a.at},${b.at}`
      const own = seen.get(key) ?? { i: a.at, j: b.at, lines: 0, ink: 0, parts: 0 }
      own.lines += 1
      if (inked(t, drawn[a.at], drawn[b.at])) own.ink += 1
      if (beside !== undefined && a.part !== b.part && leftOf(a, b)) own.parts += 1
      seen.set(key, own)
    })
  }
  const facing = [...seen.values()].filter(({ i, lines }) => lines >= 2 || tipped[i])
  const whiteOf = (i: number, j: number) => Math.max(0.6, drawn[j] - drawn[i] - half[i] - half[j])
  const isInk = ({ ink, lines }: (typeof facing)[number]) => ink >= lines * 0.6
  const whites = facing.filter((own) => !isInk(own)).map(({ i, j }) => Math.log(whiteOf(i, j)))
  const mean = whites.length ? Math.exp(whites.reduce((a, b) => a + b, 0) / whites.length) : 1
  const ends = ({ i, j }: (typeof facing)[number]) => tipped[i] || tipped[j]
  const armed = facing.some((own) => own.parts > own.lines * 0.5 && ends(own))

  const pairs = facing.map((own): Pair => {
    const { i, j, lines } = own
    const ink = half[i] + half[j]
    if (isInk(own)) return { i, j, pull: beside === undefined ? 0.5 : 2.5, want: drawn[j] - drawn[i], least: ink + Math.max(0.9, arm * ink), white: false, arm: true }
    const open = hasBar[i] && hasBar[j]
    // Two parts of a character stand closer to one another than two characters do.
    if (beside !== undefined && own.parts > lines * 0.5) return { i, j, pull: 0.9, want: ink + Math.min(whiteOf(i, j), beside * (armed && !ends(own) ? 2.4 : 1.6)), least: ink + slit, white: true, open }
    return { i, j, pull: Math.min(1.2, 0.3 + lines / 16), want: ink + mean * (whiteOf(i, j) / mean) ** EVEN, least: ink + slit, white: true, open }
  })
  for (const [i, j, leg] of slants) {
    const least = Math.max(leg, Math.min((drawn[j] - drawn[i]) * 1.35, steep))
    const pair = pairs.find((own) => own.i === i && own.j === j)
    if (!pair) continue
    if (least > pair.least) {
      pair.open = false
      pair.least = least
    }
    pair.white = true
  }
  for (const [i, j, leg] of slants) {
    if (pairs.some((own) => own.i === i && own.j === j)) continue
    pairs.push({ i, j, pull: 0.5, want: drawn[j] - drawn[i], least: Math.max(leg, Math.min((drawn[j] - drawn[i]) * 1.35, steep)), white: true })
  }
  for (const [i, j, share, pull] of shares) if (i < j) pairs.push({ i, j, pull, want: drawn[j] - drawn[i], least: (drawn[j] - drawn[i]) * share, white: false })
  for (const [i, j, least] of kept) if (i < j) pairs.push({ i, j, pull: 0.01, want: drawn[j] - drawn[i], least, white: true })
  // A dot on top of a stroke of its own part belongs to it: the stroke stays close under the dot, however much room the character has.
  if (beside === undefined) {
    for (const top of marks) {
      if (top.kind !== 'dot' || facing.some(({ j }) => j === top.at)) continue
      for (const pair of pairs) {
        const under = pair.i === top.at && marks.some((mark) => mark.at === pair.j && mark.kind !== 'dot' && mark.part === top.part && overlap([top.from, top.to], [mark.from, mark.to]) > 0 && !marks.some(({ stroke, at }) => stroke === mark.stroke && at <= top.at))
        if (!under) continue
        pair.want = Math.min(pair.want, half[pair.i] + half[pair.j] + DOT_OVER * slit)
        pair.pull = 4
      }
    }
  }
  // A drop with nothing under it hangs above the foot of its frame as far as the drops stand apart.
  if (beside === undefined) {
    for (const { kind, at } of marks) {
      if (kind !== 'dot' || at === count - 1 || pairs.some(({ i }) => i === at)) continue
      const above = pairs.find(({ j }) => j === at)
      if (above) pairs.push({ i: at, j: count - 1, pull: 1, want: half[at] + Math.max(slit, above.want - half[above.i] - half[above.j]), least: half[at], white: false })
    }
  }

  // What the skeleton draws the same distance either side of a stem stays so.
  const twins: Axis['twins'] = []
  const alike = (i: number, j: number) => on[i].some((a) => on[j].some((b) => b.kind === a.kind && near(a.from, b.from, 0.8) && near(a.to, b.to, 0.8)))
  for (let middle = 0; middle < count; middle += 1) {
    if (!hasBar[middle]) continue
    for (let i = 0; i < middle; i += 1) for (let j = middle + 1; j < count; j += 1) if (near(drawn[i] + drawn[j], 2 * drawn[middle], hasBar[i] && hasBar[j] ? 0.45 : 0.8) && alike(i, j)) twins.push([i, middle, j])
  }
  // Strokes drawn evenly inside a frame stay even in it, whatever pushes from outside.
  const frames: Axis['frames'] = []
  for (let i = 0; i < count; i += 1) {
    for (let j = i + 2; j < count; j += 1) {
      const isFrame = on[i].some((a) => a.kind === 'bar' && on[j].some((b) => b.kind === 'bar' && b.stroke === a.stroke && near(a.from, b.from, 0.8)))
      if (!isFrame) continue
      for (let a = i + 1; a < j; a += 1) for (let b = a; b < j; b += 1) if (near(drawn[a] + drawn[b], drawn[i] + drawn[j], 0.7) && hasBar[a] && hasBar[b]) frames.push([i, a, b, j])
    }
  }
  // The pull back to the drawing works on the room that is left once the outer strokes stand inside the reach.
  const [first, last] = [low + half[0], high - half[count - 1]]
  const stretched = drawn.map((value) => first + ((value - drawn[0]) / Math.max(0.01, drawn[count - 1] - drawn[0])) * (last - first))
  return { drawn: stretched, at: [...stretched], half, hasBar, pairs, twins, frames, low, high }
}

/** Moves the levels until every distance is as near to what it wants as the others let it be; `rails` are levels shared with other characters. */
export function relax({ drawn, at, half, pairs, twins, frames, low, high }: Axis, rails?: Map<number, number>) {
  const count = at.length
  if (count > 1) [at[0], at[count - 1]] = [low + half[0], high - half[count - 1]]
  else at[0] = (low + high) / 2
  /** What each level is pulled by: the two or three others it follows, and how hard. */
  const own = at.map((_, i) => ({
    pairs: pairs.filter((pair) => pair.i === i || pair.j === i),
    twins: twins.filter((twin) => twin.includes(i)),
    frames: frames.filter((frame) => frame.includes(i)),
  }))
  for (let round = 0, moved = 1; round < 900 && moved > 2e-4; round += 1) {
    moved = 0
    for (let i = 1; i < count - 1; i += 1) {
      let sum = 0.12 * drawn[i]
      let weight = 0.12
      for (const pair of own[i].pairs) {
        const tight = at[pair.j] - at[pair.i] < pair.least
        const distance = tight ? pair.least : pair.want
        const by = tight ? (pair.white || pair.arm ? 160 : 5) : pair.pull
        sum += by * (pair.i === i ? at[pair.j] - distance : at[pair.i] + distance)
        weight += by
      }
      for (const [a, middle, b] of own[i].twins) {
        const by = middle === i ? 7 : 5
        sum += by * (middle === i ? (at[a] + at[b]) / 2 : 2 * at[middle] - at[a === i ? b : a])
        weight += by
      }
      for (const [first, a, b, last] of own[i].frames) {
        const inside = a === i || b === i
        const by = inside ? 10 : 3
        if (a === i && b === i) sum += by * ((at[first] + at[last]) / 2)
        else if (inside) sum += by * (at[first] + at[last] - at[a === i ? b : a])
        else sum += by * (at[a] + at[b] - at[first === i ? last : first])
        weight += by
      }
      const rail = rails?.get(i)
      if (rail !== undefined) {
        sum += rail * 1.5
        weight += 1.5
      }
      const was = at[i]
      at[i] = Math.min(at[i + 1] - 0.03, high - half[i], Math.max(at[i - 1] + 0.03, low + half[i], sum / weight))
      moved = Math.max(moved, Math.abs(at[i] - was))
    }
  }
}

/** Puts a solved axis on the word's grid: every edge on a whole number of steps, the slits kept, twins and frames still even. */
export function onSteps(axis: Axis, step: number) {
  const { pairs, twins, frames } = axis
  const count = axis.at.length
  if (count < 2) return
  const half = axis.half.map((value) => value / step)
  // A stroke that is an odd number of steps wide has its middle between two of them.
  const offset = half.map((value) => (Math.abs(value - Math.round(value)) > 0.25 ? 0.5 : 0))
  const wanted = axis.at.map((value) => value / step)
  const at = wanted.map((value, i) => Math.round(value - offset[i]) + offset[i])
  const [low, high] = [half.map((value) => axis.low / step + value), half.map((value) => axis.high / step - value)]
  const least = pairs.map((pair) => (pair.white || pair.arm ? pair.least / step - 0.05 : 0))
  const wants = pairs.map(({ want }) => want / step)
  const cost = () => {
    let sum = 400 * (Math.abs(at[0] - low[0]) + Math.abs(at[count - 1] - high[count - 1]))
    for (let i = 0; i < count; i += 1) {
      sum += 0.15 * (at[i] - wanted[i]) ** 2 + 400 * (Math.max(0, low[i] - at[i] - 0.02) + Math.max(0, at[i] - high[i] - 0.02))
      if (i && at[i] <= at[i - 1]) sum += 900 + 300 * (at[i - 1] - at[i])
    }
    for (let k = 0; k < pairs.length; k += 1) {
      const { i, j, pull, open } = pairs[k]
      const distance = at[j] - at[i]
      if (open) {
        // Past two slits a white is a whole number of them.
        const white = Math.round(distance - half[i] - half[j])
        if (white > 4 && white % 2) sum += 0.8
      }
      if (distance < least[k]) sum += 260 * (least[k] - distance)
      sum += pull * 0.5 * (distance - wants[k]) ** 2
    }
    for (const [i, middle, j] of twins) sum += 30 * Math.abs(at[i] + at[j] - 2 * at[middle])
    for (const [first, i, j, last] of frames) sum += 14 * Math.abs(at[i] + at[j] - at[first] - at[last])
    return sum
  }
  let best = cost()
  /** Moves some levels and keeps the move only when it helps. */
  const better = (levels: number[], ways: number[]) => {
    levels.forEach((level, n) => { at[level] += ways[n] })
    const now = cost()
    if (now < best - 1e-6) {
      best = now
      return true
    }
    levels.forEach((level, n) => { at[level] -= ways[n] })
    return false
  }
  for (let round = 0, won = true; round < 40 && won; round += 1) {
    won = false
    for (let i = 0; i < count; i += 1) {
      for (let j = i; j < count; j += 1) {
        for (const a of [-1, 1]) {
          if (i === j) won = better([i], [a]) || won
          else for (const b of [-1, 1]) won = better([i, j], [a, b]) || won
        }
      }
    }
    // A run of neighbours moves together.
    for (let i = 0; i < count; i += 1) {
      for (let j = i + 2; j < count; j += 1) {
        const run = Array.from({ length: j - i + 1 }, (_, n) => i + n)
        for (const way of [-1, 1]) won = better(run, run.map(() => way)) || won
      }
    }
  }
  at.forEach((value, i) => { axis.at[i] = value * step })
}

/** Rows of different characters that nearly agree, and the one height they are to have: a map of levels for each axis. */
export function shared(axes: Axis[], reach: number): Map<number, number>[] {
  const rows = axes.flatMap(({ at, hasBar }, character) => at.map((value, level) => ({ character, level, value })).filter(({ level }) => hasBar[level])).sort((a, b) => a.value - b.value)
  const out = axes.map(() => new Map<number, number>())
  let group: typeof rows = []
  const close = () => {
    const characters = new Set(group.map(({ character }) => character)).size
    if (characters > 1 && characters === group.length) {
      const mean = group.reduce((sum, { value }) => sum + value, 0) / group.length
      for (const { character, level } of group) out[character].set(level, mean)
    }
    group = []
  }
  for (const row of rows) {
    if (group.length && row.value - group[0].value > reach) close()
    group.push(row)
  }
  close()
  return out
}
