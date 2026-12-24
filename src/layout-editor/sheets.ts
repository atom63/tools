import { fitFolds, FOLD_AMOUNT, lyingBox } from '../fold/fold'
import { frameRect, pageGrid } from '../page/grid'
import { SHARE } from '../page/render'
import { RATIO_SIZES } from '../tools/ratios'
import { PAGE_FORMAT, SHEET_FIELDS, type AxisPage, type SheetElement, type SheetPage } from '../page/types'
import { addElement, isSheet, setFrame, without, type PageElement } from './document'

/* Folded sheets in the editor: which of them, and which side, is under the hand, and what that makes of an edit. */

export type Side = 'front' | 'back'

/** What the editor is in: the page or, by the element that lays it there, one of its sheets; and the side that is edited. */
export interface Inside {
  element?: string
  side: Side
}

export const OUTSIDE: Inside = { side: 'front' }

/** On the front of the page itself: what lies over a finished page, and what arranges one, is set there. */
export const isFinished = ({ element, side }: Inside) => element === undefined && side === 'front'

/** As the page reads it: anything but the back is the front. */
const sideOfElement = (element: PageElement): Side => (element.side === 'back' ? 'back' : 'front')

/** The elements on one side, back to front. */
export const elementsOn = (page: AxisPage, side: Side) => page.elements.filter((element) => sideOfElement(element) === side)

const lyingSheet = (page: AxisPage, element: string | undefined): SheetElement | undefined => page.elements.filter(isSheet).find(({ id }) => id === element)

/** Where the editor can be on this page: a sheet that is gone, as after an undo, is left. */
export const stillInside = (page: AxisPage, inside: Inside): Inside => (inside.element === undefined || lyingSheet(page, inside.element) ? inside : OUTSIDE)

/** The page as its panels edit it from there: the page itself, or the sheet as a page of its own. */
export function pageInside(page: AxisPage, { element }: Inside): AxisPage {
  const lying = lyingSheet(page, element)
  return lying ? { format: PAGE_FORMAT, ...page.sheets![lying.sheet] } : page
}

/**
 * The page with what was edited there put back. What is new was put on the side in view, and each side keeps together,
 * so that an element moves nearer or farther among those it lies with.
 */
export function withInside(page: AxisPage, { element, side }: Inside, before: AxisPage, after: AxisPage): AxisPage {
  if (after === before) return page
  const known = new Set(before.elements.map(({ id }) => id))
  const placed = side === 'front' ? after.elements : after.elements.map((item) => (known.has(item.id) ? item : { ...item, side }))
  const elements = [...elementsOn({ ...after, elements: placed }, 'front'), ...elementsOn({ ...after, elements: placed }, 'back')]
  const next = { ...after, elements }
  const lying = lyingSheet(page, element)
  if (!lying) return next
  const sheet = Object.fromEntries(SHEET_FIELDS.map((field) => [field, next[field]])) as unknown as SheetPage
  return withSheet(page, lying.sheet, without(sheet))
}

/** How much of the page a sheet covers as it lies, folded this far, in its own px. */
function lyingSize({ canvas = '4:5', fold }: SheetPage) {
  const lines = fold ? fitFolds(fold.lines, RATIO_SIZES[canvas].height) : []
  return lyingBox({ canvas, fold: { lines, amount: fold?.amount ?? FOLD_AMOUNT.value } })
}

/**
 * Changes a sheet where it lies. A frame holds the sheet whole, so one that opens would shrink into it: the frame
 * grows and closes with the sheet instead. The paper keeps its size and its top edge its place, as under a hand.
 */
