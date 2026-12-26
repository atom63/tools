import { tools } from '../tools'
import { isGraphic, isShape, isSheet, isText, type PageElement } from './document'
import { photoHolder } from './photo'
import type { AxisPage, PageGridSettings } from '../page/types'

/*
 * The order a poster is made in, as the phone shows it: the paper's size, the grid, words and pictures, what it is
 * printed on, how, what is laid over it, and what is stuck on last. Then it can move. What is chosen has tools of its own.
 */

export const STEPS = ['canvas', 'grid', 'layout', 'paper', 'print', 'stack', 'extras', 'motion'] as const
export type Step = (typeof STEPS)[number]

/** What opens for the page, step by step. */
export const STEP_TOOLS = {
  canvas: ['ratio', 'palettes'],
  grid: ['grid', 'margin', 'bleed'],
  layout: ['text', 'photos', 'graphics', 'generate'],
  paper: ['paper', 'wear', 'fold'],
  print: ['sheetFinish', 'effects', 'separation'],
  stack: ['acrylic', 'cards', 'sheets'],
  extras: ['stickers', 'film'],
  motion: ['enter', 'sweep', 'order', 'curve', 'length', 'still'],
} as const satisfies Record<Step, readonly string[]>

/** What a grid is set by, in the groups a phone opens one at a time. */
export const GRID_PARTS = {
  grid: ['columns', 'rows', 'gutter'],
  margin: ['margin'],
  bleed: ['bleed'],
} as const satisfies Record<string, readonly (keyof PageGridSettings)[]>
export type GridPart = keyof typeof GRID_PARTS

/** What is done with one tap and opens nothing. */
export const ACTS = ['enter', 'sweep', 'still'] as const satisfies readonly (typeof STEP_TOOLS.motion)[number][]
export type Act = (typeof ACTS)[number]
export const isAct = (tool: PageTool): tool is Act => ACTS.some((act) => act === tool)

/** The steps that stay when something is chosen: they are about all that is on the page. */
export const staysAt = (step: Step) => step === 'grid' || step === 'motion'

/** What opens for the chosen element. */
export const ELEMENT_TOOLS = ['words', 'look', 'photos', 'graphics', 'acrylic', 'finish', 'motion'] as const

export type PageTool = (typeof STEP_TOOLS)[Step][number]
export type ElementTool = (typeof ELEMENT_TOOLS)[number]
export type PhoneTool = PageTool | ElementTool | 'layers'

/** Cards, tracing paper and glass, which lie on the page as further sheets. */
export const CARD_TOOLS = ['cut-card', 'overlay-sheet', 'ribbed-glass'] as const
/** What is stuck on when the poster is done. */
export const STICKER_TOOLS = ['tape', 'sticker', 'object'] as const

const among = (list: readonly string[], id: string) => list.includes(id)

/** The step an element belongs to. */
export function stepOf(element: PageElement): Step {
  if (isSheet(element) || (isShape(element) && element.acrylic)) return 'stack'
  if (isGraphic(element)) return among(CARD_TOOLS, element.tool) ? 'stack' : among(STICKER_TOOLS, element.tool) ? 'extras' : 'layout'
  return 'layout'
}

/** What can be set on an element, the most wanted first; how it moves is that in the step for it, and the last elsewhere. */
export function toolsFor(element: PageElement, page: Pick<AxisPage, 'elements'>, step?: Step): ElementTool[] {
  const own = ownTools(element, page)
  return step === 'motion' ? ['motion', ...own] : [...own, 'motion']
}

function ownTools(element: PageElement, page: Pick<AxisPage, 'elements'>): ElementTool[] {
  if (isText(element)) return ['words', 'look', 'finish']
  if (isSheet(element)) return ['look']
  if (isShape(element)) return element.acrylic ? ['acrylic', 'look'] : ['look', 'acrylic', 'finish']
  // Only a tool that takes a photo, or shows the one under it, has a photo to change.
  return [...(photoHolder(page, element.id) ? (['photos'] as const) : []), 'look', ...(tools.some(({ id }) => id === element.tool) ? (['graphics'] as const) : []), 'finish']
}

/** The tool that stays open when something else is chosen: the same one, or for new words the one they are typed in. */
export function toolAfter(tool: PhoneTool, element: PageElement | undefined, page: Pick<AxisPage, 'elements'>): PhoneTool | undefined {
  if (tool === 'layers') return tool
  if (!element) return undefined
  const own = toolsFor(element, page)
  const next = tool === 'text' ? 'words' : tool
  return own.find((id) => id === next)
}
