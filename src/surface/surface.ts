/*
 * What happened to a finished sheet, and what lies over it. `wear` is handling: folds, grime, rubbed ink, scratches
 * and the light that shows them. It is part of the sheet, so it comes after the paper and folds with it. `film` is a clear
 * plastic over the whole page, drawn last: the page under it keeps its size and its place. Both lie still while the
 * page moves, and their lengths are for a page 1200 units across its short side, like the paper's.
 */

/** The films. The shader knows them by their place here. */
export const FILM_KINDS = ['crumpled', 'sleeve', 'pulled', 'scuffed'] as const
export type FilmKind = (typeof FILM_KINDS)[number]

export const WEAR = {
  /** Grime, stains, dust and fingerprints. */
  dirt: { min: 0, max: 2, step: 0.05, value: 1 },
  /** Ink rubbed off, scratches and chipped edges. */
  wear: { min: 0, max: 2, step: 0.05, value: 1 },
  /** How much the light glances off where the surface is still smooth. */
  sheen: { min: 0, max: 1, step: 0.05, value: 0.75 },
  /** Another number is another sheet. */
  seed: { min: 1, max: 9999, step: 1, value: 1 },
} as const
export type WearValues = Record<keyof typeof WEAR, number>

export const FILM = {
  /** How creased it is. */
  amount: { min: 0, max: 2, step: 0.05, value: 1 },
  /** How bright the light on it is. */
  shine: { min: 0, max: 2, step: 0.05, value: 1 },
  seed: { min: 1, max: 9999, step: 1, value: 1 },
} as const
export type FilmValues = Record<keyof typeof FILM, number> & { kind: FilmKind }

const defaults = <K extends string>(ranges: Record<K, { value: number }>) => Object.fromEntries(Object.entries<{ value: number }>(ranges).map(([name, { value }]) => [name, value])) as Record<K, number>
export const wearDefaults = (): WearValues => defaults(WEAR)
export const filmDefaults = (kind: FilmKind): FilmValues => ({ kind, ...defaults(FILM) })

/** Where the light comes from on every sheet, radians: the upper left. Tape and stickers are lit from there too. */
export const LIGHT = 3.9

type Size = { width: number; height: number }

const WEAR_PLATES = ['wear', 'wear-2']
export const wearPlate = ({ seed }: WearValues) => WEAR_PLATES[(seed - 1) % WEAR_PLATES.length]

export const wearUniforms = ({ dirt, wear, sheen, seed }: WearValues, page: Size): Record<string, number[]> => ({
  uPage: [page.width, page.height],
  uWear: [dirt, wear, seed],
  uLight: [sheen, LIGHT],
  uTurned: [Math.floor((seed - 1) / WEAR_PLATES.length) % 2, page.width > page.height ? 1 : 0],
})

/** The plates of each film, made in Blender (scripts/materials), and how they are laid: a sleeve's edges are the page's, the others are cut from a larger sheet. */
const FILM_PLATES: Record<FilmKind, { plates: string[]; fits?: true }> = {
  crumpled: { plates: ['film-crumpled', 'film-crumpled-2'] },
  sleeve: { plates: ['film-sleeve'], fits: true },
  pulled: { plates: ['film-pulled', 'film-pulled-2'] },
  scuffed: { plates: ['film-scuffed'] },
}
/** Width over height of a film plate. */
const PLATE_RATIO = 0.8

/** The plate a film is drawn with. */
export const filmPlate = ({ kind, seed }: FilmValues) => FILM_PLATES[kind].plates[(seed - 1) % FILM_PLATES[kind].plates.length]

/** A number from 0 to 1 that a seed always gives. */
const drawn = (seed: number, salt: number) => (Math.imul(seed * 7919 + salt * 104729, 2654435761) >>> 0) / 4294967296

export function filmUniforms({ kind, amount, shine, seed }: FilmValues, page: Size): Record<string, number[]> {
  const { plates, fits } = FILM_PLATES[kind]
  // Every plate comes the way it was made first, then turned half round, then from other parts of it.
  const round = Math.floor((seed - 1) / plates.length)
  // Every plate stands; over a wide page it lies on its side, which leaves the light where it was.
  const wide = page.width > page.height
  const ratio = wide ? page.height / page.width : page.width / page.height
  const near = fits ? 1 : 1 + 0.3 * (round > 1 ? drawn(seed, 1) : 0)
  const [w, h] = fits ? [1, 1] : ratio > PLATE_RATIO ? [1 / near, PLATE_RATIO / ratio / near] : [ratio / PLATE_RATIO / near, 1 / near]
  const at = round > 1 ? [drawn(seed, 2), drawn(seed, 3)] : [0.5, 0.5]
  return {
    uPage: [page.width, page.height],
    uFilm: [amount, shine],
    uTaken: [(1 - w) * at[0], (1 - h) * at[1], w, h],
    uTurned: [round % 2, wide ? 1 : 0],
  }
}
