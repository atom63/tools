import type { ShapeElement } from '../page/types'

/*
 * The shapes the library offers, drawn in a box of 1000 or so and set in a frame. Those made of straight sides or
 * bands are drawn out to their frame, as in layout software; a round one keeps its proportions.
 */

export const SHAPE_IDS = ['circle', 'half', 'ring', 'block', 'pill', 'triangle', 'arch', 'stairs', 'hills', 'wave', 'sunset', 'umbrella'] as const
export type ShapeId = (typeof SHAPE_IDS)[number]

const crest = (x: number) => `C${x + 91} 0 ${x + 159} 120 ${x + 250} 120S${x + 409} 0 ${x + 500} 0`

export const SHAPE_STYLES: Record<ShapeId, Pick<ShapeElement, 'shape' | 'fit'>> = {
  circle: { shape: [{ d: 'M0 500A500 500 0 1 1 1000 500A500 500 0 1 1 0 500Z' }] },
  half: { shape: [{ d: 'M0 500A500 500 0 0 1 1000 500Z' }] },
  ring: { shape: [{ d: 'M0 500A500 500 0 1 1 1000 500A500 500 0 1 1 0 500ZM220 500A280 280 0 1 0 780 500A280 280 0 1 0 220 500Z', evenodd: true }] },
  block: { shape: [{ d: 'M0 0H1000V1000H0Z' }], fit: 'stretch' },
  pill: { shape: [{ d: 'M200 0H800A200 200 0 0 1 800 400H200A200 200 0 0 1 200 0Z' }] },
  triangle: { shape: [{ d: 'M500 0L1000 1000H0Z' }], fit: 'stretch' },
  arch: { shape: [{ d: 'M0 1200V400A400 400 0 0 1 800 400V1200Z' }], fit: 'stretch' },
  stairs: { shape: [{ d: 'M0 1000V800H200V600H400V400H600V200H800V0H1000V1000Z' }], fit: 'stretch' },
  hills: { shape: [{ d: 'M0 800L250 300L400 600L650 0L1000 800Z' }], fit: 'stretch' },
  wave: { shape: [{ d: `M0 0${crest(0)}${crest(500)}V1000H0Z` }], fit: 'stretch' },
  sunset: { shape: [{ d: 'M0 500A500 500 0 0 1 1000 500ZM20 530H980V580H20ZM105 610H895V657H105ZM200 690H800V734H200ZM260 770H740V810H260Z' }] },
  umbrella: {
    shape: [
      { d: 'M0 500A500 500 0 0 1 1000 500A125 55 0 0 0 750 500A125 55 0 0 0 500 500A125 55 0 0 0 250 500A125 55 0 0 0 0 500Z' },
      { d: 'M500 446V900A50 50 0 0 1 400 900', stroke: 'ink', width: 19, round: true },
    ],
  },
}

/** The library shape an element was made from, by its id: `stairs-2` is one of the stairs. */
export function shapeStyleOf(id: string): ShapeId | undefined {
  const stem = id.replace(/-\d+$/, '')
  return SHAPE_IDS.find((item) => item === stem)
}
