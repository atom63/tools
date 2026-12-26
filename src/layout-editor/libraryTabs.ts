import type { ToolDefinition } from '../tools/types'
import { laysType } from './typedConfig'

export const LIBRARY_TABS = ['pages', 'graphics', 'text', 'photos', 'arrange', 'palettes', 'effects', 'paper', 'layers'] as const
/** What a sheet on the page, and the back of any, has of them: the rest is about the finished page. */
export const INNER_TABS: readonly LibraryTab[] = LIBRARY_TABS.filter((tab) => tab !== 'pages' && tab !== 'effects')
/** What is set on the whole page: in the studio at its foot, not in the library. */
export const PAGE_PARTS = ['palettes', 'paper', 'effects'] as const satisfies readonly LibraryTab[]
export const isPagePart = (tab: LibraryTab) => (PAGE_PARTS as readonly LibraryTab[]).includes(tab)
export type LibraryTab = (typeof LIBRARY_TABS)[number]

/** How many things a section of the library shows before "All": one row. */
export const FIRST = 3

/** The presets about a tool's picture, without those about its type layout: a page sets its own text. */
export const picturePresets = (tool: ToolDefinition) => tool.presets.filter(({ parameters }) => !laysType(parameters))
