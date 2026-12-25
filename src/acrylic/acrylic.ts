import type { Box } from '../finish/finish'
import { LIGHT } from '../surface/surface'

/*
 * A shape as a piece of acrylic (plexiglass) that lies over the page, or stands off it. What is under it shows through,
 * softened where the sheet is frosted; what is in front of it in the list is printed on it and stays sharp. Its colour is the
 * shape's own. Lengths are for a page 1200 units across its short side, like the paper's.
 */

/** Which edge of a sheet that leans touches the page; `none` lies parallel to it. */
export const TOUCHES = ['none', 'top', 'right', 'bottom', 'left'] as const
export type Touch = (typeof TOUCHES)[number]

export const ACRYLIC = {
  /** How matt it is: clear at 0, sandblasted at 1. */
  frost: { min: 0, max: 1, step: 0.05 },
  /** How far it stands off the page, at its far edge where it leans. Frost blurs what is further away more. */
  gap: { min: 0, max: 2, step: 0.05 },
  /** How much of the shape's colour is in it. */
  tint: { min: 0, max: 1, step: 0.05 },
  thick: { min: 0, max: 2, step: 0.05 },
  scratches: { min: 0, max: 2, step: 0.05 },
  /** Fingerprints, wipes and dust. */
  prints: { min: 0, max: 2, step: 0.05 },
  /** How bright the room is that it mirrors. */
  shine: { min: 0, max: 2, step: 0.05 },
  seed: { min: 1, max: 9999, step: 1 },
} as const
export type AcrylicNumber = keyof typeof ACRYLIC
export const ACRYLIC_NUMBERS = Object.keys(ACRYLIC) as AcrylicNumber[]
type AcrylicFields = Record<AcrylicNumber, number> & { touch: Touch }

const NEW: AcrylicFields = { frost: 0, gap: 0.3, tint: 0, thick: 1, scratches: 0.3, prints: 0.2, shine: 1, seed: 1, touch: 'none' }

/** The sheets to start from: a kind only says what the numbers start at. */
export const ACRYLICS = {
  clear: NEW,
  frosted: { ...NEW, frost: 0.7, gap: 0.5, scratches: 0.25, prints: 0.3 },
  leaning: { ...NEW, frost: 1, gap: 1.6, scratches: 0.2, prints: 0.2, touch: 'bottom' },
  tinted: { ...NEW, tint: 0.85, scratches: 0.35, prints: 0.3 },
  scratched: { ...NEW, frost: 0.05, scratches: 1.5, prints: 0.5 },
  handled: { ...NEW, scratches: 0.4, prints: 1.5 },
} as const satisfies Record<string, AcrylicFields>
export type AcrylicKind = keyof typeof ACRYLICS
export const ACRYLIC_KINDS = Object.keys(ACRYLICS) as AcrylicKind[]
export type Acrylic = { kind: AcrylicKind } & AcrylicFields

export const acrylicDefaults = (kind: AcrylicKind): Acrylic => ({ kind, ...ACRYLICS[kind] })

/** How strongly a drawing without pixels (an SVG, or a browser without WebGL) shows a sheet: its shape in its colour. */
export const FLAT_SHOWS = 0.3

/** One sheet of a page at one moment. */
export interface AcrylicPlate {
  acrylic: Acrylic
  /** Its colour, #rrggbb. */
  colour: string
  /** Its outline in red on black, the size of the page. */
  outline: string
  /** What is printed on it, on a clear ground. */
  over?: string
  /** The box it takes before it is turned, canvas px, and what it is turned (radians) and scaled by about its middle. */
  box: Box
  turn: number
  zoom: number
}

const PLATES = ['acrylic', 'acrylic-2']
export const acrylicPlate = ({ seed }: Acrylic) => PLATES[(seed - 1) % PLATES.length]

const TOWARDS: Record<Touch, number[]> = { none: [0, 0], top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] }

export function acrylicUniforms({ acrylic, colour, over, box, turn, zoom }: AcrylicPlate, page: { width: number; height: number }, light: number): Record<string, number[]> {
  const { frost, gap, tint, thick, scratches, prints, shine, seed, touch } = acrylic
  return {
    uPage: [page.width, page.height],
    uHow: [frost, gap, thick, shine],
    uWorn: [scratches, prints, seed],
    uTint: [...[1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16) / 255), tint],
    uBox: [box.x + box.w / 2, box.y + box.h / 2, (box.w / 2) * zoom, (box.h / 2) * zoom],
    uTurn: [turn, zoom],
    uPrinted: [over ? 1 : 0, 0],
    uTouch: TOWARDS[touch],
    uLight: [LIGHT, light],
    uTurned: [Math.floor((seed - 1) / PLATES.length) % 2, box.w > box.h ? 1 : 0],
  }
}
