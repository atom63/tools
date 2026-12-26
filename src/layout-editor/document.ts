import type { AxisConfig } from '../config/types'
import type { PageGrid } from '../page/grid'
import { copyTracks, dropInnerTracks, dropLostTracks } from '../page/motion'
import { LAYOUT_TEXTS, type AxisPage, type Frame, type GraphicElement, type Override, type ShapeElement, type SheetElement, type TextElement } from '../page/types'
import { isCjk } from '../tools/layout/typeset'
import { defaultRatio, RATIO_SIZES } from '../tools/ratios'
import { PALETTE_PARAMETER } from '../tools/request'
import type { ToolDefinition, ToolPreset } from '../tools/types'
import { fitFrame } from './frames'

/* The page being edited and what a hand changes in it. Every edit returns a new page; nothing is changed in place. */

export type PageElement = GraphicElement | ShapeElement | TextElement | SheetElement
/** The fields a panel sets on an element; `undefined` takes one out, so the default counts again. */
export type ElementPatch = Partial<Omit<GraphicElement, 'id'>> | Partial<Omit<ShapeElement, 'id'>> | Partial<Omit<TextElement, 'id'>> | Partial<Omit<SheetElement, 'id'>>

export const isText = (element: PageElement): element is TextElement => 'text' in element
export const isShape = (element: PageElement): element is ShapeElement => 'shape' in element
export const isGraphic = (element: PageElement): element is GraphicElement => 'tool' in element
export const isSheet = (element: PageElement): element is SheetElement => 'sheet' in element

export function emptyPage(): AxisPage {
  return { format: 'axis/2', canvas: '4:5', palette: 'studio-white', elements: [] }
}

/** What a tool that sets the page's words says where a preset has no words and the page none to take. */
const ownWords = (tool: ToolDefinition, preset?: ToolPreset) => (Object.values(preset?.inputs ?? {}).some((text) => text.trim()) ? undefined : tool.piece?.alone)

/** A page that shows a tool as its own page does: its first preset over the whole page, in the tool's ratio and the preset's palette. */
export function toolPage(tool: ToolDefinition, { preset: named, seed }: { preset?: string; seed?: number } = {}): AxisPage {
  const preset = tool.presets.find(({ id }) => id === named) ?? tool.presets[0]
  // A preset that names no palette is drawn in the tool's own.
  const palette = preset?.parameters[PALETTE_PARAMETER] ?? tool.parameters.find(({ id }) => id === PALETTE_PARAMETER)?.defaultValue
  const canvas = defaultRatio(tool)
  const under = tool.piece?.under?.(RATIO_SIZES[canvas])
  return {
    ...emptyPage(),
    canvas,
    ...(typeof palette === 'string' && tool.palettes.some(({ id }) => id === palette) ? { palette } : {}),
    ...(under?.overrides ? { overrides: under.overrides } : {}),
    elements: [...(under?.elements ?? []), without({ id: tool.id, tool: tool.id, preset: preset?.id, seed: seed === 1 ? undefined : seed, inputs: ownWords(tool, preset) })],
  }
}

/** A page to start from: a picture and text in frames, as a hand would set them. A turned Latin line is longer than a Chinese one, so it is set smaller. */
export function samplePage(words: { title: string; name: string; body: string }): AxisPage {
  return {
    format: 'axis/2',
    canvas: '4:5',
    palette: 'studio-white',
    elements: [
      { id: 'lamp', tool: 'photo-glyph', preset: 'lamp-tone', frame: { columns: [1, 8], rows: [4, 15] }, align: 'start', anchor: 'end' },
      { id: 'title', text: words.title, face: 'hanSongLight', size: [...words.title].some(isCjk) ? 330 : 210, leading: 1.12, vertical: true, frame: { columns: [7, 12], rows: [1, 10] } },
      { id: 'name', text: words.name, size: 72, leading: 1.05, frame: { columns: [1, 4], rows: [1, 3] } },
      { id: 'body', text: words.body, face: 'hanSongLight', size: 36, leading: 1.6, frame: { columns: [9, 12], rows: [12, 15] }, anchor: 'end' },
    ],
  }
}

/** A name no element has: the stem, then the stem with a number. */
export function freeId(page: AxisPage, stem: string): string {
  const taken = new Set(page.elements.map(({ id }) => id))
  if (!taken.has(stem)) return stem
  let n = 2
  while (taken.has(`${stem}-${n}`)) n += 1
  return `${stem}-${n}`
}

/** The object without its undefined fields. */
export function without<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined)) as T
}

export function addElement(page: AxisPage, element: PageElement): AxisPage {
  return { ...page, elements: [...page.elements, element] }
}

