/*
 * How text comes and goes in pieces: which piece moves (`by`), what each one does (`move`), in which order they
 * start, and how far one is along when the next starts. Every piece travels on the page's own curve.
 */

export const LETTER_MOVES = ['rise', 'stretch', 'turn', 'pop', 'slide', 'spread', 'scatter', 'type', 'fade', 'lift', 'blur', 'scramble'] as const
export type LetterMove = (typeof LETTER_MOVES)[number]
export const LETTER_UNITS = ['char', 'word', 'line'] as const
export type LetterUnit = (typeof LETTER_UNITS)[number]
export const LETTER_ORDERS = ['start', 'end', 'center', 'random'] as const
export type LetterOrder = (typeof LETTER_ORDERS)[number]

export interface LetterStyle {
  move: LetterMove
  by: LetterUnit
  order: LetterOrder
  /** When the next piece starts, as a share of one piece's own time: 0 all together, 1 one after another. */
  stagger: number
}

export type Way = 'in' | 'out'

const USUAL: Record<LetterMove, Omit<LetterStyle, 'move'>> = {
  rise: { by: 'char', order: 'start', stagger: 0.3 },
  stretch: { by: 'char', order: 'start', stagger: 0.25 },
  turn: { by: 'char', order: 'start', stagger: 0.3 },
  pop: { by: 'char', order: 'start', stagger: 0.35 },
  slide: { by: 'line', order: 'start', stagger: 0.25 },
  spread: { by: 'char', order: 'center', stagger: 0 },
  scatter: { by: 'char', order: 'random', stagger: 0.1 },
  type: { by: 'char', order: 'start', stagger: 1 },
  fade: { by: 'char', order: 'start', stagger: 0.4 },
  lift: { by: 'word', order: 'start', stagger: 0.25 },
  blur: { by: 'word', order: 'start', stagger: 0.3 },
  scramble: { by: 'char', order: 'start', stagger: 0.15 },
}

/** A move as it usually goes. Typed text is taken back from its end. */
export const letterStyle = (move: LetterMove, way: Way): LetterStyle => ({ move, ...USUAL[move], ...(move === 'type' && way === 'out' ? { order: 'end' } : {}) })

/** The ways text comes and goes that web pages use most, ready to press. The last word on speed is the page's curve and the move's length. */
export const LETTER_PRESETS = {
  mask: { move: 'rise', by: 'line', order: 'start', stagger: 0.15 },
  lift: letterStyle('lift', 'in'),
  blur: letterStyle('blur', 'in'),
  pop: letterStyle('pop', 'in'),
  type: letterStyle('type', 'in'),
  scramble: letterStyle('scramble', 'in'),
} as const satisfies Record<string, LetterStyle>
export type LetterPreset = keyof typeof LETTER_PRESETS
export const LETTER_PRESET_IDS = Object.keys(LETTER_PRESETS) as LetterPreset[]
export const presetStyle = (preset: LetterPreset, way: Way): LetterStyle => (preset === 'type' ? letterStyle('type', way) : LETTER_PRESETS[preset])
/** The preset a style is; none once a hand has changed it. */
export const presetOf = (style: LetterStyle, way: Way) =>
  LETTER_PRESET_IDS.find((id) => (['move', 'by', 'order', 'stagger'] as const).every((key) => presetStyle(id, way)[key] === style[key]))

/** A repeatable number from 0 to below 1 for a piece. */
export function scatterOf(index: number, salt: number) {
  const x = Math.sin((index + 1) * 127.1 + salt * 311.7) * 43758.5453
  return x - Math.floor(x)
}

/** Each piece's place in the order, from 0; pieces that start together share one. */
export function turnsIn(order: LetterOrder, count: number): number[] {
  const all = Array.from({ length: count }, (_, i) => i)
  if (order === 'end') return all.map((i) => count - 1 - i)
  if (order === 'center') return all.map((i) => Math.floor(Math.abs(i - (count - 1) / 2)))
  if (order === 'random') {
    const drawn = [...all].sort((a, b) => scatterOf(a, 7) - scatterOf(b, 7))
    return all.map((i) => drawn.indexOf(i))
  }
  return all
}

/** How far along its own way a piece is, 0 to 1, when the whole move is at `x`. The first starts at 0 and the last ends at 1. */
export function alongOf(turn: number, last: number, stagger: number, x: number) {
  const long = 1 / (1 + stagger * last)
  return Math.min(1, Math.max(0, (x - turn * stagger * long) / long))
}
