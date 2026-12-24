import { frameRect } from './grid'
import type { AxisPage, ResolvedPage } from './types'

/*
 * What one version of a page changed in another, said as a person would say it: this element moved, these
 * words are others. An agent reads it to see what a hand did to the version it made.
 */

/** One thing that changed. `element` is missing for the page itself; `from` or `to` is missing where there was nothing. */
export interface PageChange {
  element?: string
  /** `added`, `removed`, `moved` (px right and down), `resized` (px wider and higher), `order` (its place, from the back), or the field that changed. */
  what: string
  from?: unknown
  to?: unknown
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const same = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b))
/** Key order says nothing in a page file. */
const sorted = (value: unknown): unknown =>
  Array.isArray(value) ? value.map(sorted) : isObject(value) ? Object.fromEntries(Object.keys(value).sort().filter((key) => value[key] !== undefined).map((key) => [key, sorted(value[key])])) : value

/** What tells the items of a list apart: an element's id, what a track moves, when a key stands. */
const NAMES = ['id', 'target', 't']
/** A list of named things as an object by those names; undefined for any other list. */
function byName(list: unknown): Record<string, unknown> | undefined {
  if (!Array.isArray(list) || !list.length || !list.every(isObject)) return undefined
  const name = NAMES.find((key) => list.every((item) => item[key] !== undefined) && new Set(list.map((item) => item[key])).size === list.length)
  return name ? Object.fromEntries(list.map((item) => [`[${String(item[name])}]`, item])) : undefined
}

