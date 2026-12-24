import type { PageRecord } from '../../src/lib/keptPages'
import { assert, fc, holds, type Property } from './harness'

/* The pages a browser keeps, against a plain map: what one page does never reaches another. */

/** A browser's storage with room for `room` characters. */
function storage(room = Infinity, start: Record<string, string> = {}) {
  const items = new Map(Object.entries(start))
  const used = () => [...items].reduce((sum, [key, value]) => sum + key.length + value.length, 0)
  return {
    get length() {
      return items.size
    },
    key: (index: number) => [...items.keys()][index] ?? null,
    getItem: (key: string) => items.get(key) ?? null,
    removeItem: (key: string) => void items.delete(key),
    setItem: (key: string, value: string) => {
      const before = items.get(key)
      items.set(key, value)
      if (used() <= room) return
      if (before === undefined) items.delete(key)
      else items.set(key, before)
      throw new Error('QuotaExceededError')
    },
  }
}

/** The module keeps what it read last, so every run gets one of its own. */
let runs = 0
async function pagesIn(localStorage: ReturnType<typeof storage>) {
  Object.assign(globalThis, { window: { localStorage } })
  runs += 1
  return (await import(new URL(`../../src/lib/keptPages.ts?run=${runs}`, import.meta.url).href)) as typeof import('../../src/lib/keptPages')
}

const ids = ['pa', 'pb', 'pc', 'pd']
const words = fc.string({ maxLength: 60 })
const steps = fc.array(
  fc.oneof(
    fc.record({ do: fc.constant('write' as const), id: fc.constantFrom(...ids), name: fc.option(words, { nil: undefined }), at: fc.nat(1000), text: words }),
    fc.record({ do: fc.constant('remove' as const), id: fc.constantFrom(...ids) }),
    fc.record({ do: fc.constant('picture' as const), id: fc.constantFrom(...ids), text: words }),
  ),
  { maxLength: 30 },
)

export const properties: Property[] = [
  {
    name: 'kept pages: writing, removing and refusing one page leaves every other as it was',
    fix: 'no past bug: written with the pages',
    check: async () => {
      const real = (globalThis as { window?: unknown }).window
      try {
        const modules = new Map<number, Awaited<ReturnType<typeof pagesIn>>>()
        for (const room of [Infinity, 400]) modules.set(room, await pagesIn(storage(room)))
        return holds(fc.record({ room: fc.constantFrom(Infinity, 400), steps }), 300, ({ room, steps: todo }) => {
          Object.assign(globalThis, { window: { localStorage: storage(room) } })
          const pages = modules.get(room)!
          // A new storage under the same module: removing a page that is not there makes it read again.
          pages.removePage('pz')
          const model = new Map<string, PageRecord>()
          for (const step of todo) {
            if (step.do === 'write') {
              const record: PageRecord = { ...(step.name ? { name: step.name } : {}), made: 1, at: step.at, page: { text: step.text } }
              if (pages.writePage(step.id, record)) model.set(step.id, record)
              else {
                assert(room !== Infinity, 'a page was refused with room to spare')
                assert(ids.every((id) => pages.pagePicture(id) === undefined), 'a page was refused while pictures took the room')
              }
            } else if (step.do === 'remove') {
              pages.removePage(step.id)
              model.delete(step.id)
            } else {
              pages.writePagePicture(step.id, step.text)
              assert(model.has(step.id) || pages.pagePicture(step.id) === undefined, 'a picture was kept for a page that is not')
            }
            const kept = Object.fromEntries(pages.keptPages().map(({ id, ...record }) => [id, record]))
            assert(JSON.stringify(Object.entries(kept).sort()) === JSON.stringify([...model].sort(([a], [b]) => (a < b ? -1 : 1))), `kept ${JSON.stringify(kept)}`)
            const latest = Math.max(...[...model.values()].map(({ at }) => at))
            assert(pages.latestPage()?.at === (model.size ? latest : undefined), 'the latest page is not the one changed last')
          }
        })
      } finally {
        Object.assign(globalThis, { window: real })
      }
    },
  },
  {
    name: 'kept pages: the one page of before becomes a page of its own once, and is never lost',
    fix: 'no past bug: written with the pages',
    check: async () => {
      const real = (globalThis as { window?: unknown }).window
      try {
        const old = JSON.stringify({ format: 'axis/2', elements: [{ id: 'text', text: 'Echo' }] })
        for (const room of [Infinity, old.length + 60]) {
          const browser = storage(room, { 'axis-studio:layout': old })
          const [record, ...more] = (await pagesIn(browser)).keptPages()
          const again = (await pagesIn(browser)).keptPages()
          if (room === Infinity) {
            assert(!more.length && JSON.stringify(record.page) === old, 'the page of before did not move')
            assert(again.length === 1 && again[0].id === record.id, 'the page of before moved twice')
          } else assert(browser.getItem('axis-studio:layout') === old, 'with no room to move it, the page of before is gone')
        }
        const empty = await pagesIn(storage(Infinity, { 'axis-studio:layout': '{"format":"axis/2","elements":[]}' }))
        assert(empty.keptPages().length === 0, 'an empty page was moved')
      } finally {
        Object.assign(globalThis, { window: real })
      }
    },
  },
]
