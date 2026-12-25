import type { Rng } from '../../engine/rng'
import { clamp, hash, shading, type Pixels } from './relief'

/* A card cut by hand: the shapes it is cut to, and the surface of its stock. */

export type Point = [x: number, y: number]

/** The plain shapes, by name, clockwise from the upper left corner, in shares of the card's width and height. The end of a cut is wider than the knife strays (`CROOKED`), or its sides could cross. */
const SHAPES = {
  stairs: [[0, 0], [0.34, 0], [0.34, 0.24], [0.6, 0.24], [0.6, 0.48], [0.82, 0.48], [0.82, 0.72], [1, 0.72], [1, 1], [0, 1]],
  step: [[0, 0], [0.56, 0], [0.56, 0.3], [1, 0.3], [1, 1], [0, 1]],
  flag: [[0, 0], [1, 0], [1, 0.42], [0.42, 0.42], [0.42, 1], [0, 1]],
  comb: [[0, 0], [0.22, 0], [0.231, 0.38], [0.269, 0.38], [0.28, 0], [0.5, 0], [0.506, 0.56], [0.544, 0.56], [0.55, 0], [0.74, 0], [0.751, 0.28], [0.789, 0.28], [0.8, 0], [1, 0], [1, 1], [0, 1]],
  bite: [[0, 0], [1, 0], [1, 0.3], [0.6, 0.37], [1, 0.44], [1, 1], [0, 1], [0, 0.76], [0.36, 0.68], [0, 0.6]],
} satisfies Record<string, Point[]>

export const CARD_SHAPES = ['free', ...(Object.keys(SHAPES) as (keyof typeof SHAPES)[])] as const
export type CardShape = (typeof CARD_SHAPES)[number]

/** How far, at most, a corner lies from where a ruler would have put it: a share of the card. */
const CROOKED = 0.032

/** How far a cut has come at a draw of `on`, 0 to 1, for one that comes in a `share` of the cards: on the way from seed to seed it grows, and does not jump. */
const come = (on: number, share: number, over = 0.05) => clamp((share - on) / over)

/**
 * A shape nobody drew: one sheet of three blocks, each as wide as it likes, with narrow cuts where two blocks meet and
 * slits up from the foot or down from the top. At least one block is well short of a side, and two cuts are always made.
 */