/** The fields that differ, down to the innermost one that is not an object or a list of named things. */
export function fields(from: unknown, to: unknown, path = ''): PageChange[] {
  if (same(from, to)) return []
  const [before, after] = [byName(from), byName(to)]
  if (before && after) {
    const inside = [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap((name) => fields(before[name], after[name], `${path}${name}`))
    // Nothing inside differs: the same things in another order.
    if (inside.length) return inside
  }
  // Any other list, or an object that came or went, is one change.
  if (!isObject(from) || !isObject(to)) return [{ what: path, ...(from === undefined ? {} : { from }), ...(to === undefined ? {} : { to }) }]
  return [...new Set([...Object.keys(from), ...Object.keys(to)])].flatMap((key) => fields(from[key], to[key], path ? `${path}.${key}` : key))
}

const round = (value: number) => Math.round(value * 10) / 10

/** The box an element's frame gives it; undefined for one without a frame. */
function rectOf(page: ResolvedPage, id: string) {
  const frame = page.overrides[id]?.frame ?? page.elements.find((element) => element.id === id)?.frame
  return frame && frameRect(page.grid, frame)
}

/** The ids both lists have that are out of the order they were in: the fewest that explain the new one. */
function reordered(from: string[], to: string[]): string[] {
  const at = to.filter((id) => from.includes(id)).map((id) => ({ id, was: from.indexOf(id) }))
  // Longest run of elements still in their old order; the others are the ones that were moved.
  const best = at.map(() => ({ length: 1, before: -1 }))
  for (let i = 0; i < at.length; i += 1) for (let j = 0; j < i; j += 1) if (at[j].was < at[i].was && best[j].length + 1 > best[i].length) best[i] = { length: best[j].length + 1, before: j }
  const kept = new Set<string>()
  let last = best.reduce((top, item, i) => (top < 0 || item.length > best[top].length ? i : top), -1)
  while (last >= 0) {
    kept.add(at[last].id)
    last = best[last].before
  }
  return at.map(({ id }) => id).filter((id) => !kept.has(id))
}

/** Everything `to` has that `from` has not. Both are given as written and as resolved. */
export function diffPages(from: { page: AxisPage; resolved: ResolvedPage }, to: { page: AxisPage; resolved: ResolvedPage }): PageChange[] {
  const { elements: before, overrides: handBefore = {}, photos: photosBefore, layout: madeBefore, ...restBefore } = from.page
  const { elements: after, overrides: handAfter = {}, photos: photosAfter, layout: madeAfter, ...restAfter } = to.page
  const changes = fields(restBefore, restAfter)
  // Which elements a generated layout made is bookkeeping; its words and its pick are not.
  changes.push(...fields({ ...madeBefore, made: undefined }, { ...madeAfter, made: undefined }, 'layout'))
  for (const name of new Set([...Object.keys(photosBefore ?? {}), ...Object.keys(photosAfter ?? {})]))
    if (photosBefore?.[name] !== photosAfter?.[name]) changes.push({ what: `photos.${name}`, ...(photosBefore?.[name] ? { from: 'a photo' } : {}), ...(photosAfter?.[name] ? { to: photosBefore?.[name] ? 'another photo' : 'a photo' } : {}) })

  for (const { id, ...element } of before) if (!after.some((item) => item.id === id)) changes.push({ element: id, what: 'removed', from: element })
  for (const { id, ...element } of after) {
    const was = before.find((item) => item.id === id)
    if (!was) {
      changes.push({ element: id, what: 'added', to: { ...element, ...(handAfter[id] ? { overrides: handAfter[id] } : {}) } })
      continue
    }
    const one = (all: object, hand: object | undefined) => ({ ...all, ...hand, frame: undefined, id: undefined })
    changes.push(...fields(one(was, handBefore[id]), one(element, handAfter[id])).map((change) => ({ element: id, ...change })))
    const [a, b] = [rectOf(from.resolved, id), rectOf(to.resolved, id)]
    if (!a || !b) {
      if (a || b) changes.push({ element: id, what: 'frame', ...(a ? { from: a } : {}), ...(b ? { to: b } : {}) })
      continue
    }
    const [by, more] = [[round(b.x - a.x), round(b.y - a.y)], [round(b.w - a.w), round(b.h - a.h)]]
    if (by.some(Boolean)) changes.push({ element: id, what: 'moved', from: [round(a.x), round(a.y)], to: [round(b.x), round(b.y)] })
    if (more.some(Boolean)) changes.push({ element: id, what: 'resized', from: [round(a.w), round(a.h)], to: [round(b.w), round(b.h)] })
  }
  const [orderBefore, orderAfter] = [before.map(({ id }) => id), after.map(({ id }) => id)]
  for (const id of reordered(orderBefore, orderAfter)) changes.push({ element: id, what: 'order', from: orderBefore.indexOf(id) + 1, to: orderAfter.indexOf(id) + 1 })
  return changes
}

const LONG = 120
const cut = (text: string, start = 0) => `${start ? '…' : ''}${text.slice(start, start + LONG)}${text.length > start + LONG ? '…' : ''}`
const written = (value: unknown) => cut(JSON.stringify(value))
/** Two values as text; long ones from just before the place where they part. */
function both(from: unknown, to: unknown): [string, string] {
  const [a, b] = [JSON.stringify(from), JSON.stringify(to)]
  if (a.length <= LONG && b.length <= LONG) return [a, b]
  let part = 0
  while (part < a.length && a[part] === b[part]) part += 1
  const start = part > LONG / 2 ? part - 20 : 0
  return [cut(a, start), cut(b, start)]
}

/** A change as one line. */
export function changeText({ element, what, from, to }: PageChange): string {
  const line = () => {
    if (what === 'removed') return 'removed'
    if (what === 'added') return `added ${written(to)}`
    if (what === 'moved') {
      const [x, y] = [0, 1].map((i) => round((to as number[])[i] - (from as number[])[i]))
      return `moved ${[x && `${Math.abs(x)} px ${x > 0 ? 'right' : 'left'}`, y && `${Math.abs(y)} px ${y > 0 ? 'down' : 'up'}`].filter(Boolean).join(', ')}`
    }
    if (what === 'resized') return `frame ${(from as number[]).join(' x ')} px, now ${(to as number[]).join(' x ')} px`
    if (what === 'order') return `is ${to} from the back, was ${from}`
    if (from === undefined) return `${what} set to ${written(to)}`
    if (to === undefined) return `${what} taken off (was ${written(from)})`
    const share = typeof from === 'number' && typeof to === 'number' && from > 0 && what === 'size' ? ` (${to > from ? '+' : ''}${Math.round((to / from - 1) * 100)}%)` : ''
    const [was, now] = both(from, to)
    return `${what} ${was}, now ${now}${share}`
  }
  return `${element ?? 'page'}: ${line()}`
}
