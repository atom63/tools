import { letteringTool } from '../../src/tools/lettering'
import { drawWord, STYLES, type StyleName } from '../../src/tools/lettering/word'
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

export const properties: Property[] = [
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
]
