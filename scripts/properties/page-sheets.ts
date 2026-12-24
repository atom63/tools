import { addElement, commit, duplicateElement, patchElement, removeElement, shiftElement, startHistory, freeId } from '../../src/layout-editor/document'
import { addSheet, elementsOn, newSheet, OUTSIDE, ownSheet, pageInside, patchSheet, sharesSheet, stillInside, withInside, type Inside } from '../../src/layout-editor/sheets'
import { sheetsPage } from '../../src/layout-editor/sheetsPage'
import { foldsOn } from '../../src/fold/fold'
import { composePage, lyingPicture } from '../../src/page/render'
import { resolvePage } from '../../src/page/resolve'
import type { AxisPage } from '../../src/page/types'
import { tools } from '../../src/tools'
import { assert, fc, holds, type Property } from './harness'

const side = fc.constantFrom('front' as const, 'back' as const)
const place = fc.constantFrom('start' as const, 'center' as const, 'end' as const)
const change = fc.record({ kind: fc.constantFrom('add', 'copy', 'remove', 'nearer', 'farther', 'words'), pick: fc.nat(9) })

function changed(page: AxisPage, inside: Inside, { kind, pick }: { kind: string; pick: number }): AxisPage {
  const there = elementsOn(page, inside.side)
  if (kind === 'add') return addElement(page, { id: freeId(page, 'text'), text: 'New' })
  const id = there[pick % Math.max(1, there.length)]?.id
  if (!id) return page
  if (kind === 'copy') return duplicateElement(page, id)
  if (kind === 'remove') return removeElement(page, id)
  if (kind === 'words') return patchElement(page, id, { text: `Word ${pick}` })
  return shiftElement(page, id, kind === 'nearer' ? 1 : -1)
}

const text = (value: unknown) => JSON.stringify(value)

/** A page with something on both sides, written by hand: the front is named here and there. */
const written = fc.array(fc.constantFrom(undefined, 'front', 'back', 'Front'), { minLength: 1, maxLength: 6 }).map(
  (sides) => ({ format: 'axis/2', elements: sides.map((at, i) => ({ id: `e${i}`, text: `Word ${i}`, ...(at ? { side: at } : {}) })) }) as unknown as AxisPage,
)
const lying = (page: AxisPage, at: 'front' | 'back') => {
  const read = resolvePage(page, tools)
  return 'elements' in read ? read.elements.filter((element) => (element.side ?? 'front') === at).map(({ id }) => id) : []
}

