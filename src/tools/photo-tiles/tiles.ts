import type { Rng } from '../../engine/rng'
import type { RasterImage } from '../image/raster'

/* A photo cut into a grid of tiles: which of them stay where the photo has them, and what the others show. */

/** What a changed tile shows: a detail of the photo, larger; the photo there in the other colours; or one flat colour. */
export type Look = 'close' | 'negative' | 'second' | 'flat'

/** How the photo is cut: into even cells, into cells of unequal width and height, or into those with the whole photo again in each. */
export const TILE_CUTS = ['even', 'uneven', 'repeat'] as const
export type TileCut = (typeof TILE_CUTS)[number]

/**
 * Where the columns (or rows) of a grid stand: from where, and how long. Together with their gaps they fill the length.
 * `uneven` is how far their lengths differ, 0 for not at all; at 1 the longest may be five times the shortest.
 */
export function tracks(count: number, length: number, gap: number, uneven: number, rng: Rng): { at: number; long: number }[] {
  const shares = Array.from({ length: count }, () => {
    const draw = rng.next()
    return 1 + uneven * (2 * draw * draw - 0.5)
  })
  const all = shares.reduce((sum, share) => sum + share, 0)
  const room = length - gap * (count - 1)
  let at = 0
  return shares.map((share) => {
    const long = (room * share) / all
    const track = { at, long }
    at += long + gap
    return track
  })
}

export interface Tile {
  column: number
  row: number
  /** Cells it takes across and down. */
  span: number
  look: Look
  /** For a detail: its middle, as shares of the photo, and how much larger than in place. */
  at?: [number, number]
  zoom?: number
}

/** The cells of the longer side for square tiles. */
export const rowsFor = (columns: number, width: number, height: number) => Math.max(1, Math.round((columns * height) / width))

const SIDE = 12

/** The places of a photo with the most in them, best first: where the light changes most from one pixel to the next. */
export function details(photo: RasterImage): [number, number][] {
  const found: { at: [number, number]; much: number }[] = []
  for (let j = 1; j < SIDE - 1; j += 1) for (let i = 1; i < SIDE - 1; i += 1) found.push({ at: [(i + 0.5) / SIDE, (j + 0.5) / SIDE], much: detailIn(photo, i / SIDE, j / SIDE, 1 / SIDE, 1 / SIDE) })
  return found.sort((a, b) => b.much - a.much || a.at[1] - b.at[1] || a.at[0] - b.at[0]).slice(0, 24).map(({ at }) => at)
}

/** How much there is to see in a part of a photo, its box as shares of the photo: how far the light changes from one pixel to the next. */
export function detailIn(photo: RasterImage, x: number, y: number, w: number, h: number): number {
  const { width, height, data } = photo
  const light = (x: number, y: number) => {
    const i = (y * width + x) * 4
    return (0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2]) * (data[i + 3] / 255)
  }
  const [x0, x1] = [Math.max(0, Math.floor(x * width)), Math.min(width, Math.floor((x + w) * width)) - 1]
  const [y0, y1] = [Math.max(0, Math.floor(y * height)), Math.min(height, Math.floor((y + h) * height)) - 1]
  let sum = 0
  let count = 0
  const step = Math.max(1, Math.floor((x1 - x0) / 24))
  for (let j = y0; j < y1; j += step) for (let i = x0; i < x1; i += step) {
    const here = light(i, j)
    sum += Math.abs(here - light(i + 1, j)) + Math.abs(here - light(i, j + 1))
    count += 1
  }
  return count ? sum / count : 0
}

/**
 * The changed tiles, about `change` of all the cells. Every cell draws its numbers whether it changes or not, so more
 * change adds tiles and leaves the ones that are there as they were. Cells with nothing in them (`bare`, 0 to 1) go first.
 */
export function changedTiles(columns: number, rows: number, change: number, places: [number, number][], rng: Rng, bare: (column: number, row: number) => number = () => 0): Tile[] {
  const cells = Array.from({ length: columns * rows }, (_, index) => ({ column: index % columns, row: Math.floor(index / columns), rank: rng.next() - 0.7 * bare(index % columns, Math.floor(index / columns)), look: rng.next(), place: rng.next(), zoom: rng.next(), wide: rng.next() }))
  const order = [...cells].sort((a, b) => a.rank - b.rank)
  const most = Math.round(cells.length * change)
  const taken = new Set<number>()
  const key = (column: number, row: number) => row * columns + column
  const tiles: Tile[] = []
  let flats = 0
  for (const { column, row, look, place, zoom, wide } of order) {
    if (taken.size >= most) break
    if (taken.has(key(column, row))) continue
    const block = [key(column, row), key(column + 1, row), key(column, row + 1), key(column + 1, row + 1)]
    const large = wide < 0.3 && columns > 3 && column + 1 < columns && row + 1 < rows && taken.size + 4 <= most && block.every((cell) => !taken.has(cell))
    // Two changed tiles of one colour side by side read as one.
    const beside = tiles.filter((tile) => tile.column <= column + 1 && tile.column + tile.span >= column && tile.row <= row + 1 && tile.row + tile.span >= row).map((tile) => tile.look)
    const wanted: Look[] = look < 0.4 ? ['close', 'second', 'negative'] : look < 0.66 ? ['second', 'close', 'negative'] : look < 0.88 ? ['negative', 'close', 'second'] : ['flat', 'close', 'second']
    const chosen = large ? 'close' : (wanted.find((item) => !beside.includes(item) && (item !== 'flat' || flats < Math.max(1, cells.length / 12))) ?? wanted[1])
    if (chosen === 'flat') flats += 1
    for (const cell of large ? block : block.slice(0, 1)) taken.add(cell)
    tiles.push({ column, row, span: large ? 2 : 1, look: chosen, ...(chosen === 'close' && places.length ? { at: places[Math.floor(place * places.length)], zoom: 1.6 + 1.6 * zoom } : {}) })
  }
  return tiles
}
