import { changeText, diffPages, fields } from '../../src/page/diff'
import { resolvePage } from '../../src/page/resolve'
import type { AxisPage, TextElement } from '../../src/page/types'
import { tools } from '../../src/tools'
import { assert, fc, holds, type Property } from './harness'

const texts = fc.uniqueArray(fc.record({ id: fc.constantFrom('a', 'b', 'c', 'd', 'e'), text: fc.constantFrom('One', '灯', 'Two words'), size: fc.integer({ min: 20, max: 400 }), x: fc.integer({ min: 0, max: 900 }), y: fc.integer({ min: 0, max: 1500 }) }), { selector: ({ id }) => id, minLength: 1, maxLength: 5 }).map((list) => list.map(({ x, y, ...text }): TextElement => ({ ...text, frame: { x, y, w: 500, h: 300 } })))
const pageOf = (elements: TextElement[], rest: Partial<AxisPage> = {}): AxisPage => ({ format: 'axis/2', elements, ...rest })
const read = (page: AxisPage) => {
  const resolved = resolvePage(page, tools)
  assert('elements' in resolved, 'the page of the test does not resolve')
  return { page, resolved }
}
const diff = (from: AxisPage, to: AxisPage) => diffPages(read(from), read(to))

export const properties: Property[] = [
  {
    name: 'page diff: the same page, its keys in another order, has no change; a hand on one element is named, and nothing else',
    fix: 'no past bug: written with `axis diff`',
    check: () =>
      holds(fc.record({ elements: texts, at: fc.nat(99), by: fc.record({ x: fc.integer({ min: -90, max: 90 }), y: fc.integer({ min: -90, max: 90 }) }), size: fc.integer({ min: 20, max: 400 }), hand: fc.boolean() }), 400, ({ elements, at, by, size, hand }) => {
        const page = pageOf(elements)
        const turned = pageOf(elements.map((element) => Object.fromEntries(Object.entries(element).reverse()) as unknown as TextElement))
        assert(diff(page, turned).length === 0, 'the order of keys reads as a change')
        const chosen = elements[at % elements.length]
        const was = chosen.frame as { x: number; y: number; w: number; h: number }
        const frame = { ...was, x: was.x + by.x, y: was.y + by.y }
        // A move in the studio goes to `overrides`, one in the file to the element: both are a move.
        const next = pageOf(elements.map((element) => (element.id === chosen.id ? { ...element, size, ...(hand ? {} : { frame }) } : element)), hand ? { overrides: { [chosen.id]: { frame } } } : {})
        const changes = diff(page, next)
        const expected = [...(size === chosen.size ? [] : ['size']), ...(by.x || by.y ? ['moved'] : [])]
        assert(JSON.stringify(changes.map(({ what }) => what)) === JSON.stringify(expected) && changes.every(({ element }) => element === chosen.id), `${expected} came out as ${JSON.stringify(changes)}`)
        assert(changes.every((change) => changeText(change).startsWith(`${chosen.id}: `)), 'a line does not name its element')
      }),
  },
  {
    name: 'page diff: what is added, taken off and put elsewhere in the order is named once each',
    fix: 'no past bug: written with `axis diff`',
    check: () =>
      holds(fc.record({ elements: texts, order: fc.nat(99), to: fc.nat(99), gone: fc.nat(99) }), 400, ({ elements, order, to, gone }) => {
        const moved = elements[order % elements.length]
        const others = elements.filter((element) => element !== moved)
        const shuffled = others.toSpliced(to % elements.length, 0, moved)
        const orders = diff(pageOf(elements), pageOf(shuffled))
        assert(orders.length <= 1 && orders.every(({ what }) => what === 'order') && !!orders.length === shuffled.some((element, i) => element !== elements[i]), `one element put elsewhere gave ${JSON.stringify(orders)}`)
        const left = elements.filter((_, i) => i !== gone % elements.length)
        const names = (from: TextElement[], next: TextElement[]) => diff(pageOf(from), pageOf(next)).map(({ element, what }) => `${element} ${what}`).join()
        const { id } = elements[gone % elements.length]
        assert(names(elements, left) === `${id} removed` && names(left, elements) === `${id} added`, 'an element that went or came is not named alone')
      }),
  },
  {
    name: 'page diff: a change deep in a long list is named, and both sides of its line differ',
    fix: 'no past bug: a review of `axis diff` found the timeline and long texts cut off before the change',
    check: () =>
      holds(fc.record({ keys: fc.uniqueArray(fc.integer({ min: 1, max: 99 }), { minLength: 8, maxLength: 20 }), at: fc.nat(99), long: fc.string({ minLength: 130, maxLength: 300 }) }), 200, ({ keys, at, long }) => {
        const chosen = keys[at % keys.length]
        const timeline = (value: number) => ({ seconds: 4, tracks: [{ target: 'a.x', keys: keys.map((t) => ({ t: t / 100, value: t === chosen ? value : 5 })) }] })
        const tracks = fields({ timeline: timeline(5) }, { timeline: timeline(6) })
        assert(tracks.length === 1 && tracks[0].what === `timeline.tracks[a.x].keys[${chosen / 100}].value`, `one key came out as ${JSON.stringify(tracks)}`)
        const [was, now] = changeText({ what: 'text', from: `${long}a`, to: `${long}b` }).slice('page: text '.length).split(', now ')
        assert(long.includes(', now ') || was !== now, 'both sides of the line read the same')
        const [first, ...rest] = [{ id: 'x', n: 1 }, { id: 'y', n: 2 }]
        assert(fields({ list: [first, ...rest] }, { list: [...rest, first] }).length === 1, 'another order is not one change')
      }),
  },
]
