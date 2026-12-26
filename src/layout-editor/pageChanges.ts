import type { AxisPage, Override } from '../page/types'
import { isText, type PageElement } from './document'

/** What can be different about an element, in the order it is told. */
export type ElementChange = 'text' | 'place' | 'size' | 'turn' | 'face' | 'color' | 'spacing' | 'finish' | 'look' | 'hidden' | 'shown'

/** One line of what is different between two versions of a page. */
export type PageChange =
  | { kind: 'added' | 'removed'; element: PageElement }
  | { kind: 'element'; element: PageElement; what: ElementChange[]; /** The type sizes, where both are written down. */ sizes?: [number, number] }
  | { kind: 'field'; field: string; from: unknown; to: unknown }

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Which fields of an element each word stands for; any other field is its look. */
const FIELDS: Record<string, ElementChange> = {
  text: 'text',
  frame: 'place',
  align: 'place',
  anchor: 'place',
  size: 'size',
  face: 'face',
  color: 'color',
  textOver: 'color',
  leading: 'spacing',
  tracking: 'spacing',
  rotate: 'turn',
  finish: 'finish',
}
const ORDER: ElementChange[] = ['text', 'place', 'size', 'turn', 'face', 'color', 'spacing', 'finish', 'look', 'hidden', 'shown']

/** The page's own fields that are told, by name; the rest is bookkeeping. */
export const TOLD_FIELDS = ['canvas', 'palette', 'grid', 'paper', 'effects', 'finish', 'wear', 'fold', 'film', 'timeline', 'sheets'] as const

function elementChanges(before: AxisPage, after: AxisPage, was: PageElement, is: PageElement): ElementChange[] {
  const set = (page: AxisPage) => page.overrides?.[is.id]
  // What is set by hand stands in for the element's own; whether it is locked is no part of the picture.
  const flat = (element: PageElement, own: Override = {}) => ({ ...element, ...own, locked: undefined, hidden: undefined }) as Record<string, unknown>
  const [old, now] = [flat(was, set(before)), flat(is, set(after))]
  const what = new Set([...new Set([...Object.keys(old), ...Object.keys(now)])].filter((key) => !same(old[key], now[key])).map((key) => FIELDS[key] ?? 'look'))
  if (!set(before)?.hidden !== !set(after)?.hidden) what.add(set(after)?.hidden ? 'hidden' : 'shown')
  return ORDER.filter((change) => what.has(change))
}

/** What is different in `after`, found by comparing the two pages: elements first, then the page's own fields. */
export function pageChanges(before: AxisPage, after: AxisPage): PageChange[] {
  const old = new Map(before.elements.map((element) => [element.id, element]))
  const left = new Set(after.elements.map(({ id }) => id))
  const elements = after.elements.flatMap((element): PageChange[] => {
    const was = old.get(element.id)
    if (!was) return [{ kind: 'added', element }]
    const what = elementChanges(before, after, was, element)
    if (!what.length) return []
    const sizes = isText(was) && isText(element) && was.size && element.size && was.size !== element.size ? { sizes: [was.size, element.size] as [number, number] } : {}
    return [{ kind: 'element', element, what, ...sizes }]
  })
  const removed = before.elements.filter(({ id }) => !left.has(id)).map((element): PageChange => ({ kind: 'removed', element }))
  const fields = TOLD_FIELDS.filter((field) => !same(before[field], after[field])).map((field): PageChange => ({ kind: 'field', field, from: before[field], to: after[field] }))
  return [...elements, ...removed, ...fields]
}
