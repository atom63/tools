import { getFace, loadFaces, type FaceName } from '../../src/tools/layout/face'
import { inkCells } from '../../src/tools/layout/type/cut'
import { advance, type TypeRun } from '../../src/tools/layout/type/setter'
import { readToolAsset } from '../toolAssets'
import { assert, fc, holds, type Property } from './harness'

/*
 * The cells a cropped picture is kept clear of (type/cut.ts) over generated small text. The oracle is written
 * out here: a px is ink when the glyph's outline winds around its centre (left edges in, right edges out), and every
 * such px must stand in an inked cell, or the picture is set against ink the cells do not know.
 */

const FACES: FaceName[] = ['mono', 'monoLight', 'hanText', 'hanTextLight', 'italic']
const TEXT = '0123456789.:04-12 南岸码头南岸江边器物每周五摄影展第二卷热带 City Runner Urban Renewal'

/** The outline as closed polygons, curves cut into eight chords (font units). */
function polygons(d: string) {
  const out: [number, number][][] = []
  let ring: [number, number][] = []
  let x = 0, y = 0
  for (const [, op, rest] of d.matchAll(/([MLQCZ])([^MLQCZ]*)/g)) {
    const n = (rest.match(/-?\d*\.?\d+(?:e-?\d+)?/g) ?? []).map(Number)
    if (op === 'M') { if (ring.length > 2) out.push(ring); ring = [[n[0], n[1]]]; [x, y] = n }
    else if (op === 'L') { ring.push([n[0], n[1]]); [x, y] = n }
    else if (op === 'Q') { for (let i = 1; i <= 8; i += 1) { const t = i / 8, u = 1 - t; ring.push([u * u * x + 2 * u * t * n[0] + t * t * n[2], u * u * y + 2 * u * t * n[1] + t * t * n[3]]) } [x, y] = [n[2], n[3]] }
    else if (op === 'C') { for (let i = 1; i <= 8; i += 1) { const t = i / 8, u = 1 - t; ring.push([u * u * u * x + 3 * u * u * t * n[0] + 3 * u * t * t * n[2] + t * t * t * n[4], u * u * u * y + 3 * u * u * t * n[1] + 3 * u * t * t * n[3] + t * t * t * n[5]]) } [x, y] = [n[4], n[5]] }
  }
  if (ring.length > 2) out.push(ring)
  return out
}

/**
 * The winding number of the outline around (px, py), by a ray cast to the left. The fill rule is the
 * rasterizer's: a centre on a left edge is ink, one on a right edge is not, so a stroke edge that passes
 * exactly through a px centre (coverage one half) is read the same way by both.
 */
function winding(rings: [number, number][][], px: number, py: number) {
  let turns = 0
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i += 1) {
      const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % ring.length]
      if ((ay <= py) === (by <= py)) continue
      if (ax + ((bx - ax) * (py - ay)) / (by - ay) <= px) turns += by > ay ? 1 : -1
    }
  }
  return turns
}

export const properties: Property[] = [
  {
    name: 'type cut: every inked px of small text stands in an inked cell of the lockup',
    fix: 'cut posters: the date and the info line have strokes thinner than a 2 px cell, cells sampled at their centres missed them and a cropped picture stood 43 px from the date for a step of 48',
    async check() {
      await loadFaces(FACES, readToolAsset)
      let seen = 0
      const input = fc.record({
        face: fc.constantFrom(...FACES),
        chars: fc.array(fc.constantFrom(...TEXT), { minLength: 1, maxLength: 6 }),
        size: fc.integer({ min: 12, max: 22 }),
        x: fc.double({ min: 20, max: 60, noNaN: true }),
        y: fc.double({ min: 40, max: 60, noNaN: true }),
      })
      holds(input, 300, ({ face, chars, size, x, y }) => {
        const run: TypeRun = { role: 'date', text: chars.join(''), face, size, x, y }
        const cells = inkCells([run], 240, 100)
        let cursor = 0
        for (const char of chars) {
          const glyph = getFace(face)?.glyph(char)
          const k = size / 1000
          if (glyph?.bounds) {
            // The outline in page px, where the px centres are sampled.
            const rings = polygons(glyph.d).map((ring) => ring.map(([gx, gy]): [number, number] => [x + (cursor + gx * k), y + gy * k]))
            for (let py = Math.floor(y + glyph.bounds.y0 * k); py <= Math.ceil(y + glyph.bounds.y1 * k); py += 1) {
              for (let px = Math.floor(x + cursor + glyph.bounds.x0 * k); px <= Math.ceil(x + cursor + glyph.bounds.x1 * k); px += 1) {
                if (!winding(rings, px + 0.5, py + 0.5)) continue
                seen += 1
                assert(cells.data[(py >> 1) * cells.cols + (px >> 1)] === 1, `${face} "${char}" at ${size}: the ink at ${px}, ${py} is in no inked cell`)
              }
            }
          }
          cursor += advance({ text: char, face, size })
        }
      }, {
        // A stroke edge exactly through a px centre (hanText 周 at x 78.5): the fill rule decides it.
        examples: [{ face: 'hanText', chars: [' ', '每', '五', '周'], size: 20, x: 20, y: 40 }],
      })
      assert(seen > 3000, `only ${seen} inked px were checked`)
    },
  },
]
