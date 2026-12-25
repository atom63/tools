import type { Rng } from '../../engine/rng'
import type { ToolOutput } from '../types'
import { fmt } from './draw'

/* Pressed glass: how far each point of a pane throws what is seen through it, and how the light lies on its ribs. */

export const GLASS_KINDS = ['reeds', 'steps', 'waves', 'blocks'] as const
export type GlassKind = (typeof GLASS_KINDS)[number]

export interface GlassSettings {
  kind: GlassKind
  /** The pane, px, and the width of one rib. */
  w: number
  h: number
  rib: number
  /** How strongly a rib bends, 0 to 1. */
  bend: number
  /** The share of the pane, from its left edge, over which the ribs rise out of flat glass. */
  fade: number
}

/** The furthest a rib throws the picture, in ribs, at full strength. */
const THROW = 2.4

/** The furthest any point of the pane is thrown, px. */
export const reachOf = ({ rib, bend }: Pick<GlassSettings, 'rib' | 'bend'>) => Math.max(1, THROW * rib * bend)

/** The most a rib that throws more than the others does. */
const MOST = 1.28

const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value))
const ease = (value: number) => value * value * (3 - 2 * value)

/**
 * The pane as two pictures. `throws` has the way each point is thrown, red across and green down, 128 for not at all and
 * a whole channel for `reachOf`; `shine` is the light and shade on the ribs, black or white with its strength in alpha.
 */
export function glassPlates(settings: GlassSettings, rng: Rng) {
  const { kind, w, h, rib, bend, fade } = settings
  const across = kind !== 'steps'
  const [long, deep] = across ? [w, h] : [h, w]
  // Only waves and blocks change along their ribs; the others are one line drawn out.
  const along = kind === 'waves' ? Math.ceil(h / 2) : kind === 'blocks' ? Math.ceil(h) : fade > 0 && !across ? 96 : 1
  const wide = Math.ceil(long)
  const width = across ? wide : along
  const height = across ? along : wide
  const throws = new Uint8Array(width * height * 4)
  const shine = new Uint8Array(width * height * 4)
  const count = Math.max(1, Math.round(long / rib))
  // No two ribs of a poured pane are alike: each throws a little more or less, and lifts what it shows a little.
  const own = Array.from({ length: count + 4 }, () => ({ more: 0.72 + 0.56 * rng.next(), lift: (rng.next() - 0.5) * 2 }))
  const phase = rng.next() * Math.PI * 2
  const rows = Math.max(1, Math.round(h / rib))

  /** One rib at `u`, -1 to 1 from side to side: a lens turns gently in the middle and hard at its sides. */
  const lens = (u: number) => 0.42 * u + 0.58 * u * u * u
  /** Light from the left: a bright line where the rib faces it, shade where it falls away, a dark seam between two ribs. */
  const lit = (u: number) => {
    const bright = Math.exp(-(((u + 0.52) / 0.2) ** 2)) * 0.62 + Math.exp(-(((u - 0.72) / 0.1) ** 2)) * 0.2
    const shade = Math.exp(-(((u - 0.42) / 0.36) ** 2)) * 0.2 + clamp((Math.abs(u) - 0.86) / 0.14) * 0.55
    return bright - shade
  }

  for (let j = 0; j < along; j += 1) {
    const share = along === 1 ? 0.5 : (j + 0.5) / along
    for (let i = 0; i < wide; i += 1) {
      const at = (i + 0.5) / wide
      let place = at * count
      if (kind === 'waves') place += 0.55 * Math.sin(share * Math.PI * 2 * (deep / long) * 1.6 + phase) + 0.3 * Math.sin(share * Math.PI * 2 * 3.1 + phase * 2 + at * 5)
      const index = Math.floor(place)
      const u = (place - index) * 2 - 1
      const rib = own[(index + own.length * 4) % own.length]
      const rises = fade > 0 ? ease(clamp((across ? at : share) / fade)) : 1
      let x = lens(u) * rib.more
      let y = kind === 'blocks' ? 0 : rib.lift * 0.16
      let glow = lit(u)
      if (kind === 'blocks') {
        const row = share * rows
        const v = (row - Math.floor(row)) * 2 - 1
        x = lens(u)
        y = lens(v)
        glow = lit(u) * 0.6 + lit(v) * 0.6
      }
      const pixel = (across ? j * width + i : i * width + j) * 4
      const [dx, dy] = across ? [x, y] : [y, x]
      throws[pixel] = Math.round(127.5 + 127 * clamp(-dx * rises / MOST, -1, 1))
      throws[pixel + 1] = Math.round(127.5 + 127 * clamp(-dy * rises / MOST, -1, 1))
      throws[pixel + 2] = 128
      throws[pixel + 3] = 255
      const strength = clamp(Math.abs(glow) * rises * (0.25 + 0.5 * bend))
      const tone = glow > 0 ? 255 : 0
      shine[pixel] = shine[pixel + 1] = shine[pixel + 2] = tone
      shine[pixel + 3] = Math.round(255 * strength)
    }
  }
  return { throws: { width, height, data: throws }, shine: { width, height, data: shine } }
}

type Bend = NonNullable<NonNullable<ToolOutput['backdrop']>['bend']>

/**
 * The filter that throws a drawing the way a pane does, in the pane's own px: frost first, then the ribs, so their edges
 * stay sharp. What is filtered has to reach past the pane, or its sides would show nothing.
 */
export function bendFilter(id: string, { href, x, y, w, h, by }: Bend, blur: number): string {
  const wide = by + 3 * blur + 2
  const box = (more: number) => `x="${fmt(x - more)}" y="${fmt(y - more)}" width="${fmt(w + 2 * more)}" height="${fmt(h + 2 * more)}"`
  return `<filter id="${id}" filterUnits="userSpaceOnUse" ${box(wide)} color-interpolation-filters="sRGB">${blur > 0.05 ? `<feGaussianBlur stdDeviation="${fmt(blur)}" result="soft" />` : '<feOffset dx="0" dy="0" result="soft" />'}<feImage ${box(0)} preserveAspectRatio="none" href="${href}" result="throws" /><feDisplacementMap in="soft" in2="throws" scale="${fmt(2 * by)}" xChannelSelector="R" yChannelSelector="G" /></filter>`
}
