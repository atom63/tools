import { MAX_SEED } from '../tools/seed'
import { isPageSample, type PageSample } from './pageSamples'
import { isPageId } from './keptPages'

/**
 * The studio's addresses. The router keeps them in the hash (`#/layout?page=<id>`), so the
 * static deploy needs no rewrites; links build them here rather than by hand.
 */
export const HOME_HREF = '#/'
/** The tool index when home is the local workspace's folder. */
export const TOOLS_INDEX_HREF = '#/tools-index'
/** The graphics a page can start from: a place of its own on a phone, the last part of home on a wider window. */
export const GRAPHICS_HREF = '#/graphics'
/** The layout editor: a page of pictures and text. */
export const LAYOUT_HREF = '#/layout'

/** The finished posters, to look at again and to start from. */
export const LIBRARY_HREF = '#/library'

/** One of the library's posters, large. */
export function posterHref(poster: string) {
  return `${LIBRARY_HREF}?poster=${encodeURIComponent(poster)}`
}

export type LibrarySearch = { set?: string; q?: string; poster?: string }

/** `?poster=<set>/<poster>` shows a poster large; `&set=<id>` and `&q=<words>` are the posters it stands among. */
export function validateLibrarySearch(search: Record<string, unknown>): LibrarySearch {
  const matching = (value: unknown, form: RegExp) => (typeof value === 'string' && form.test(value) ? value : undefined)
  const set = matching(search.set, ELEMENT)
  const poster = matching(search.poster, /^[a-z0-9-]+\/[a-z0-9-]+$/)
  // Words that are a number come out of the address as one.
  const q = search.q === undefined ? '' : String(search.q).slice(0, 80)
  return { ...(set ? { set } : {}), ...(q ? { q } : {}), ...(poster ? { poster } : {}) }
}

/** One page of the layout editor, maybe with an element chosen. A page not kept yet is a new one. */
export function pageHref(page: string, select?: string) {
  return `${LAYOUT_HREF}?page=${page}${select ? `&select=${select}` : ''}`
}

/** A new page with a tool's picture on it. */
export function newPageHref(toolId: string) {
  return `${LAYOUT_HREF}?tool=${toolId}`
}

/** A new page with one of a tool's pictures on it, by preset and seed. */
export function toolPictureHref(toolId: string, { seed, preset }: { seed?: number; preset?: string } = {}) {
  return `${newPageHref(toolId)}${preset ? `&preset=${preset}` : ''}${seed && seed !== 1 ? `&seed=${seed}` : ''}`
}

/** A new page that starts as a sample. */
export function samplePageHref(sample: PageSample) {
  return `${LAYOUT_HREF}?sample=${sample}`
}

/** A configuration in the local workspace, by its path in the folder. */
export function workHref(path: string) {
  return `#/work?path=${encodeURIComponent(path)}`
}

export type WorkSearch = { path?: string }

export function validateWorkSearch(search: Record<string, unknown>): WorkSearch {
  return typeof search.path === 'string' && search.path.endsWith('.axis.json') ? { path: search.path } : {}
}

/** A tool's own page, which only the local workspace has; elsewhere the address opens a new page with the tool's picture. */
export function toolHref(toolId: string, seed?: number) {
  return `#/tools/${toolId}${seed && seed !== 1 ? `?seed=${seed}` : ''}`
}

/**
 * Addresses from before the router (`#tools/<id>`, `#posters`, `#index`) in the router's form,
 * so shared links and bookmarks keep working. Undefined when the hash is already current.
 */
export function upgradeLegacyHash(hash: string): string | undefined {
  if (!hash || hash === '#' || hash.startsWith('#/')) return undefined
  const rest = hash.slice(1)
  return rest === 'index' ? '/' : `/${rest}`
}

export type ToolSearch = { seed?: number; v?: string; preset?: string }

/**
 * `?seed=<n>` opens a tool at a seed; anything that is not a whole seed from 1 to MAX_SEED is dropped.
 * `&v=<token>` is a retired share link's picture: kept only so the tool can say the link no longer carries it.
 * `&preset=<id>` opens the tool on one of its presets (a retired procedure's link lands on the one that matches it).
 */
export function validateToolSearch(search: Record<string, unknown>): ToolSearch {
  const seed = Number(search.seed)
  const v = typeof search.v === 'string' && /^[A-Za-z0-9_-]+$/.test(search.v) ? search.v : undefined
  const preset = typeof search.preset === 'string' && /^[a-z0-9-]+$/.test(search.preset) ? search.preset : undefined
  return { ...(Number.isInteger(seed) && seed >= 1 && seed <= MAX_SEED ? { seed } : {}), ...(v ? { v } : {}), ...(preset ? { preset } : {}) }
}

export type LayoutSearch = { page?: string; tool?: string; seed?: number; preset?: string; sample?: PageSample; select?: string }

const ELEMENT = /^[a-z][a-z0-9-]*$/

/**
 * `?page=<id>` names the page; without it the editor opens the one changed last. `&tool=<id>` is the tool a page
 * that is not kept yet starts with, `&seed=<n>` and `&preset=<id>` which of its pictures (or `&sample=<id>` the sample), and `&select=<id>` an element to choose.
 */
export function validateLayoutSearch(search: Record<string, unknown>): LayoutSearch {
  const named = (value: unknown) => (typeof value === 'string' && ELEMENT.test(value) ? value : undefined)
  const { page, sample } = search
  const tool = named(search.tool)
  const select = named(search.select)
  const { seed, preset } = validateToolSearch(search)
  return { ...(isPageId(page) ? { page } : {}), ...(tool ? { tool, ...(seed ? { seed } : {}), ...(preset ? { preset } : {}) } : {}), ...(isPageSample(sample) ? { sample } : {}), ...(select ? { select } : {}) }
}
