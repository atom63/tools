import type { AxisConfig } from '../config/types'
import { keptPage, latestPage, newPageId, writePage, type KeptPage } from '../lib/keptPages'
import { pageGrid } from '../page/grid'
import { resolvePage } from '../page/resolve'
import type { AxisPage } from '../page/types'
import { tools } from '../tools'
import { startOf } from '../tools/catalog'
import { RATIO_SIZES, ratioForSize, type RatioId } from '../tools/ratios'
import { PALETTE_PARAMETER } from '../tools/request'
import type { ToolDefinition } from '../tools/types'
import { carryOver, type Carried } from './carryOver'
import { addElement, configElement, emptyPage, isGraphic, isSheet, isText, toolPage, without } from './document'
import { photoRef } from './photo'

/** A page file's content, or undefined when it cannot be drawn. */
export function readPage(raw: unknown): AxisPage | undefined {
  return 'elements' in resolvePage(raw, tools) ? (raw as AxisPage) : undefined
}

/** What a kept page holds, read once per record. */
const contents = new WeakMap<KeptPage, AxisPage | false>()

export function pageContent(kept: KeptPage): AxisPage | undefined {
  let content = contents.get(kept)
  if (content === undefined) {
    content = readPage(kept.page) ?? false
    contents.set(kept, content)
  }
  return content || undefined
}

/** The page an address opens: the kept one, else what a new one starts with. */
export function startPage(id: string, fresh: AxisPage = emptyPage()): AxisPage {
  const kept = keptPage(id)
  return (kept && pageContent(kept)) ?? fresh
}

/** What a new page that names a tool starts with: the picture it starts from, or one of its presets, and at a seed when they are named. */
export function startWithTool(toolId: string | undefined, picture: { preset?: string; seed?: number } = {}): AxisPage | undefined {
  const tool = tools.find((item) => item.id === toolId)
  if (!tool || picture.preset) return tool && toolPage(tool, picture)
  const { preset, inputs } = startOf(tool)
  const page = toolPage(tool, { ...picture, preset: preset?.id })
  if (!inputs) return page
  const put = Object.fromEntries(Object.entries(inputs).map(([id, value]) => [id, value.startsWith('sample:') ? photoRef(value) : value]))
  return { ...page, elements: page.elements.map((element) => (isGraphic(element) ? { ...element, inputs: { ...element.inputs, ...put } } : element)) }
}

/** A page that is a tool's configuration, in its own ratio and palette and moving as it did; undefined when it cannot be drawn. */
export function configPage(config: AxisConfig, carried?: Carried): AxisPage | undefined {
  const tool = tools.find(({ id }) => id === config.tool)
  const start = tool && toolPage(tool)
  if (!start) return undefined
  const palette = config.parameters?.[PALETTE_PARAMETER]
  const canvas = ratioForSize(config.canvas) ?? start.canvas
  const under = canvas && tool.piece?.under?.(RATIO_SIZES[canvas])
  const page: AxisPage = { ...start, canvas, ...(typeof palette === 'string' ? { palette } : {}), overrides: undefined, elements: [], ...under }
  const placed = placeConfig(page, config)
  // Over the whole page, as the tool's own page shows it.
  if (!placed) return undefined
  const whole = { ...placed.page, elements: placed.page.elements.map((element) => (element.id === placed.id ? without({ ...element, frame: undefined }) : element)) }
  return carried ? carryOver(whole, placed.id, carried) : whole
}

/** Keeps a page as it is now. False when the browser would not. */
export function savePage(id: string, page: AxisPage): boolean {
  const { name, made } = keptPage(id) ?? {}
  const at = Date.now()
  return writePage(id, { ...(name ? { name } : {}), made: made ?? at, at, page })
}

/** Names a page; an empty name gives it back the one it has by itself. */
export function namePage(id: string, name: string, page: AxisPage): boolean {
  const { made, at } = keptPage(id) ?? {}
  const now = Date.now()
  return writePage(id, { ...(name.trim() ? { name: name.trim() } : {}), made: made ?? now, at: at ?? now, page })
}

/** Keeps a page beside the others and gives its id; undefined when the browser would not keep it. */
export function addPage(page: AxisPage, name?: string): string | undefined {
  const id = newPageId()
  const now = Date.now()
  return writePage(id, { ...(name ? { name } : {}), made: now, at: now, page }) ? id : undefined
}

/** The page's name from what is on it: its largest words, else its first picture's tool. Undefined for an empty page. */
export function ownName(page: AxisPage, toolName: (tool: ToolDefinition) => string): string | undefined {
  const texts = page.elements.filter(isText)
  const largest = texts.reduce<(typeof texts)[number] | undefined>((most, text) => (most && (most.size ?? 0) >= (text.size ?? 0) ? most : text), undefined)
  // An arranged title may stand on the page in several pieces.
  const made = page.layout?.made ?? {}
  const title = largest && made[largest.id] === 'title' ? texts.filter(({ id }) => made[id] === 'title') : largest ? [largest] : []
  // A line break between two Han characters is no space.
  const words = title.map(({ text }) => text).join('\n').replace(/(?<=\p{Script=Han})\s+(?=\p{Script=Han})/gu, '').replace(/\s+/g, ' ').trim()
  if (words) return words
  for (const element of page.elements.filter(isSheet)) {
    const sheet = page.sheets?.[element.sheet]
    const said = sheet && ownName({ ...page, sheets: undefined, layout: undefined, elements: sheet.elements }, toolName)
    if (said) return said
  }
  const pictures = page.elements.filter(isGraphic).map((element) => ({ element, tool: tools.find(({ id }) => id === element.tool) }))
  // A page opened from a tool that needs something under it is that tool's, not that of what is under it.
  const tool = (pictures.find((one) => one.tool?.piece?.under && !one.element.frame) ?? pictures[0])?.tool
  return tool && toolName(tool)
}

/** Puts a tool's picture on the page changed last, over what is there; the editor opens with it. */
export function placeOnLatestPage(config: AxisConfig, ratio: RatioId): { page: string; element: string } | undefined {
  const id = latestPage()?.id ?? newPageId()
  const placed = placeConfig(startPage(id), config, ratio)
  return placed && savePage(id, placed.page) ? { page: id, element: placed.id } : undefined
}

/** A page with a tool's configuration on it as an element across its whole grid, in the picture's own ratio; undefined when it cannot be drawn. */
export function placeConfig(page: AxisPage, config: AxisConfig, ratio?: RatioId): { page: AxisPage; id: string } | undefined {
  const grid = pageGrid(page.canvas ?? '4:5', page.grid)
  if (!grid) return undefined
  const element = { ...configElement(page, config, { columns: [1, grid.columns], rows: [1, grid.rows] }), ...(ratio ? { canvas: ratio } : {}) }
  const next = readPage(addElement(page, element))
  return next && { page: next, id: element.id }
}
