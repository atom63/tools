import { writtenOut } from '../../src/engine/svgImage'
import { renderGlyphUses } from '../../src/tools/glyph-fill/svg'
import { assert, fc, holds, type Property } from './harness'

const outlines = { a: 'M0 0L10 0L10 10Z', b: 'M2 2Q4 9 8 8Z', c: 'M1 1H9V9Z' }
const font = { outline: (char: string) => ({ d: outlines[char as keyof typeof outlines], bbox: { x1: 0, y1: 0, x2: 10, y2: 10 } }) } as Parameters<typeof renderGlyphUses>[0]
const glyph = fc.record({
  char: fc.constantFrom('a', 'b', 'c'),
  cx: fc.integer({ min: 0, max: 400 }),
  cy: fc.integer({ min: 0, max: 400 }),
  size: fc.integer({ min: 1, max: 90 }),
  fill: fc.constantFrom('#111111', '#eeeeee'),
})

export const properties: Property[] = [
  {
    name: 'svg image: every outline used again is written out in its place and order, and what is no plain outline stays',
    fix: 'a page of ten thousand small characters held the window for one to two seconds at every change',
    check: () =>
      holds(fc.array(glyph, { maxLength: 40 }), 100, (placed) => {
        const { defs, body } = renderGlyphUses(font, ['a', 'b', 'c'], placed)
        const other = '<g id="own"><rect width="4" height="4" /></g><use href="#own" /><use href="#gf-0" x="4" />'
        const seen = (svg: string) => [...svg.matchAll(/<(?:use href="#gf-(\d)"|path d="([^"]+)") (transform="[^"]+")/g)].map(([, id, d, at]) => `${d ?? Object.values(outlines)[Number(id)]} ${at}`)
        const before = `<svg><defs>${defs}</defs>${body}${other}</svg>`
        const after = writtenOut(before)
        assert(seen(after).join() === seen(before).join() && seen(after).length === placed.length, 'an outline is lost or has moved')
        assert(after.split('<use ').length === 3 && after.includes(other), 'more or less than the plain outlines is written out')
      }),
  },
]