/** The page with shapes on it, behind its text: that is what they are the ground of. */
export function addShapes(page: AxisPage, shapes: ShapeElement[]): AxisPage {
  const first = page.elements.findIndex(isText)
  return { ...page, elements: page.elements.toSpliced(first < 0 ? page.elements.length : first, 0, ...shapes) }
}

/** The sheets that still lie on the page: one goes with the last element that lays it down. */
function keptSheets({ sheets }: AxisPage, elements: PageElement[]): Pick<AxisPage, 'sheets'> {
  if (!sheets) return {}
  const lying = new Set(elements.filter(isSheet).map(({ sheet }) => sheet))
  const kept = Object.entries(sheets).filter(([name]) => lying.has(name))
  return { sheets: kept.length ? Object.fromEntries(kept) : undefined }
}

export function removeElement(page: AxisPage, id: string): AxisPage {
  const overrides = { ...page.overrides }
  delete overrides[id]
  const elements = page.elements.filter((element) => element.id !== id)
  const next = dropLostTracks(withOverrides({ ...page, elements, ...keptSheets(page, elements) }, overrides))
  if (!page.layout) return next
  // The layout forgets it too, so the next run neither replaces nor places what is gone.
  const { picture, made } = page.layout
  const left = { ...next, layout: without({ ...page.layout, picture: picture === id ? undefined : picture, made: made && Object.fromEntries(Object.entries(made).filter(([key]) => key !== id)) }) }
  // Tiles and the ground they lie on go together.
  const other = made?.[id] === 'look' ? Object.entries(made).find(([key, part]) => part === 'look' && key !== id)?.[0] : undefined
  return other ? removeElement(left, other) : left
}

/** What the layout is generated from, after the words of an element it made were changed by hand: the next run keeps the change. */
function rewordLayout(page: AxisPage, id: string, text: string): AxisPage['layout'] {
  const { layout } = page
  const part = layout?.made?.[id]
  const element = page.elements.find((item) => item.id === id)
  if (!layout || !part || part === 'shape' || part === 'rows' || part === 'look' || !element || !isText(element)) return layout
  const old = element.text.trim().split(/\s+/).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const words = new RegExp(old.join('\\s+'), 'i')
  // Some of the small text comes from another field.
  const from = [part, ...LAYOUT_TEXTS].find((key) => words.test(layout[key] ?? ''))
  return from ? { ...layout, [from]: layout[from]!.replace(words, () => text.trim()) } : layout
}

export function patchElement(page: AxisPage, id: string, patch: ElementPatch): AxisPage {
  if ('text' in patch && patch.text && page.layout) return { ...patchElement({ ...page, layout: undefined }, id, patch), layout: rewordLayout(page, id, patch.text) }
  return { ...page, elements: page.elements.map((element) => (element.id === id ? without({ ...element, ...patch } as PageElement) : element)) }
}

function withOverrides(page: AxisPage, overrides: Record<string, Override>): AxisPage {
  const kept = Object.fromEntries(Object.entries(overrides).filter(([, value]) => Object.keys(value).length))
  return without({ ...page, overrides: Object.keys(kept).length ? kept : undefined })
}

export function patchOverride(page: AxisPage, id: string, patch: Override): AxisPage {
  return withOverrides(page, { ...page.overrides, [id]: without({ ...page.overrides?.[id], ...patch }) })
}

/** Puts an element in a frame: in its override when it has one there (it covers the element's own), else on the element. */
export function setFrame(page: AxisPage, id: string, frame: Frame): AxisPage {
  return page.overrides?.[id]?.frame ? patchOverride(page, id, { frame }) : patchElement(page, id, { frame })
}

/** Moves an element one step nearer (1) or farther (-1). */
export function shiftElement(page: AxisPage, id: string, by: 1 | -1): AxisPage {
  const from = page.elements.findIndex((element) => element.id === id)
  const to = from + by
  if (from < 0 || to < 0 || to >= page.elements.length) return page
  const elements = [...page.elements]
  ;[elements[from], elements[to]] = [elements[to], elements[from]]
  return { ...page, elements }
}

/** Moves an element to a place among the elements `within`, counted from the farthest; the others keep their order. */
export function moveElement(page: AxisPage, id: string, to: number, within: string[]): AxisPage {
  const from = within.indexOf(id)
  const place = Math.min(within.length - 1, Math.max(0, to))
  if (from < 0 || from === place) return page
  const order = within.toSpliced(from, 1).toSpliced(place, 0, id)
  const byId = new Map(page.elements.map((element) => [element.id, element]))
  return { ...page, elements: page.elements.map((element) => (within.includes(element.id) ? byId.get(order.shift()!)! : element)) }
}

