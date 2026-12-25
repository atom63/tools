import type { Point } from './pen'

/*
 * Black that fills: after a character is laid out, its level strokes and uprights take the white beside them, half a slit
 * at a time and all in turn, until one slit is left everywhere or a stroke is as heavy as it may be.
 */

/** A straight run of a stroke, or anything it may not run into, as a box. */
export interface Block {
  low: [x: number, y: number]
  high: [x: number, y: number]
  /** The axis it gets thicker along; none for what only stands in the way. */
  across?: 0 | 1
  /** The slanting stroke it is a piece of: its pieces get heavier together. */
  slant?: number
  /** The most that stroke may weigh. */
  most?: number
  /** A dot: it grows on all sides alike. */
  dot?: true
}

/** The share of a crossbar's arm that still shows past the stem that swells over it. */
const SHOWN = 0.6
/** The widest dot, in weights of the heaviest stroke. */
const DOT = 1.15
/** The least a dot is cut down to where it stands too close, against what it came as. */
const SMALLEST = 0.6
/** The most a dot of a character is wider than its smallest one. */
const ALIKE = 1.2

/** A counter keeps at least this length one way, in slits: a white line, not a pinhole. */
const LINE = 3.5

const wide = ({ low, high }: Block, k: 0 | 1) => high[k] - low[k]

/** Grows the blocks in place. `most` is the thickest a run may get, across and down; nothing leaves `reach`. */
export function swell(blocks: Block[], slit: number, step: number, most: Point, reach: { low: Point; high: Point }) {
  const drawn = blocks.map(({ low, high }) => ({ low: [...low], high: [...high] }))
  /** Whether a block may move one side out. */
  const may = (block: Block, k: 0 | 1, side: 'low' | 'high'): boolean => {
    const o = k ? 0 : 1
    const way = side === 'high' ? 1 : -1
    const to = block[side][k] + way * step
    if ((side === 'high' ? to > reach.high[k] : to < reach.low[k]) && Math.abs(to - reach[side][k]) > 1e-6) return false
    const far = side === 'high' ? 'low' : 'high'
    return blocks.every((other, n) => {
      if (other === block || (block.slant !== undefined && other.slant === block.slant)) return true
      if (Math.min(block.high[o], other.high[o]) - Math.max(block.low[o], other.low[o]) < 0.15 - (block.dot ? slit : 0)) return true
      // All of it lies beyond: a slit stays between the two.
      if (way * (other[far][k] - block[side][k]) > -0.05) return way * (other[far][k] - to) > slit - 1e-6
      if (block.slant !== undefined) return true
      // It crosses, and goes on beyond: some of the arm stays.
      const arm = way * (drawn[n][side][k] - drawn[blocks.indexOf(block)][side][k])
      return arm < 0.3 || way * (other[side][k] - to) > arm * SHOWN * (arm > 3 * slit ? 0.5 : 1)
    })
  }
  const slants = [...new Set(blocks.flatMap(({ slant }) => slant ?? []))].map((slant) => blocks.filter((block) => block.slant === slant))
  /** Whether the white a run grows into would still read: each counter along it stays a line, across or down. */
  const reads = (block: Block, k: 0 | 1, side: 'low' | 'high'): boolean => {
    const o = k ? 0 : 1
    const way = side === 'high' ? 1 : -1
    const far = side === 'high' ? 'low' : 'high'
    const near = blocks.filter((other) => other !== block && !(block.slant !== undefined && other.slant === block.slant))
    const count = Math.max(2, Math.ceil(wide(block, o) / slit))
    for (let i = 0; i < count; i += 1) {
      const spot = block.low[o] + ((i + 0.5) / count) * wide(block, o)
      const out = block[side][k] + way * 0.01
      const holds = (other: Block, a: number, b: number) => other.low[k] < a && other.high[k] > a && other.low[o] < b && other.high[o] > b
      if (near.some((other) => holds(other, out, spot))) continue
      const facing = near.filter((other) => other.low[o] < spot && other.high[o] > spot && way * (other[far][k] - out) > 0)
      if (!facing.length) continue
      const gap = Math.min(...facing.map((other) => way * (other[far][k] - block[side][k])))
      if (gap - step >= LINE * slit) continue
      const middle = block[side][k] + (way * gap) / 2
      const beside = near.filter((other) => other.low[k] < middle && other.high[k] > middle)
      const left = Math.max(-Infinity, ...beside.filter((other) => other.high[o] <= spot).map((other) => other.high[o]))
      const right = Math.min(Infinity, ...beside.filter((other) => other.low[o] >= spot).map((other) => other.low[o]))
      if (right - left < LINE * slit) return false
    }
    return true
  }
  const runs = blocks.filter(({ across }) => across !== undefined)
  const dots = blocks.filter(({ dot }) => dot)
  // A dot that came out too close to a stroke gives way, or the slit round it would bite into that stroke.
  for (const block of dots) {
    const tight = () => blocks.some((other) => other !== block && [0, 1].every((k) => Math.max(other.low[k] - block.high[k], block.low[k] - other.high[k]) < slit - 1e-6))
    const least = wide(block, 0) * SMALLEST
    while (wide(block, 0) - step >= least && tight()) {
      for (const k of [0, 1]) {
        block.low[k] += step / 2
        block.high[k] -= step / 2
      }
    }
  }
  for (let round = 0, won = true; won && round < 90; round += 1) {
    won = false
    for (const pieces of slants) {
      if (wide(pieces[0], 0) + step > Math.min(...pieces.map((block) => block.most!)) || !pieces.every((block) => may(block, 0, 'low') && may(block, 0, 'high'))) continue
      for (const block of pieces) {
        block.low[0] -= step / 2
        block.high[0] += step / 2
      }
      won = true
    }
    // The thinnest run goes first, and dots inside the character take what the runs leave.
    for (const block of [...runs].sort((a, b) => wide(a, a.across!) - wide(b, b.across!))) {
      const k = block.across!
      for (const side of ['low', 'high'] as const) {
        if (wide(block, k) + step > most[k] + 1e-6 || !may(block, k, side) || !reads(block, k, side)) continue
        block[side][k] += side === 'high' ? step : -step
        won = true
      }
    }
    for (const block of dots) {
      if (won && drawn[blocks.indexOf(block)].low[1] > reach.low[1] + slit) continue
      // A dot stays round: it takes a step across and a step down, each to whichever side has more room.
      if (wide(block, 0) + step > Math.min(Math.min(...most) * DOT, Math.min(...dots.map((dot) => wide(dot, 0))) * ALIKE + step)) continue
      const sides = ([0, 1] as const).map((k) => (['low', 'high'] as const).filter((side) => may(block, k, side)))
      if (!sides[0].length || !sides[1].length) continue
      sides.forEach((free, k) => {
        for (const side of free) block[side][k] += ((side === 'high' ? 1 : -1) * step) / free.length
      })
      won = true
    }
  }
}
