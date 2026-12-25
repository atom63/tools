import { layoutFaces } from '../../src/tools/layout/measure'
import { FACE_NAMES, getFace, loadFaces, nameAsset, type FaceName } from '../../src/tools/layout/face'
import { INTERLOCK_STYLES } from '../../src/tools/layout/type/interlock'
import { readToolAsset } from '../toolAssets'
import { assert, fc, holds, type Property } from './harness'

/*
 * The title faces of the interlocked lockup over generated characters, Simplified and Traditional. The oracle is
 * written out here: the engine reads a character's ink mass from the area its outline encloses, so no point
 * of a character may lie inside two contours wound the same way (a stroke drawn over another stroke).
 */

const TITLES = [...new Set<FaceName>(Object.values(INTERLOCK_STYLES).flatMap((style) => [...style.titles]))]
const SIMPLIFIED = '城市更新计划夜读看不见的与它居民春日集光物材料国际设计展览书店咖啡音乐电影森林海风'
const MARKS = '，。、；：？！「」（）《》Rg48&éñ'
const TRADITIONAL = '夜裡給我留燈臺灣藝術設計書館時間記憶風景'

/** The outline as closed polygons, curves cut into eight chords. */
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

/** How many times the outline winds around a point. */
function winding(rings: [number, number][][], px: number, py: number) {
  let turns = 0
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i += 1) {
      const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % ring.length]
      if ((ay <= py) === (by <= py)) continue
      const side = (bx - ax) * (py - ay) - (px - ax) * (by - ay)
      if (by > ay ? side > 0 : side < 0) turns += by > ay ? 1 : -1
    }
  }
  return turns
}

export const properties: Property[] = [
  {
    name: 'type faces: no point of a title character lies inside two overlapping contours',
    fix: 'sample review of the faces: Noto Sans SC Light / Bold and the new instances drew strokes over strokes, the ink mass read up to 24% heavy and the optical centre stood 2 to 3 px off',
    async check() {
      await loadFaces(TITLES, readToolAsset, TRADITIONAL)
      let seen = 0
      const input = fc.record({ face: fc.constantFrom(...TITLES), char: fc.constantFrom(...SIMPLIFIED, ...TRADITIONAL), u: fc.array(fc.tuple(fc.double({ min: 0.02, max: 0.98, noNaN: true }), fc.double({ min: 0.02, max: 0.98, noNaN: true })), { minLength: 60, maxLength: 60 }) })
      holds(input, 400, ({ face, char, u }) => {
        const glyph = getFace(face)?.glyph(char)
        assert(!!glyph?.bounds, `${face} has no "${char}"`)
        const rings = polygons(glyph!.d)
        const { x0, y0, x1, y1 } = glyph!.bounds!
        for (const [a, b] of u) {
          const turns = Math.abs(winding(rings, x0 + a * (x1 - x0), y0 + b * (y1 - y0)))
          seen += turns === 1 ? 1 : 0
          assert(turns <= 1, `${face} "${char}": a point lies inside ${turns} contours`)
        }
      })
      assert(seen > 4000, `only ${seen} sampled points fell on ink`)
    },
  },
  {
    name: 'type faces: every picked Chinese typeface draws both scripts, their marks and Latin with ink',
    fix: 'the picked faces: one mapped 365 characters to blanks and Latin letters to a box, one had no comma',
    async check() {
      const faces = FACE_NAMES.filter((face) => nameAsset(face).startsWith('fonts/names/'))
      await loadFaces(faces, readToolAsset, SIMPLIFIED + TRADITIONAL)
      for (const face of faces) {
        const lacks = [...SIMPLIFIED, ...TRADITIONAL, ...MARKS].filter((char) => !getFace(face)?.glyph(char)?.bounds)
        assert(!lacks.length, `${face} draws nothing for ${lacks.join(' ')}`)
      }
    },
  },
  {
    name: 'type faces: every face draws accents, the letters of Polish or Turkish and a euro sign',
    fix: 'CAFÉ lost its É in the Chinese faces and in five tools, and no face had € or ł',
    check: async () => {
      await loadFaces(FACE_NAMES, readToolAsset)
      for (const name of FACE_NAMES) for (const char of 'ÀÉÑÖØßçñöŁłŒœŠšžğıİ€™•–') assert(getFace(name)?.glyph(char)?.bounds, `${name} has no ${char}`)
      // The label faces have no quotation marks: those of a Chinese line are the Chinese face's, a full square wide.
      const { regular, hanText } = layoutFaces('hei', 100)!
      for (const char of '“”‘’') assert(regular.glyph(char)?.advance === hanText?.glyph(char)?.advance, `${char} of a Chinese line is narrow`)
    },
  },
]