/** An element in another frame, its words as much larger as the frame is. */
export function scaleElement(page: AxisPage, id: string, frame: Frame, size?: number): AxisPage {
  const next = setFrame(page, id, frame)
  return size === undefined ? next : patchElement(next, id, { size })
}

/** A copy in front of its original, in the same frame and moving the same way; its id is `freeId(page, id)`. */
export function duplicateElement(page: AxisPage, id: string): AxisPage {
  const at = page.elements.findIndex((element) => element.id === id)
  if (at < 0) return page
  const copy = { ...page.elements[at], id: freeId(page, id) }
  const next = copyTracks({ ...page, elements: page.elements.toSpliced(at + 1, 0, copy) }, id, copy.id)
  const override = page.overrides?.[id]
  return override ? patchOverride(next, copy.id, { ...override, locked: undefined }) : next
}

/** The page on another grid: frames that lost their columns or rows are drawn in. */
export function refitFrames(page: AxisPage, grid: PageGrid): AxisPage {
  const elements = page.elements.map((element) => (element.frame ? { ...element, frame: fitFrame(grid, element.frame) } : element))
  const overrides = Object.fromEntries(Object.entries(page.overrides ?? {}).map(([id, value]) => [id, value.frame ? { ...value, frame: fitFrame(grid, value.frame) } : value]))
  return withOverrides({ ...page, elements }, overrides)
}

/** Another picture in the same frame, at the same seed. The photo a hand chose stays, with its crop and mask, when the new tool takes one. */
export function swapGraphic(page: AxisPage, id: string, tool: ToolDefinition, preset: string, photo?: string): AxisPage {
  const element = page.elements.find((item) => item.id === id)
  if (!element || !isGraphic(element)) return page
  const same = element.tool === tool.id
  // The words the page started with were the tool's own, not a hand's, so the preset's take their place.
  const mine = Object.entries(element.inputs ?? {}).filter(([key, value]) => value !== tool.piece?.alone?.[key])
  const kept = same ? Object.fromEntries(mine) : Object.fromEntries(Object.entries(element.inputs ?? {}).filter(([key]) => photo && (key === photo || key.startsWith(`${photo}.`))))
  // The parameters its tracks key are the old tool's.
  return patchElement(same ? page : dropInnerTracks(page, id), id, { tool: tool.id, preset, parameters: undefined, inputs: Object.keys(kept).length ? kept : page.elements.some(isText) ? undefined : ownWords(tool, tool.presets.find((item) => item.id === preset)) })
}

/** A tool's configuration (axis/1) as an element: what it draws, without its timeline, output and canvas. */
export function configElement(page: AxisPage, config: AxisConfig, frame: Frame): GraphicElement {
  const { tool, preset, seed, inputs, parameters } = config
  const drawn = Object.fromEntries(Object.entries(parameters ?? {}).filter(([key]) => !key.startsWith('layout.') && key !== 'post.grain'))
  const given = Object.fromEntries(Object.entries(inputs ?? {}).filter(([key]) => !key.startsWith('layout.') && key !== 'caption'))
  return without({ id: freeId(page, tool), tool, preset, seed, inputs: Object.keys(given).length ? given : undefined, parameters: Object.keys(drawn).length ? drawn : undefined, frame })
}

export interface History {
  past: AxisPage[]
  page: AxisPage
  future: AxisPage[]
  /** What the last edit touched: another edit of the same thing joins it, so a slider drag is one step back. */
  touched?: string
}

const STEPS = 100

export const startHistory = (page: AxisPage): History => ({ past: [], page, future: [] })

export function commit(history: History, page: AxisPage, touched?: string): History {
  if (page === history.page) return history
  if (touched !== undefined && touched === history.touched) return { ...history, page, future: [] }
  return { past: [...history.past, history.page].slice(-STEPS), page, future: [], touched }
}

/** The hand came down again: what it does next is a step of its own. */
export const settle = (history: History): History => (history.touched === undefined ? history : { ...history, touched: undefined })

export function undo({ past, page, future }: History): History {
  const last = past.at(-1)
  return last ? { past: past.slice(0, -1), page: last, future: [page, ...future] } : { past, page, future }
}

/** Back to a page it has been at: what was done since is ahead of it, as after so many steps back. */
export function backTo(history: History, page: AxisPage): History {
  if (!history.past.includes(page)) return commit(history, page)
  let now = history
  while (now.page !== page) now = undo(now)
  return now
}

export function redo({ past, page, future }: History): History {
  const [next, ...rest] = future
  return next ? { past: [...past, page], page: next, future: rest } : { past, page, future }
}