export const properties: Property[] = [
  {
    name: 'page sheets: a sheet nothing can fold lies open inside its frame',
    fix: 'without WebGL 2 the open sheet was drawn at the scale of the folded one and spilled out of its frame',
    check: () => {
      const read = resolvePage(sheetsPage(), tools)
      const sheet = 'elements' in read ? read.elements.find(({ id }) => id === 'front') : undefined
      assert('elements' in read && sheet?.kind === 'sheet', 'the sheet is not on the page')
      const picture = { ...lyingPicture({ ...sheet.sheet, fold: undefined }, '', '#000'), open: true as const }
      const layer = composePage(read, { front: picture }).layers.find(({ id }) => id === 'front')!
      assert(layer.box.h <= layer.frame.h + 0.01 && layer.box.w <= layer.frame.w + 0.01, 'the open sheet is larger than its frame')
    },
  },
  {
    name: 'page sheets: a sheet that folds and opens keeps its size and its top edge, and closed again lies where it lay',
    fix: 'the frame stayed as it was, so a sheet that opened shrank into it and the slider looked like a zoom',
    check: () =>
      holds(fc.record({ rotate: fc.integer({ min: -180, max: 180 }), align: place, anchor: place, room: fc.record({ w: fc.integer({ min: 0, max: 600 }), h: fc.integer({ min: 0, max: 900 }) }), moved: fc.boolean(), amounts: fc.array(fc.integer({ min: 0, max: 100 }), { minLength: 1, maxLength: 60 }) }), 200, ({ rotate, align, anchor, room, moved, amounts }) => {
        const start = sheetsPage()
        const frame = { x: 140, y: 258, w: 800 + room.w, h: 474 + room.h }
        let page = patchElement({ ...start, overrides: { ...start.overrides, front: { rotate, ...(moved ? { frame } : {}) } } }, 'front', { align, anchor, ...(moved ? {} : { frame }) })
        // Where the page draws the paper: its scale, and the middle of its top edge once turned.
        const stands = (of: AxisPage) => {
          const read = resolvePage(of, tools)
          assert('elements' in read, 'the page does not read')
          const sheet = read.elements.find(({ id }) => id === 'front')
          assert(sheet?.kind === 'sheet', 'the sheet is not on the page')
          const layer = composePage(read, { front: lyingPicture(sheet.sheet, '', '#000') }).layers.find(({ id }) => id === 'front')
          assert(layer?.kind === 'graphic', 'the sheet is not drawn')
          const { frame: held, box, scale } = layer
          const [cx, cy, turn] = [held.x + held.w / 2, held.y + held.h / 2, (rotate * Math.PI) / 180]
          const [dx, dy] = [box.x + box.w / 2 - cx, box.y - cy]
          return { scale, x: cx + dx * Math.cos(turn) - dy * Math.sin(turn), y: cy + dx * Math.sin(turn) + dy * Math.cos(turn) }
        }
        const before = stands(page)
        for (const amount of [...amounts, 100]) {
          page = patchSheet(page, 'front', { fold: { ...page.sheets!.quiet.fold!, amount: amount / 100 } })
          const now = stands(page)
          assert(Math.abs(now.scale / before.scale - 1) < 1e-3, `the paper is ${now.scale / before.scale} times its size`)
          assert(Math.hypot(now.x - before.x, now.y - before.y) < 1.5, 'its top edge moved')
        }
      }),
  },
  {
    name: 'page sheets: the editor finds every element on the side it is printed on, and an edit keeps the order of each side',
    fix: 'an element with "side": "front" went behind the others at the first edit, and one with an unknown side could not be chosen',
    check: () =>
      holds(fc.record({ page: written, at: side }), 200, ({ page, at }) => {
        for (const there of ['front', 'back'] as const) assert(text(elementsOn(page, there).map(({ id }) => id)) === text(lying(page, there)), `the editor and the page disagree about the ${there}`)
        const after = withInside(page, { side: at }, page, { ...page, palette: 'studio-white' })
        for (const there of ['front', 'back'] as const) assert(text(lying(after, there)) === text(lying(page, there)), `the ${there} changed its order`)
      }),
  },
  {
    name: 'page sheets: an element names its sheet with words',
    fix: 'a sheet named with a number was read, then dropped with the next deletion, and the page no longer opened',
    check: () =>
      holds(fc.oneof(fc.nat(), fc.boolean(), fc.constant(null)), 50, (name) => {
        const read = resolvePage({ format: 'axis/2', sheets: { [String(name)]: { canvas: '4:5', elements: [] } }, elements: [{ id: 's', sheet: name }] }, tools)
        assert(!('elements' in read), 'a sheet that is not named with words is read')
      }),
  },
  {
    name: 'page sheets: the folds turned over lie where the same creases do, and turned over again are themselves',
    fix: 'a cut at the fold and the guides on the back were where the front has its folds',
    check: () =>
      holds(fc.record({ at: fc.integer({ min: 100, max: 900 }), depth: fc.integer({ min: 40, max: 400 }), height: fc.integer({ min: 1800, max: 2844 }) }), 200, ({ at, depth, height }) => {
        const fold = { lines: [{ at, depth }] }
        const creases = (of: typeof fold) => of.lines.flatMap((line) => [line.at, line.at + line.depth])
        const back = foldsOn(fold, 'back', height)!
        assert(text(creases(back).map((y) => height - y).reverse()) === text(creases(fold)), 'the creases moved')
        assert(text(foldsOn(back, 'back', height)) === text(fold), 'turning twice changed the folds')
      }),
  },
  {
    name: 'page sheets: an edit inside a sheet changes that sheet alone, on the side in view, and the page still reads',
    fix: 'no past bug: written with the sheets',
    check: () =>
      holds(fc.record({ element: fc.constantFrom('front', 'back'), steps: fc.array(fc.tuple(side, change), { minLength: 1, maxLength: 8 }) }), 100, ({ element, steps }) => {
        let page = sheetsPage()
        const name = element === 'front' ? 'quiet' : 'loud'
        for (const [at, step] of steps) {
          const inside: Inside = { element, side: at }
          const before = pageInside(page, inside)
          const other = at === 'front' ? 'back' : 'front'
          const next = withInside(page, inside, before, changed(before, inside, step))
          const after = pageInside(next, inside)
          assert(text(elementsOn(after, other)) === text(elementsOn(before, other)), 'the other side changed')
          const count = elementsOn(after, at).length - elementsOn(before, at).length
          const wanted = step.kind === 'add' ? 1 : elementsOn(before, at).length === 0 ? 0 : step.kind === 'copy' ? 1 : step.kind === 'remove' ? -1 : 0
          assert(count === wanted, `${step.kind} changed the side by ${count}`)
          assert(text({ ...next, sheets: { ...next.sheets, [name]: 0 } }) === text({ ...page, sheets: { ...page.sheets, [name]: 0 } }), 'more than the sheet changed')
          const read = resolvePage(next, tools)
          assert('elements' in read && !read.issues.length, `the page does not read: ${text(read.issues)}`)
          page = next
        }
        const inside: Inside = { element, side: 'back' }
        const history = startHistory(page)
        const same = pageInside(page, inside)
        assert(commit(history, withInside(page, inside, same, same)) === history, 'an edit that changes nothing is a step back')
      }),
  },
  {
    name: 'page sheets: a sheet goes with the last element that lays it down, and a copy made separate is its own',
    fix: 'no past bug: written with the sheets',
    check: () =>
      holds(fc.array(fc.tuple(fc.constantFrom('add', 'copy', 'own', 'remove'), fc.nat(9)), { minLength: 1, maxLength: 12 }), 200, (steps) => {
        let page = sheetsPage()
        for (const [kind, pick] of steps) {
          const lying = page.elements.filter((element) => 'sheet' in element)
          const id = lying[pick % Math.max(1, lying.length)]?.id
          if (kind === 'add') page = addSheet(page, newSheet({ front: 'A', back: 'B' }), { id: freeId(page, 'sheet') })
          else if (id && kind === 'copy') {
            page = duplicateElement(page, id)
            assert(sharesSheet(page, id), 'a copy lays down another sheet')
          } else if (id && kind === 'own') {
            page = sharesSheet(page, id) ? ownSheet(page, id) : page
            assert(!sharesSheet(page, id), 'a separate sheet is still shared')
          } else if (id) {
            page = removeElement(page, id)
            assert(stillInside(page, { element: id, side: 'back' }) === OUTSIDE, 'the editor stays in a sheet that is gone')
          }
          const used = new Set(page.elements.flatMap((element) => ('sheet' in element ? [element.sheet] : [])))
          assert(text(Object.keys(page.sheets ?? {}).sort()) === text([...used].sort()), 'the sheets are not the ones that lie there')
          const read = resolvePage(page, tools)
          assert('elements' in read && !read.issues.length, `the page does not read: ${text(read.issues)}`)
        }
      }),
  },
]