function freeCut(rng: Rng, crooked: number): Point[] {
  const between = (from: number, to: number) => from + (to - from) * rng.next()
  const stray = (): Point => [between(-0.5, 0.5) * CROOKED * crooked, between(-0.5, 0.5) * CROOKED * crooked]
  // Every number is drawn, needed or not, so that each cut stays itself while another comes or goes.
  const heights = [between(0.6, 1.5), between(0.5, 1.1), between(0.8, 2.2)]
  const insets = Array.from({ length: 6 }, () => ({ on: rng.next(), by: between(0.16, 0.5) }))
  const cuts = Array.from({ length: 6 }, () => ({ on: rng.next(), at: rng.next(), deep: rng.next(), open: rng.next(), end: rng.next(), shift: between(-1, 1), strays: [stray(), stray(), stray(), stray()] }))
  const corners = [stray(), stray(), stray(), stray()]

  const tall = heights.reduce((sum, h) => sum + h)
  const joints = [heights[0] / tall, (heights[0] + heights[1]) / tall]
  // The likeliest is always there, whatever it drew. The slit in the foot is the likeliest cut, the one in the top the least.
  const rank = (ons: number[], nth: number) => [...ons].sort((a, b) => a - b)[nth]
  const sure = (on: number, last: number, over: number) => clamp(1 - (on - last) / over)
  const short = rank(insets.map(({ on }) => on), 0)
  const wishes = cuts.map(({ on }, index) => on / [1, 1, 1, 1, 1.7, 0.75][index])
  const second = rank(wishes, 1)
  // A cut that has hardly begun would look like a slip of the knife: it is left out.
  const grown = wishes.map((on) => Math.max(sure(on, second, 0.04), come(on, 0.36, 0.04))).map((on) => (on < 0.1 ? 0 : on))

  // How far each block stays off the left and off the right. Where they come closest the sheet still holds.
  const off = [0, 1].map((side) => [0, 1, 2].map((block) => {
    const { on, by } = insets[side * 3 + block]
    return by * Math.max(sure(on, short, 0.04), come(on, 0.28, 0.04))
  }))
  const [offLeft, offRight] = off.map((blocks) => Math.max(...blocks))
  // Off both sides it is off each by less, or the block between them is a waist.
  const most = offLeft + offRight + 0.8 * Math.min(offLeft, offRight)
  const fits = Math.min(1, 0.5 / Math.max(most, 0.5))
  const [left, right] = off.map((blocks) => blocks.map((by) => by * fits))
  /** The cut at a side where two blocks meet: how deep it goes, so that the two there leave a neck between them. */
  const depths = [0, 1, 2, 3].map((index) => (0.13 + 0.19 * cuts[index].deep) * grown[index])
  const neck = (joint: number) => {
    const [l, r] = [Math.max(left[joint], left[joint + 1]), Math.min(1 - right[joint], 1 - right[joint + 1])]
    return Math.min(1, (r - l - 0.42) / Math.max(1e-6, depths[joint] + depths[2 + joint]))
  }
  const narrow = (half: number, end: number) => half * (0.16 + 0.6 * clamp((end - 0.5) / 0.1))

  /** Down one side: where the blocks meet, a step, a cut, both or nothing. */
  const down = (side: number) => [0, 1].flatMap((joint): Point[][] => {
    const cut = cuts[side * 2 + joint]
    const on = grown[side * 2 + joint]
    const edge = (block: number) => (side ? 1 - right[block] : left[block])
    const stepped = clamp(Math.abs(edge(joint) - edge(joint + 1)) / 0.04)
    const there = Math.max(stepped, on)
    if (!there) return []
    const y = joints[joint]
    const half = (0.022 + 0.032 * cut.open) * on
    const [above, below, one, other] = cut.strays
    // The blocks do not line up across a cut, or the side would read as one line with a bite in it.
    const shift = 0.022 * cut.shift * on * crooked
    const x = [edge(joint) + shift + above[0] * there, edge(joint + 1) - shift + below[0] * there]
    // How far the knife was off where each block begins. A cut goes in from the corner of the shorter one, and strays as one.
    const strayed = [above, below].map(([, sy]) => one[1] * on + sy * (there - 0.75 * on))
    // On a small step the lower block may not begin above the end of the upper one.
    const over = strayed[0] - strayed[1] - 2 * half - 0.2 * Math.abs(x[0] - x[1])
    if (over > 0) strayed[1] += over
    const shorter = side ? Number(x[1] < x[0]) : Number(x[1] > x[0])
    const middle = y + strayed[shorter]
    const inner = x[shorter] + (side ? -1 : 1) * depths[side * 2 + joint] * neck(joint)
    const points: Point[] = [[x[0], y - half + strayed[0]], [x[1], y + half + strayed[1]]]
    if (on) points.splice(1, 0, [inner + one[0] * on, middle - narrow(half, cut.end)], [inner + other[0] * on, middle + narrow(half, cut.end)])
    return [points]
  }).flat()

  /** A slit into the top or the last block, long but clear of the cuts beside it. */
  const slit = (index: number, block: number): Point[] => {
    const cut = cuts[index]
    const on = grown[index]
    if (!on) return []
    const [l, r] = [left[block], 1 - right[block]]
    const half = (0.024 + 0.026 * cut.open) * on
    const x = l + 0.15 + (r - l - 0.3) * cut.at
    const deep = (block ? 1 - joints[1] : joints[0]) - 0.1
    const far = deep * (0.6 + 0.4 * cut.deep) * on
    const [one, other] = cut.strays
    const y = (inward: number) => (block ? 1 - inward : inward)
    // Its mouth lies on the edge as the knife left it.
    const [from, to] = block ? [corners[3], corners[2]] : [corners[0], corners[1]]
    const mouth = (at: number): Point => [at, y(0) + from[1] + (to[1] - from[1]) * ((at - l) / (r - l))]
    return [mouth(x - half), [x - narrow(half, cut.end) + one[0] * on, y(far) + one[1] * on], [x + narrow(half, cut.end) + one[0] * on, y(far) + other[1] * on], mouth(x + half)]
  }
  const corner = (x: number, y: number, [dx, dy]: Point): Point => [x + dx, y + dy]
  return [
    corner(left[0], 0, corners[0]), ...slit(5, 0), corner(1 - right[0], 0, corners[1]), ...down(1),
    corner(1 - right[2], 1, corners[2]), ...slit(4, 2).reverse(), corner(left[2], 1, corners[3]), ...down(0).reverse(),
  ]
}

/** The outline of a card, 0 to 1 across and down, reaching all four sides. `crooked`, 0 to 1, is how far the knife strays. */
export function cardOutline(shape: CardShape, crooked: number, rng: Rng): Point[] {
  const strayed = shape === 'free' ? freeCut(rng, crooked) : SHAPES[shape].map(([x, y]): Point => [x + (rng.next() - 0.5) * CROOKED * crooked, y + (rng.next() - 0.5) * CROOKED * crooked])
  const [xs, ys] = [strayed.map(([x]) => x), strayed.map(([, y]) => y)]
  const [l, t] = [Math.min(...xs), Math.min(...ys)]
  const [w, h] = [Math.max(...xs) - l, Math.max(...ys) - t]
  return strayed.map(([x, y]) => [(x - l) / w, (y - t) / h])
}

