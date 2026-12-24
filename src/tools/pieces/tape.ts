import { LIGHT } from '../../surface/surface'
import { plate, sample } from './plates'
import { clamp, hash, noise, smooth } from './relief'

/*
 * Tape as pixels, made on the CPU: the page's SVG, the render workers and the CLI then all show the same piece. The
 * tape itself, its wrinkles and the light on them, is a plate; what is made here is the piece torn from it.
 */

export const TAPE_KINDS = ['masking', 'kraft', 'duct', 'clear', 'matte', 'black', 'white'] as const
export type TapeKind = (typeof TAPE_KINDS)[number]

/** How each one parts from its roll: torn by hand, ripped along its threads, on the teeth of a dispenser, or cut. */
const ENDS: Record<TapeKind, 'torn' | 'teeth' | 'ripped' | 'cut'> = { masking: 'torn', kraft: 'ripped', duct: 'ripped', clear: 'teeth', matte: 'teeth', black: 'cut', white: 'ripped' }

/** The plate a kind is cut from. */
export const tapePlate = (kind: TapeKind) => `tape-${kind}`

/**
 * One piece of tape as RGBA pixels, lying along x, `scale` pixels to a page px. The grain keeps its size when the piece
 * grows, so a longer piece is more tape and not a stretched one.
 */
export function tapePixels(kind: TapeKind, width: number, height: number, seed: number, scale: number) {
  const cutBy = ENDS[kind]
  const [w, h] = [Math.round(width * scale), Math.round(height * scale)]
  const data = new Uint8Array(w * h * 4)
  const cloth = kind === 'duct' || kind === 'white'
  const film = kind === 'clear' || kind === 'matte'
  const lean = (hash(1, 90, seed) - 0.5) * 0.3 * height
  const other = (hash(2, 90, seed) - 0.5) * 0.3 * height
  const end = (y: number, salt: number) => {
    const t = y / height - 0.5
    const slant = (salt === 1 ? lean : other) * t + Math.abs(lean) * 0.5
    if (cutBy === 'teeth') return 2 + Math.abs(((y / 4.4 + hash(salt, 3, seed)) % 1) - 0.5) * 5 + 0.8 * noise(y / 9, salt, seed + 17)
    if (cutBy === 'cut') return 2 + (salt === 1 ? lean : other) * (t + 0.5) * 0.5 + Math.abs(lean) * 0.25 + 0.5 * noise(y / 30, salt, seed + 18)
    if (cutBy === 'torn') return 9 + slant * 0.5 + 7 * noise(y / 24, salt, seed + 11) + 3 * noise(y / 6, salt, seed + 12) + 1.6 * noise(y / 2.1, salt, seed + 13) + 1.1 * noise(y / 0.8, salt, seed + 10)
    // Cloth tears along a thread, and leaves some of them hanging.
    const thread = Math.floor(y / 3.4)
    const loose = cloth ? 3.5 * hash(thread, salt, seed + 19) ** 6 : 0.9 * noise(y / 0.9, salt, seed + 10)
    return 7 + slant * 1.1 + 4 * noise(y / 34, salt, seed + 14) + 1.8 * noise(y / 7, salt, seed + 15) + 0.8 * noise(y / 1.9, salt, seed + 16) - loose
  }
  // Pulled by hand, a long edge is never quite straight.
  const long = (x: number, salt: number) => 1.6 + 1.1 * noise(x / 90, salt, seed + 20) + 0.35 * noise(x / 17, salt, seed + 21)

  const from = plate(tapePlate(kind), [[190, 190, 190], [255, 255, 255]])
  // The upper half of a plate is its colour, the lower how much it covers.
  const half = from.height / 2
  const scaled = half / height
  // Which part of the strip this piece was torn from; one longer than the strip runs back along it.
  const spare = from.width - width * scaled
  const start = spare > 0 ? spare * hash(3, 90, seed) : 0
  const reach = scaled / scale
  const [seen, cover] = [new Float32Array(3), new Float32Array(3)]
  const [tops, lows] = [0, 1].map((salt) => Float32Array.from({ length: w }, (_, i) => long((i + 0.5) / scale, salt)))
  for (let j = 0; j < h; j++) {
    const y = (j + 0.5) / scale
    const left = end(y, 1)
    const right = width - end(y, 2)
    for (let i = 0; i < w; i++) {
      const x = (i + 0.5) / scale
      const inside = Math.min(y - tops[i] + 1.4, height - lows[i] - y + 1.4, x - left, right - x)
      const shape = clamp(inside * scale + 0.5)
      if (shape === 0) continue
      const along = (start + x * scaled) % (2 * from.width)
      const px = along > from.width ? 2 * from.width - along : along
      sample(from, px, y * scaled, reach, seen, [0, half])
      sample(from, px, half + y * scaled, reach, cover, [half, from.height])
      // Torn or cut, an edge is a little paler: the light goes into it.
      const rim = 0.1 * Math.exp(-Math.max(0, Math.min(x - left, right - x)) / 0.9)
      const at = (j * w + i) * 4
      // Rounded, not cut off: engines differ in the last digit, and a full 255 must not become 254 in one of them.
      for (let c = 0; c < 3; c++) data[at + c] = Math.round(clamp(seen[c] + rim * (1 - seen[c])) * 255)
      data[at + 3] = Math.round(clamp(cover[0] + (film ? rim : 0)) * shape * 255)
    }
  }
  return { width: w, height: h, data }
}

