import { openAndClose, writeTimeline } from '../page/motion'
import type { AxisPage, TextElement } from '../page/types'
import { emptyTimeline } from '../tools/timeline'

export interface FoldedWords {
  /** The headline, three Chinese characters, and the line under it: each is cut by a fold. */
  title: string
  latin: string
  /** Large, inside the two pleats. */
  dates: string
  time: string
  /** Small, around the dates. */
  kind: string
  programme: string
  line: string
  more: string
  /** Small, at the foot. */
  place: string
  when: string
}

const MARGIN = 64
const WIDE = 1600 - 2 * MARGIN
/** The two folds: each runs through the middle of a line of the headline. */
const FOLDS = [{ at: 292, depth: 292 }, { at: 1300, depth: 190 }]

/** A poster whose headline is whole only when it is closed, with the date and the time inside its pleats. */
export function foldedPage(words: FoldedWords): AxisPage {
  const band = (middle: number, half = 200) => ({ x: MARGIN, y: middle - half, w: WIDE, h: 2 * half })
  const inside = ({ at, depth }: (typeof FOLDS)[number]) => band(at + depth)
  const small = { face: 'grotesk', size: 32, leading: 1.4 } as const
  const column = MARGIN + WIDE / 2 + 16
  const note = (id: string, text: string, x: number, y: number, rest: Partial<TextElement> = {}): TextElement => ({ id, text, ...small, frame: { x, y, w: WIDE / 2 - 16, h: 90 }, ...rest })
  return {
    format: 'axis/2',
    canvas: '4:5',
    palette: 'studio-white',
    elements: [
      { id: 'title', text: words.title, face: 'hanSans', size: 497, leading: 1, frame: band(FOLDS[0].at, 292), anchor: 'center', split: true },
      { id: 'latin', text: words.latin, face: 'hostMedium', size: 340, leading: 1, frame: band(FOLDS[1].at), anchor: 'center', split: true },
      { id: 'dates', text: words.dates, face: 'hostMedium', size: 364, leading: 1, frame: inside(FOLDS[0]), anchor: 'center' },
      { id: 'time', text: words.time, face: 'hostMedium', size: 320, leading: 1, frame: inside(FOLDS[1]), align: 'center', anchor: 'center' },
      note('kind', words.kind, MARGIN, 320),
      note('programme', words.programme, column, 320),
      note('line', words.line, MARGIN, 764),
      note('more', words.more, column, 764),
      note('place', words.place, MARGIN, 2000 - MARGIN - 90, { anchor: 'end' }),
      note('when', words.when, column, 2000 - MARGIN - 90, { anchor: 'end', align: 'end' }),
    ],
    fold: { lines: FOLDS, amount: 1 },
    timeline: writeTimeline(openAndClose(emptyTimeline())),
  }
}