/** Noise that joins itself on every side of a tile, −1 to 1: `cx` by `cy` cells on a tile of `w` by `h` px. */
function joined(w: number, h: number, cx: number, cy: number, salt: number) {
  const values = Float32Array.from({ length: cx * cy }, (_, at) => hash(at % cx, Math.floor(at / cx), salt) * 2 - 1)
  const ease = (t: number) => t * t * (3 - 2 * t)
  return (x: number, y: number) => {
    const [u, v] = [(x / w) * cx, (y / h) * cy]
    const [i, j] = [Math.floor(u), Math.floor(v)]
    const [fx, fy] = [ease(u - i), ease(v - j)]
    const at = (a: number, b: number) => values[((((j + b) % cy) + cy) % cy) * cx + ((((i + a) % cx) + cx) % cx)]
    return (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy
  }
}

/** The side of the tile of grain, px, and the px of the tile of flutes, each of which is `FLUTE_PX` card px. */
export const GRAIN = 720
export const FLUTES = { w: 520, h: 456 }
export const FLUTE_PX = 2
const RIDGES = 38

/** The fibre of a stock: its tooth, and for a recycled one (`bits` above nought) what was in the pulp. */
export function grain(bits: number): Pixels {
  const side = GRAIN
  const tones = new Float32Array(side * side)
  const [cloud, patch, streak] = [joined(side, side, 24, 24, 61), joined(side, side, 120, 180, 62), joined(side, side, 60, 360, 63)]
  for (let at = 0; at < tones.length; at++) {
    const [x, y] = [at % side, Math.floor(at / side)]
    const fine = hash(x, y, 64) + hash(x + 1 === side ? 0 : x + 1, y, 64) - 1
    tones[at] = (0.055 + 0.05 * bits) * fine + bits * (0.03 * cloud(x, y) + 0.05 * patch(x, y) + 0.045 * streak(x, y))
  }
  const add = (x: number, y: number, tone: number) => {
    const at = (((Math.round(y) % side) + side) % side) * side + (((Math.round(x) % side) + side) % side)
    tones[at] = Math.abs(tone) > Math.abs(tones[at]) ? tone : tones[at]
  }
  // Bits: mostly specks and few short fibres, dark ones and some pale ones. Long curled fibres look drawn.
  for (let k = 0; k < bits * (side * side) / 120; k++) {
    const r = (salt: number) => hash(k, salt, 65)
    let [x, y, turn] = [r(1) * side, r(2) * side, r(3) * 2 * Math.PI]
    const tone = (r(4) < 0.24 ? 0.34 : -0.6) * (0.2 + 0.8 * r(5) ** 3)
    const [long, bend] = [r(6) < 0.8 ? 1 + 1.6 * r(7) : 3 + 5 * r(7) ** 2, (r(8) - 0.5) * 0.2]
    for (let step = 0; step < long; step++) {
      add(x, y, tone)
      if (r(9) > 0.8) add(x + 1, y, tone * 0.7)
      if (r(9) > 0.92) add(x, y + 1, tone * 0.7)
      x += Math.cos(turn)
      y += Math.sin(turn)
      turn += bend
    }
  }
  return shading(tones, side, side)
}

/** The flutes behind the liner of corrugated card, as light and shade: each shows by its own strength, and not all the way across. */
export function flutes(): Pixels {
  const { w, h } = FLUTES
  const tones = new Float32Array(w * h)
  const [wave, bow] = [joined(w, h, 4, 8, 71), joined(w, h, 14, RIDGES * 2, 72)]
  const [shows, broken, slow] = [joined(w, h, 5, RIDGES, 73), joined(w, h, 26, RIDGES, 74), joined(w, h, 3, 5, 75)]
  const pitch = h / RIDGES
  for (let at = 0; at < tones.length; at++) {
    const [x, y] = [at % w, Math.floor(at / w)]
    const down = y + 0.9 * wave(x, y) + 0.5 * bow(x, y)
    const ridge = Math.floor(down / pitch)
    const off = (down / pitch - ridge - 0.5) * pitch
    // The strength is the ridge's own: it is read in the middle of its row, where rows do not mix.
    const strong = clamp(0.55 + 0.4 * shows(x, ridge * pitch) + 0.4 * broken(x, ridge * pitch), 0, 1.2)
    tones[at] = strong * (0.09 * Math.exp(-((off + 3.2) ** 2) / 5) - 0.17 * Math.exp(-((off - 0.4) ** 2) / 6.5)) + 0.035 * slow(x, y) + 0.02
  }
  return shading(tones, w, h)
}
