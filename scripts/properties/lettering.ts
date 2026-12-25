import { letteringTool } from '../../src/tools/lettering'
import { drawWord, STYLES, type Letter, type StyleName } from '../../src/tools/lettering/word'
import { outlineOf, type Point, type Stroke } from '../../src/tools/lettering/pen'
import { loosened } from '../../src/tools/lettering/seam'
import { withMissing } from '../../src/tools/missing'
import { buildToolRequest } from '../../src/tools/request'
import { parsePath } from '../../src/shape/path'
import { readToolAsset } from '../toolAssets'
import { assert, fc, holds, type Property } from './harness'

// Few strokes and many, enclosures and diagonals, letters without bones of their own.
const CHARACTERS = [...'一口大夜航船晚点再说山雨欲来藏警鼻龙国圆道起风病落霜餐飞心水火燕A7。']
const LATIN = ['', 'I', 'GO', 'OPEN UNTIL FOUR', 'A line of forty characters, all of it in']
const styles = Object.keys(STYLES) as StyleName[]
const text = (min: number, max: number) => fc.array(fc.constantFrom(...CHARACTERS), { minLength: min, maxLength: max }).map((chars) => chars.join(''))

const ready = async () => {
  await letteringTool.prepare?.(readToolAsset)
  await letteringTool.prepareFor?.({}, readToolAsset, { words: CHARACTERS.join(''), latin: 'A' })
}

/** The least and most of a path's numbers across or down: its control points hold the curve between them. */
const reach = (numbers: number[]) => [Math.min(...numbers), Math.max(...numbers)]

/** Where the ends of some characters' sides lie: 0 across, 1 down. */
const endsOf = (letters: Letter[], k: 0 | 1) =>
  reach(letters.flatMap(({ drawn }) => drawn.flatMap(({ outlines }) => outlines.flatMap(({ start, sides }) => [start[k], ...sides.map(({ points }) => points[points.length - 1][k])]))))