/** How thick the wire of a paper clip is, px. */
const WIRE_ACROSS = 5.4

/**
 * A bent steel wire as RGBA pixels: a round rod that mirrors a room, pale above, dark at the horizon, grey below, so the
 * bright and dark lines wander over it as it turns. `paths` are drawn in their order, each over the last.
 */
export function wirePixels(paths: [number, number][][], width: number, height: number, scale: number, light = LIGHT) {
  const [w, h] = [Math.round(width * scale), Math.round(height * scale)]
  const data = new Uint8Array(w * h * 4)
  const [lx, ly] = [Math.cos(light), Math.sin(light)]
  const r = WIRE_ACROSS / 2
  for (const path of paths) {
    const near = new Float32Array(w * h).fill(9)
    const [nx, ny, run] = [new Float32Array(w * h), new Float32Array(w * h), new Float32Array(w * h)]
    let gone = 0
    path.slice(1).forEach(([bx, by], k) => {
      const [ax, ay] = path[k]
      const [dx, dy] = [bx - ax, by - ay]
      const long = Math.hypot(dx, dy)
      const [ux, uy] = [dx / long, dy / long]
      const [i0, i1] = [Math.max(0, Math.floor((Math.min(ax, bx) - r - 1) * scale)), Math.min(w - 1, Math.ceil((Math.max(ax, bx) + r + 1) * scale))]
      const [j0, j1] = [Math.max(0, Math.floor((Math.min(ay, by) - r - 1) * scale)), Math.min(h - 1, Math.ceil((Math.max(ay, by) + r + 1) * scale))]
      const [first, last] = [k === 0, k === path.length - 2]
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const [px, py] = [(i + 0.5) / scale - ax, (j + 0.5) / scale - ay]
          const t = px * ux + py * uy
          // The ends of the wire are cut square.
          if ((first && t < 0) || (last && t > long)) continue
          const on = clamp(t, 0, long)
          const [ox, oy] = [px - on * ux, py - on * uy]
          const off = Math.hypot(ox, oy)
          const at = j * w + i
          if (off >= near[at]) continue
          near[at] = off
          nx[at] = ox / r
          ny[at] = oy / r
          run[at] = gone + on
        }
      gone += long
    })
    for (let at = 0; at < w * h; at++) {
      const shape = clamp((r - near[at]) * scale + 0.5)
      if (shape === 0) continue
      const [x, y] = [clamp(nx[at], -1, 1), clamp(ny[at], -1, 1)]
      const up = Math.sqrt(Math.max(0, 1 - x * x - y * y))
      const towards = x * lx + y * ly
      // The mirrored ray: how high it goes, and how far towards the lamp.
      const high = 2 * up * up - 1
      const lamp = 2 * up * towards
      const drawn = 0.05 * noise(run[at] / 26, (x * -ly + y * lx) * 5, 71) + 0.03 * noise(run[at] / 3, 0, 72)
      const sky = 0.46 + 0.2 * smooth(0.1, 1, high) * (0.7 + 0.5 * lamp) + 0.42 * Math.exp(-(((x * lx + y * ly - 0.3) / 0.13) ** 2))
      const floor = 0.42 - 0.2 * smooth(-0.1, -0.9, high) + 0.14 * lamp
      let tone = high > 0 ? sky : floor
      tone -= 0.42 * Math.exp(-(((high - 0.1) / 0.26) ** 2)) * (lamp > 0 ? 0.6 : 1)
      tone += 0.75 * Math.exp(-(((lamp - 0.72) / 0.13) ** 2)) * smooth(-0.2, 0.3, high)
      tone = clamp(tone + drawn, 0.05, 1)
      const seen = (data[at * 4 + 3] / 255) * (1 - shape)
      const alpha = shape + seen
      const tint = [0.985, 0.995, 1.01]
      for (let c = 0; c < 3; c++) data[at * 4 + c] = Math.round(clamp((clamp(tone * tint[c]) * shape + (data[at * 4 + c] / 255) * seen) / alpha) * 255)
      data[at * 4 + 3] = Math.round(alpha * 255)
    }
  }
  return { width: w, height: h, data }
}
