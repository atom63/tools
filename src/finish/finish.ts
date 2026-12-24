import { LIGHT } from '../surface/surface'

/*
 * Print finishes: what a printer adds after the ink. An element takes one (hot foil, holographic foil, metallic
 * ink, spot varnish, blind embossing, or white ink under it), and the whole sheet takes one (metallic board, holographic board, a
 * holographic film over the print). A finish is drawn from a plate, as a printer asks for it: white where it goes.
 * Lengths are for a page 1200 units across its short side, like the paper's.
 */

/** The foils and metallic inks, linear light. */
const TINT_COLOURS = {
  gold: [1, 0.7, 0.24],
  silver: [0.93, 0.95, 0.98],
  rose: [1, 0.62, 0.47],
  red: [0.95, 0.09, 0.1],
  blue: [0.1, 0.32, 0.95],
  black: [0.13, 0.13, 0.145],
} as const
export type Tint = keyof typeof TINT_COLOURS
export const TINTS = Object.keys(TINT_COLOURS) as Tint[]

/** The holographic patterns. The shader knows them by their place here. */
export const PATTERNS = ['rainbow', 'pillars', 'shards', 'cats-eye', 'sand', 'lens'] as const
export type Pattern = (typeof PATTERNS)[number]

/** What a finish can say beside its kind. `relief` is how far it stands out of the sheet; below 0 it is pressed in. */
export interface FinishFields {
  tint?: Tint
  pattern?: Pattern
  relief?: number
}

/** The finishes of an element, each with the fields it has and what they start at. */
export const FINISHES = {
  foil: { tint: 'gold', relief: -0.3 },
  holo: { tint: 'silver', pattern: 'pillars', relief: -0.2 },
  ink: { tint: 'silver' },
  uv: { relief: 0 },
  emboss: { relief: 0.5 },
  white: {},
} as const satisfies Record<string, FinishFields>
export type FinishKind = keyof typeof FINISHES
export type Finish = { kind: FinishKind } & FinishFields

/** The finishes of the whole sheet: a board the print lies on, or a clear film over the print. */
export const SHEET_FINISHES = {
  board: { tint: 'silver' },
  'holo-board': { tint: 'silver', pattern: 'cats-eye' },
  'holo-film': { pattern: 'shards' },
} as const satisfies Record<string, FinishFields>
export type SheetFinishKind = keyof typeof SHEET_FINISHES
export type SheetFinish = { kind: SheetFinishKind } & FinishFields

/** Varnish only ever stands on the sheet. */
export const reliefRange = (kind: FinishKind) => ({ min: kind === 'uv' ? 0 : -1, max: 1, step: 0.05 })

/** Where the light stands, from one side to the other. 0 is where every sheet is lit from. */
export const LIGHT_AT = { min: -1, max: 1, step: 0.01, value: 0 } as const

export const finishDefaults = (kind: FinishKind): Finish => ({ kind, ...FINISHES[kind] })
export const sheetFinishDefaults = (kind: SheetFinishKind): SheetFinish => ({ kind, ...SHEET_FINISHES[kind] })

/** Embossing is blind: the press shapes the sheet and no ink is printed there. */
export const isBlind = (finish?: Finish) => finish?.kind === 'emboss'

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** One finish of a page at one moment, with its plate: a drawing in black, and in one of red, green and blue where the finish goes. */
export interface FinishPlate {
  finish: Finish
  svg: string
  channel: 0 | 1 | 2
  /** What it covers, canvas px. */
  box: Box
}

const KINDS = { foil: 1, holo: 2, uv: 3, emboss: 4, ink: 5, white: 0, board: 1, 'holo-board': 2, 'holo-film': 6 } as const

/** Heights of the crisp, the soft, the wide and the widest edge, units. */
function reliefOf(kind: FinishKind | SheetFinishKind, relief = 0): number[] {
  if (kind === 'uv') return [0.5 + 0.5 * relief, 9 * relief, 9 * relief, 14 * relief]
  if (kind === 'emboss') return [3.6 * relief, 10 * relief, 0, 0]
  if (relief > 0) return [Math.min(1.2, 8 * relief), 9 * relief, 8.5 * relief, 0]
  return [Math.max(-2, 5.3 * relief), 6 * Math.min(0, relief + 0.3), 0, 0]
}

/** How smooth the metal is: a board is brushed by the mill, foil is a mirror. */
const ROUGH: Partial<Record<FinishKind | SheetFinishKind, number>> = { foil: 0.012, uv: 0.004, board: 0.075 }

export interface FinishScene {
  page: { width: number; height: number }
  /** Where the light stands, -1 to 1. */
  light: number
  /** How rough the paper is, 0 to 1. */
  tooth: number
  /** The page's ripple and its bulge, which bend the print and so the plate that has to register with it. */
  bend: Record<'uRipple' | 'uBulge' | 'uJelly' | 'uBreath', number[]>
}

/** What the shader is given. `plate` is absent where nothing on the sheet is spared. */
export function finishUniforms(finish: Finish | SheetFinish, { page, light, tooth, bend }: FinishScene, plate?: Pick<FinishPlate, 'channel' | 'box'>): Record<string, number[]> {
  const { kind, tint = 'silver', pattern = 'rainbow', relief } = finish
  const whole = kind in SHEET_FINISHES
  const { x, y, w, h } = (!whole && plate?.box) || { x: 0, y: 0, w: page.width, h: page.height }
  return {
    uPage: [page.width, page.height],
    uWhat: [KINDS[kind], PATTERNS.indexOf(pattern), whole ? 1 : 0, plate?.channel ?? -1],
    uTint: [...TINT_COLOURS[tint]],
    uRelief: reliefOf(kind, relief),
    uFeel: [whole ? 0.06 : kind === 'foil' || kind === 'emboss' || kind === 'ink' ? tooth : tooth * 0.3, ROUGH[kind] ?? 0],
    // It crosses the sheet in a shallow arc.
    uTilt: [0.34 * light, 0.1 * light - 0.08 * light * light],
    uLight: [Math.cos(LIGHT), Math.sin(LIGHT)],
    uCentre: [x + w / 2, y + h / 2, Math.max(1, Math.min(w, h) / 2), 0],
    ...bend,
  }
}
