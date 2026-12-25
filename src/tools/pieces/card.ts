import type { Rng } from '../../engine/rng'
import { clamp, hash, shading, type Pixels } from './relief'

/* A card cut by hand: the shapes it is cut to, and the surface of its stock. */

export type Point = [x: number, y: number]

/** The shapes by name, clockwise from the upper left corner, in shares of the card's width and height. The end of a cut is wider than the knife strays (`CROOKED`), or its sides could cross. */
const SHAPES = {
  // A tall panel with an arm to the right, a wedge out of its left side and a slit between two legs.
  garment: [[0, 0], [0.46, 0], [0.46, 0.23], [0.9, 0.2], [0.9, 0.4], [0.72, 0.4], [0.72, 0.46], [1, 0.48], [1, 1], [0.66, 1], [0.634, 0.7], [0.596, 0.7], [0.56, 1], [0, 1], [0, 0.55], [0.22, 0.524], [0.22, 0.486], [0, 0.46]],
  step: [[0, 0], [0.56, 0], [0.56, 0.3], [1, 0.3], [1, 1], [0, 1]],
  stairs: [[0, 0], [0.34, 0], [0.34, 0.24], [0.6, 0.24], [0.6, 0.48], [0.82, 0.48], [0.82, 0.72], [1, 0.72], [1, 1], [0, 1]],
  flag: [[0, 0], [1, 0], [1, 0.42], [0.42, 0.42], [0.42, 1], [0, 1]],
  comb: [[0, 0], [0.22, 0], [0.231, 0.38], [0.269, 0.38], [0.28, 0], [0.5, 0], [0.506, 0.56], [0.544, 0.56], [0.55, 0], [0.74, 0], [0.751, 0.28], [0.789, 0.28], [0.8, 0], [1, 0], [1, 1], [0, 1]],
  bite: [[0, 0], [1, 0], [1, 0.3], [0.6, 0.37], [1, 0.44], [1, 1], [0, 1], [0, 0.76], [0.36, 0.68], [0, 0.6]],
} satisfies Record<string, Point[]>

export const CARD_SHAPES = [...(Object.keys(SHAPES) as (keyof typeof SHAPES)[]), 'free'] as const
export type CardShape = (typeof CARD_SHAPES)[number]

/** How far, at most, a corner lies from where a ruler would have put it: a share of the card. */
const CROOKED = 0.032

/** How far a cut has come at a draw of `on`, 0 to 1, for one that comes in a `share` of the cards: on the way from seed to seed it grows, and does not jump. */
const come = (on: number, share: number, over = 0.05) => clamp((share - on) / over)

/**
 * A shape nobody drew: up to four corners stepped off, wedges or notches out of the sides, slits from the top and the
 * foot. Corners and slits keep to the outer quarter and notches to the middle, so no two cuts ever meet.
 */
function freeCut(rng: Rng, crooked: number): Point[] {
  const between = (from: number, to: number) => from + (to - from) * rng.next()
  const stray = (): Point => [between(-0.5, 0.5) * CROOKED * crooked, between(-0.5, 0.5) * CROOKED * crooked]
  // Every number is drawn, needed or not, so that each cut stays itself while another comes or goes.
  const steps = Array.from({ length: 4 }, () => ({ on: rng.next(), w: between(0.18, 0.5), h: between(0.09, 0.26), strays: [stray(), stray(), stray()] }))
  const cuts = Array.from({ length: 4 }, () => ({ on: rng.next(), at: rng.next(), deep: rng.next(), open: rng.next(), end: rng.next(), strays: [stray(), stray()] }))
  // The likeliest corner is stepped off whatever it drew, or the card may be a plain rectangle; others are smaller.
  const least = Math.min(...steps.map(({ on }) => on))
  const corners = steps.map(({ on, w, h, strays }) => {
    const [first, other] = [clamp(1 - (on - least) / 0.05), come(on, 0.22)]
    const grown = Math.max(first, other)
    return { w: w * Math.max(first, 0.55 * other), h: h * grown, grown, strays }
  })
  // Two steps on one side leave room for the slit between them.
  for (const [a, b] of [[0, 1], [2, 3]]) {
    const fits = Math.min(1, 0.6 / (corners[a].w + corners[b].w))
    corners[a].w *= fits
    corners[b].w *= fits
  }
  /** Each corner as three points, clockwise; where nothing is stepped off they are one. */
  const stepped = corners.map(({ w, h, grown, strays }, index) => {
    const [x, y] = [index === 1 || index === 2 ? 1 : 0, index > 1 ? 1 : 0]
    const [across, down]: Point[] = [[x ? 1 - w : w, y], [x, y ? 1 - h : h]]
    const points: Point[] = [down, [across[0], down[1]], across]
    if (index % 2) points.reverse()
    return points.map(([px, py], i): Point => [px + strays[0][0] + (strays[i][0] - strays[0][0]) * grown, py + strays[0][1] + (strays[i][1] - strays[0][1]) * grown])
  })
  const [tl, tr, br, bl] = corners
  // Clockwise from the top: where a side's cut may open, how wide and how deep, and which way is in.
  const sides = [
    { from: tl.w + 0.12, to: 1 - tr.w - 0.12, open: [0.04, 0.09], deep: [0.12, 0.26], share: 0.45, into: [0, 1] },
    { from: 0.35, to: 0.65, open: [0.05, 0.15], deep: [0.12, 0.34], share: 0.45, into: [-1, 0] },
    { from: bl.w + 0.12, to: 1 - br.w - 0.12, open: [0.04, 0.1], deep: [0.12, 0.27], share: 0.65, into: [0, -1] },
    { from: 0.35, to: 0.65, open: [0.05, 0.15], deep: [0.12, 0.34], share: 0.45, into: [1, 0] },
  ]
  return sides.flatMap(({ from, to, open, deep, share, into }, index) => {
    const { on, strays, ...cut } = cuts[index]
    const grown = come(on, share, 0.025)
    const points = corners[index].grown ? stepped[index] : [stepped[index][0]]
    if (!grown) return points
    const wide = open[0] + (open[1] - open[0]) * cut.open
    const middle = from + wide / 2 + (to - from - wide) * cut.at
    const far = (deep[0] + (deep[1] - deep[0]) * cut.deep) * grown
    // It opens on the side as the knife left it, so a side whose cut is almost gone is straight.
    const [start, end] = [stepped[index][2], stepped[(index + 1) % 4][0]]
    const axis = into[0] ? 1 : 0
    const mouth = (at: number, inward: number, [dx, dy]: Point = [0, 0]): Point => {
      const t = (at - start[axis]) / (end[axis] - start[axis])
      return [start[0] + (end[0] - start[0]) * t + into[0] * inward + dx * grown * 0.4, start[1] + (end[1] - start[1]) * t + into[1] * inward + dy * grown * 0.4]
    }
    const half = ((index > 1 ? -1 : 1) * wide * grown) / 2
    const narrow = half * (0.15 + 0.7 * clamp((cut.end - 0.45) / 0.1))
    // Along the side both corners of its end stray as one, or a narrow end would turn over.
    const [one, other] = strays
    const paired: Point = axis ? [other[0], one[1]] : [one[0], other[1]]
    return [...points, mouth(middle - half, 0), mouth(middle - narrow, far, one), mouth(middle + narrow, far, paired), mouth(middle + half, 0)]
  })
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