function withSheet(page: AxisPage, name: string, sheet: SheetPage): AxisPage {
  const [before, after] = [lyingSize(page.sheets![name]), lyingSize(sheet)]
  const next: AxisPage = { ...page, sheets: { ...page.sheets, [name]: sheet } }
  const grid = pageGrid(page.canvas ?? '4:5', page.grid)
  if (!grid || (before.w === after.w && before.h === after.h)) return next
  return page.elements.filter(isSheet).filter((element) => element.sheet === name).reduce<AxisPage>((folded, { id, align = 'center', anchor = 'center', frame: own }) => {
    const { frame: moved, rotate = 0 } = page.overrides?.[id] ?? {}
    const framed = moved ?? own
    const frame = framed ? frameRect(grid, framed) : grid.area
    const wide = frame.w / before.w
    // A frame that was fitted before is rounded: its width says the scale, or a long drag would wear it down.
    const scale = Math.abs(wide * before.h - frame.h) < 0.1 ? wide : Math.min(wide, frame.h / before.h)
    // An element turns about its frame's middle. The middle of the paper's top edge, from there, and where the turn puts it:
    const [sin, cos] = [Math.sin((rotate * Math.PI) / 180), Math.cos((rotate * Math.PI) / 180)]
    const across = (frame.w - before.w * scale) * (SHARE[align] - 0.5)
    const down = (frame.h - before.h * scale) * SHARE[anchor] - frame.h / 2
    const top = { x: frame.x + frame.w / 2 + across * cos - down * sin, y: frame.y + frame.h / 2 + across * sin + down * cos }
    // The new frame is the paper itself, hung from that point.
    const [w, h] = [after.w * scale, after.h * scale]
    const [px, py, pw, ph] = [top.x - (sin * h) / 2 - w / 2, top.y + (cos * h) / 2 - h / 2, w, h].map((value) => Math.round(value * 100) / 100)
    return setFrame(folded, id, { x: px, y: py, w: pw, h: ph })
  }, next)
}

function freeSheet(page: AxisPage): string {
  let n = 1
  while (page.sheets?.[`sheet-${n}`]) n += 1
  return `sheet-${n}`
}

/** A sheet to start from: folded once in the middle of its upper half, with a word its fold cuts and one on its back. */
export function newSheet(words: { front: string; back: string }): SheetPage {
  const [at, depth] = [948, 948]
  const band = { x: 40, w: 1520, h: depth }
  return {
    canvas: '9:16',
    palette: 'studio-white',
    mono: true,
    paper: { kind: 'cotton' },
    fold: { lines: [{ at, depth }] },
    elements: [
      { id: 'front', text: words.front, face: 'italic', size: 620, leading: 1, frame: { ...band, y: 0 }, align: 'center', anchor: 'center' },
      { id: 'back', text: words.back, face: 'hostBold', size: 620, leading: 1, frame: { ...band, y: at }, align: 'center', anchor: 'center', side: 'back' },
    ],
  }
}

/** Lays a new sheet on the page. */
export function addSheet(page: AxisPage, sheet: SheetPage, element: Omit<SheetElement, 'sheet'>): AxisPage {
  const name = freeSheet(page)
  return addElement({ ...page, sheets: { ...page.sheets, [name]: sheet } }, { ...element, sheet: name })
}

/** The other elements that lay the same sheet down: an edit shows on all of them. */
export const sharesSheet = (page: AxisPage, id: string): boolean => {
  const sheet = lyingSheet(page, id)?.sheet
  return page.elements.some((element) => isSheet(element) && element.id !== id && element.sheet === sheet)
}

/** Gives an element a copy of its sheet, so an edit shows on it alone. */
export function ownSheet(page: AxisPage, id: string): AxisPage {
  const lying = lyingSheet(page, id)
  if (!lying) return page
  const name = freeSheet(page)
  return { ...page, sheets: { ...page.sheets, [name]: page.sheets![lying.sheet] }, elements: page.elements.map((element) => (element === lying ? { ...lying, sheet: name } : element)) }
}

/** Changes the sheet an element lays down. */
export function patchSheet(page: AxisPage, id: string, patch: Partial<SheetPage>): AxisPage {
  const lying = lyingSheet(page, id)
  return lying ? withSheet(page, lying.sheet, without({ ...page.sheets![lying.sheet], ...patch })) : page
}

