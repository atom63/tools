import { frameRect, type PageGrid, type Rect } from '../page/grid'
import type { AxisPage, GraphicElement, LayoutLook, ResolvedPage, ShapeElement } from '../page/types'
import { cropKey } from '../tools/image/crop'
import { RATIO_IDS, RATIO_SIZES } from '../tools/ratios'
import { freeId } from './document'
import type { Pixels } from './generate'

/*
 * What Generate can lay over an arrangement: a pane of ribbed glass, the picture as tiles, or construction lines.
 * Each takes a finished page and gives it back with one element more, which the next run replaces like the words.
 */

interface Made {
  page: AxisPage
  grid: PageGrid
  size: { width: number; height: number }
  /** The picture that was placed with the words. */
  picture?: string
  /** Where the picture's ink stands if the arrangement went round it and left it alone. */
  stood?: Rect
  /** Such a picture is turned, and tiles are not. */
  turned?: boolean
  /** Which arrangement this is, from 0: neighbours differ in more than the words' places. */
  index: number
}

const GLASS = 'ribbed-glass'
/** Type from this size on, px, can be read through ribs. */
const READS = 220

/** More of a title than this under the glass, and it is no longer read there; without a picture the ribs are gentler. */
const UNDER = { picture: 0.25, title: 0.6 }

const areaIn = (a: Rect, b: Rect) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
const share = (of: Rect, by: Rect) => areaIn(of, by) / Math.max(1, of.w * of.h)

const add = (page: AxisPage, elements: AxisPage['elements'], ...ids: string[]): AxisPage => ({ ...page, elements, layout: { ...page.layout, made: { ...page.layout?.made, ...Object.fromEntries(ids.map((id) => [id, 'look' as const])) } } })

/** A pane from one edge of the page to somewhere in the picture, or in the title where there is none. Small type lies on it. */
function glass({ page, grid, size: { width, height }, picture, stood, index }: Made): AxisPage | undefined {
  const rects = new Map(page.elements.flatMap((element) => (element.frame ? [[element.id, frameRect(grid, element.frame)] as const] : [])))
  const made = page.layout?.made ?? {}
  // Type that changes colour where it crosses the title loses that under glass, so there the title stays on top.
  const crossing = page.elements.some((element) => 'text' in element && !!made[element.id] && !!element.textOver)
  const large = crossing ? [] : page.elements.filter((element) => made[element.id] === 'title' && 'text' in element && !element.outline && (element.size ?? 0) >= READS)
  const small = page.elements.filter((element) => made[element.id] && made[element.id] !== 'shape' && !large.includes(element))
  const main = picture ? (stood ?? rects.get(picture)) : undefined
  const across = main ? [main] : large.flatMap(({ id }) => rects.get(id) ?? [])
  if (!across.length) return undefined
  const [left, top] = [Math.min(...across.map(({ x }) => x)), Math.min(...across.map(({ y }) => y))]
  const [right, bottom] = [Math.max(...across.map(({ x, w }) => x + w)), Math.max(...across.map(({ y, h }) => y + h))]
  const panes = [0.35, 0.45, 0.55, 0.65].flatMap((at) => {
    const [x, y] = [Math.round(left + (right - left) * at), Math.round(top + (bottom - top) * at)]
    return [
      { side: 0, level: false, cut: x, frame: { x, y: 0, w: width - x, h: height } },
      { side: 1, level: false, cut: x, frame: { x: 0, y: 0, w: x, h: height } },
      { side: 2, level: true, cut: y, frame: { x: 0, y, w: width, h: height - y } },
    ]
  })
  const cost = ({ side, level, cut, frame }: (typeof panes)[number]) => {
    const covers = (frame.w * frame.h) / (width * height)
    // The edge of the pane does not run through a line of small type.
    const through = small.filter(({ id }) => {
      const rect = rects.get(id)
      return rect && made[id] !== 'rows' && (level ? cut > rect.y - 12 && cut < rect.y + rect.h + 12 : cut > rect.x - 12 && cut < rect.x + rect.w + 12)
    }).length
    // A title that runs from the clear part into the glass reads best.
    const crossed = large.some(({ id }) => rects.has(id) && Math.abs(share(rects.get(id)!, frame) - UNDER[main ? 'picture' : 'title'] / 1.5) < 0.13)
    return Math.abs(covers - 0.5) * 6 + through + (crossed ? 0 : 0.5) + (side === index % 3 ? 0 : 0.6)
  }
  const pane = panes.filter(({ frame }) => frame.w >= width * 0.25 && frame.h >= height * 0.25).sort((a, b) => cost(a) - cost(b))[0]
  if (!pane) return undefined
  const id = freeId(page, 'look')
  // What the user laid there to be read or seen as it is: text, a chart, a sticker.
  const own = page.elements.filter((element) => !made[element.id] && element.id !== picture && ('text' in element || 'sheet' in element || ('tool' in element && !!element.frame)))
  const over = new Set([...own.map((element) => element.id), ...small.map((element) => element.id), ...large.filter((one) => rects.has(one.id) && share(rects.get(one.id)!, pane.frame) > UNDER[main ? 'picture' : 'title']).map((element) => element.id)])
  // What lay over the picture and the title still lies over them, and over the glass.
  const last = page.elements.findLastIndex((element) => element.id === picture || (large.includes(element) && !over.has(element.id)))
  const under = page.elements.filter((element, i) => i <= last && !over.has(element.id))
  const element: GraphicElement = { id, tool: GLASS, parameters: { 'glass.kind': pane.level ? 'steps' : 'reeds', 'glass.rib': 56, 'glass.bend': main ? 0.36 : 0.24 }, frame: pane.frame }
  return add(page, [...under, element, ...page.elements.filter((one) => !under.includes(one))], id)
}