export const properties: Property[] = [
  {
    name: 'lettering: a row stands below the one before it, however far that steps down, and the Latin line over neither',
    fix: 'a short row after a long stepped one was drawn on top of it, and the Latin line across the second row',
    check: async () => {
      await ready()
      const some = fc.array(text(1, 4), { minLength: 2, maxLength: 3 })
      holds(fc.record({ rows: some, style: fc.constantFrom(...styles), step: fc.constantFrom(0, 0.1, 0.2, 0.3) }), 120, ({ rows, style, step }) => {
        const { letters } = drawWord(rows.join(' '), style, 1, step)
        const own = rows.map((_, i) => letters.filter(({ row }) => row === i))
        const spans = own.map((row) => endsOf(row, 1))
        spans.slice(1).forEach(([top], i) => assert(top > spans[i][1], `row ${i + 2} starts at ${Math.round(top)}, above ${Math.round(spans[i][1])}`))
        const parameters = { 'lettering.style': style, 'lettering.step': step }
        const { svg, ink } = letteringTool.run(buildToolRequest(letteringTool, { seed: 1, ratio: '1:1', inputs: { words: rows.join(' '), latin: 'OPEN' }, parameters }))
        const line = [...svg.matchAll(/<path d="([^"]+)"/g)].at(-1)![1]
        const [top] = reach(parsePath(line)!.flatMap(({ points }) => points.map(({ y }) => y)))
        const [left, right] = endsOf(letters, 0)
        const scale = ink!.w / (right - left)
        const ends = reach(parsePath(line)!.flatMap(({ points }) => points.map(({ x }) => x)))
        // No character it stands under or beside comes down into it.
        for (const letter of own[rows.length - 1]) {
          const [x0, x1] = endsOf([letter], 0).map((x) => ink!.x + (x - left) * scale)
          const foot = ink!.y + (endsOf([letter], 1)[1] - endsOf(letters, 1)[0]) * scale
          assert(ends[1] < x0 + 1 || ends[0] > x1 - 1 || top > foot - 1, `the Latin line starts at ${Math.round(top)}, above ${Math.round(foot)}`)
        }
      })
    },
  },
  {
    name: 'lettering: any word, style and surprise is on its canvas, fills it one way, and its box is that of its ink',
    fix: 'no past bug: written with the tool',
    check: async () => {
      await ready()
      const asked = fc.record({
        words: fc.oneof(fc.constantFrom('大排档', '晚点再说', '山雨欲来', '今晚不睡', '临时起意', '逆流而上', '夏日限定', '慢半拍'), text(1, 6), fc.tuple(text(1, 4), text(1, 4)).map((rows) => rows.join(' '))),
        latin: fc.constantFrom(...LATIN),
        style: fc.constantFrom('drawn', ...styles),
        weight: fc.constantFrom(0.5, 1, 1.2),
        lean: fc.constantFrom(0, 0.2, 0.4),
        step: fc.constantFrom(0, 0.1, 0.3),
        surprise: fc.constantFrom('none', 'shutter', 'slice', 'waterline', 'inline'),
        amount: fc.constantFrom(0, 0.5, 1),
        ratio: fc.constantFrom('1:1' as const, '9:16' as const, '16:9' as const),
      })
      holds(asked, 300, ({ words, latin, ratio, ...rest }) => {
        const parameters = Object.fromEntries(Object.entries(rest).map(([key, value]) => [`lettering.${key}`, value]))
        const request = buildToolRequest(letteringTool, { seed: 1, ratio, inputs: { words, latin }, parameters })
        const { svg, ink, width, height } = letteringTool.run(request)
        assert(!/NaN|undefined|Infinity/.test(svg), 'a number is missing from the picture')
        assert(ink, 'the picture does not say where it is')
        const { content } = request.canvas
        assert(ink.x >= content.x - 0.01 && ink.y >= content.y - 0.01 && ink.x + ink.w <= content.x + content.w + 0.01 && ink.y + ink.h <= content.y + content.h + 0.01, 'the picture leaves its margins')
        assert(Math.abs(ink.w - content.w) < 0.01 || Math.abs(ink.h - content.h) < 0.01, 'the picture could be larger')
        if (rest.surprise !== 'none') return
        const points = [...svg.matchAll(/<path d="([^"]+)"/g)].flatMap(([, d]) => parsePath(d)!.flatMap(({ points: own }) => own))
        const [[left, right], [top, foot]] = [reach(points.map(({ x }) => x)), reach(points.map(({ y }) => y))]
        assert(left <= ink.x + 0.1 && right >= ink.x + ink.w - 0.1 && top <= ink.y + 0.1 && foot >= ink.y + ink.h - 0.1, `ink ${[left, top, right, foot].join(' ')} is short of its box`)
        assert(left > -width * 0.05 && right < width * 1.05 && top > -height * 0.05 && foot < height * 1.05, 'the ink is off the canvas')
      })
    },
  },
  {
    name: 'lettering: the rows of a word come out one width',
    fix: 'no past bug: written with the tool',
    check: async () => {
      await ready()
      holds(fc.record({ rows: fc.array(text(1, 5), { minLength: 2, maxLength: 3 }), style: fc.constantFrom(...styles) }), 100, ({ rows, style }) => {
        const { letters } = drawWord(rows.join(' '), style, 1, 0)
        let first = 0
        const widths = rows.map((row) => {
          const own = letters.slice(first, (first += row.length)).flatMap(({ drawn }) => drawn.flatMap(({ outlines }) => outlines.flatMap(({ start, sides }) => [start, ...sides.map(({ points }) => points[points.length - 1])])))
          const [left, right] = reach(own.map(([x]) => x))
          return right - left
        })
        const [least, most] = reach(widths)
        assert(most - least < most * 0.03, `rows of ${widths.map(Math.round).join(', ')}`)
      })
    },
  },
  {
    name: 'lettering: a bar across a box is let loose at one end by the slit, and only when a stroke is left of it',
    fix: 'no past bug: written with the rule',
    check: () =>
      holds(fc.record({ wide: fc.integer({ min: 400, max: 900 }), high: fc.integer({ min: 400, max: 900 }), upright: fc.integer({ min: 60, max: 190 }), level: fc.integer({ min: 50, max: 160 }), slit: fc.integer({ min: 10, max: 40 }), standing: fc.boolean() }), 400, ({ wide, high, upright, level, slit, standing }) => {
        const drawn = (bone: Point[]) => {
          const stroke: Stroke = { bone, upright, level, turns: new Map(), cuts: ['axis', 'axis'], reach: [false, false], inner: 0 }
          return { outlines: outlineOf(stroke), stroke }
        }
        const box = drawn([[0, 0], [wide, 0], [wide, high], [0, high], [0, 0]])
        const bar = drawn(standing ? [[wide / 2, 0], [wide / 2, high]] : [[0, high / 2], [wide, high / 2]])
        const [sameBox, now] = loosened([box, bar], slit)
        assert(sameBox === box, 'the box itself has changed')
        const along = standing ? 1 : 0
        const [from, to] = now.stroke!.bone
        const [long, half] = standing ? [high, level / 2] : [wide, upright / 2]
        const gaps = [from[along] - half, long - half - to[along]].filter((gap) => gap > 0)
        if (now === bar) return assert(long < 1.7 * upright || long - 2 * half - slit < (standing ? upright : level), 'a bar with room for the slit is still tied at both ends')
        assert(gaps.length === 1 && Math.abs(gaps[0] - slit) < 1e-6, `gaps of ${gaps.join(' and ')} for a slit of ${slit}`)
        assert(to[along] - from[along] - half >= (standing ? upright : level) - 1e-6, 'only a stub is left')
      }),
  },
  {
    name: 'lettering: a character of the Latin line that no face has is named, and one that a face has is drawn',
    fix: 'an emoji in the Latin line was left out without a word',
    check: async () => {
      await ready()
      const missing = (latin: string) => withMissing([latin], () => letteringTool.run(buildToolRequest(letteringTool, { seed: 1, inputs: { words: '大排档', latin }, parameters: {} }))).missing.join('')
      holds(fc.constantFrom('🎄', '🙂', 'ب'), 5, (char) => assert(missing(`A${char}B`) === char && missing(char) === char, `${missing(`A${char}B`)} named for ${char}`))
      assert(!missing('OPEN UNTIL FOUR'), 'a character that is drawn is named')
    },
  },
]