/** An even cut, a crowd of one figure, and uneven tiles, in turn. */
const CUTS = [
  { 'tiles.cut': 'even', 'tiles.columns': 4, 'tiles.change': 0.35, 'tiles.gap': 6 },
  { 'tiles.cut': 'repeat', 'tiles.columns': 3, 'tiles.change': 0.35, 'tiles.gap': 0 },
  { 'tiles.cut': 'uneven', 'tiles.columns': 4, 'tiles.change': 0.45, 'tiles.gap': 6 },
]

/** The picture's photo as printed tiles over the whole of its frame, which hide the picture itself. */
function tiles({ page, picture, stood, turned, index }: Made, resolved: ResolvedPage): AxisPage | undefined {
  const at = page.elements.findIndex(({ id }) => id === picture)
  const placed = page.elements[at]?.frame
  const frame = stood ?? (placed && 'w' in placed ? placed : undefined)
  const photo = photoOf(resolved, picture)
  if (!photo || !frame || turned) return undefined
  const long = (ratio: number) => Math.abs(Math.log(ratio / (frame.w / frame.h)))
  const canvas = [...RATIO_IDS].sort((a, b) => long(RATIO_SIZES[a].width / RATIO_SIZES[a].height) - long(RATIO_SIZES[b].width / RATIO_SIZES[b].height))[0]
  const id = freeId(page, 'look')
  const element: GraphicElement = { id, tool: 'photo-tiles', inputs: photo, parameters: CUTS[index % CUTS.length], frame, fit: 'cover', canvas }
  // The tiles leave the ground between their ink open: a sheet in the ground's colour hides the picture under them.
  const { x, y, w, h } = frame
  const sheet: ShapeElement = { id: freeId({ ...page, elements: [...page.elements, element] }, 'look'), shape: [{ d: `M${x} ${y}h${w}v${h}h${-w}z`, fill: 'background' }] }
  return add(page, page.elements.toSpliced(at + 1, 0, sheet, element), id, sheet.id)
}

/** The photo a picture is made from, with its crop. */
function photoOf(page: ResolvedPage, picture?: string): GraphicElement['inputs'] | undefined {
  const element = page.elements.find(({ id }) => id === picture)
  if (element?.kind !== 'graphic' || !element.config.images.subject) return undefined
  const crop = cropKey('subject')
  const cut = element.config.texts[crop]
  return { subject: element.config.images.subject, ...(cut ? { [crop]: cut } : {}) }
}

/** Lines worked out from the largest elements; they stop short of small type by themselves. */
function lines({ page, size: { width, height }, picture, index }: Made): AxisPage {
  const id = freeId(page, 'look')
  const styles = picture ? ['measure', 'edges', 'rays'] : ['edges', 'measure']
  const style = styles[index % styles.length]
  const element: GraphicElement = { id, tool: 'construction', parameters: { 'lines.style': style, 'lines.count': style === 'rays' ? 3 : 4, 'lines.reach': style === 'measure' ? 0.35 : 1 }, frame: { x: 0, y: 0, w: width, h: height } }
  return add(page, [...page.elements, element], id)
}

/** The page with its look, or undefined where it has nothing to lay it on. */
export function withLook(look: LayoutLook, made: Made, resolved: ResolvedPage): AxisPage | undefined {
  if (look === 'glass') return glass(made)
  return look === 'tiles' ? tiles(made, resolved) : lines(made)
}

/** In a picture this small the tiles are specks. */
export function specks({ elements }: AxisPage, { width, height }: Made['size']) {
  const frame = elements.find((element) => 'tool' in element && element.tool === 'photo-tiles')?.frame
  return !!frame && 'w' in frame && frame.w * frame.h < 0.06 * width * height
}

/** Tiles fill the box of the picture they are laid over, so the words are kept clear of all of it. */
export function solid(pixels: Pixels, ink: { l: number; t: number; r: number; b: number }): Pixels {
  const { width, height, background } = pixels
  const data = new Uint8ClampedArray(width * height * 4)
  const ground = [1, 3, 5].map((i) => parseInt(background.slice(i, i + 2), 16))
  for (let i = 0; i < width * height; i += 1) {
    const [x, y] = [i % width, Math.floor(i / width)]
    const inside = x >= ink.l && x < ink.r && y >= ink.t && y < ink.b
    data.set([...ground.map((value) => (inside ? 255 - (value > 127 ? 255 : 0) : value)), 255], i * 4)
  }
  return { ...pixels, data }
}
