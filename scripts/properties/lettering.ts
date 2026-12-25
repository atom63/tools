import { letteringTool } from '../../src/tools/lettering'
import { opened, type Component } from '../../src/tools/lettering/bones'
import { HANDS, leg as legOf, type HandName } from '../../src/tools/lettering/hands'
import { traced } from '../../src/tools/lettering/pen'
import { swell, type Block } from '../../src/tools/lettering/swell'
import { drawWord, outlinesIn, type Letter } from '../../src/tools/lettering/word'
import { withMissing } from '../../src/tools/missing'
import { buildToolRequest } from '../../src/tools/request'
import { parsePath } from '../../src/shape/path'
import { readToolAsset } from '../toolAssets'
import { assert, fc, holds, type Property } from './harness'

// Few strokes and many, enclosures and diagonals, letters without bones of their own.
const CHARACTERS = [...'一口大夜航船晚点再说山雨欲来藏警鼻龙国圆道起风病落霜餐飞心水火燕A7。']
const LATIN = ['', 'I', 'GO', 'OPEN UNTIL FOUR', 'A line of forty characters, all of it in']
const styles = Object.keys(HANDS) as HandName[]
const text = (min: number, max: number) => fc.array(fc.constantFrom(...CHARACTERS), { minLength: min, maxLength: max }).map((chars) => chars.join(''))

const ready = async () => {
  await letteringTool.prepare?.(readToolAsset)
  await letteringTool.prepareFor?.({}, readToolAsset, { words: CHARACTERS.join(''), latin: 'A' })
}

/** The least and most of a path's numbers across or down: its control points hold the curve between them. */
const reach = (numbers: number[]) => [Math.min(...numbers), Math.max(...numbers)]

/** Where some characters begin and end: 0 across, 1 down. */
const endsOf = (letters: Letter[], k: 0 | 1) => reach(traced(outlinesIn(letters)).flat().map((point) => point[k]))

export const properties: Property[] = [
  {
    name: 'lettering: a row stands below the one before it, however far that steps down, and the Latin line over neither',
    fix: 'a short row after a long stepped one was drawn on top of it, and the Latin line across the second row',
    check: async () => {
      await ready()
      const some = fc.array(text(1, 4), { minLength: 2, maxLength: 3 })
      holds(fc.record({ rows: some, style: fc.constantFrom(...styles), step: fc.constantFrom(0, 0.1, 0.2, 0.3) }), 40, ({ rows, style, step }) => {
        const { letters } = drawWord(rows.join(' '), style, 1, step)
        const own = rows.map((_, i) => letters.filter(({ row }) => row === i))
        const spans = own.map((row) => endsOf(row, 1))
        spans.slice(1).forEach(([top], i) => assert(top > spans[i][1], `row ${i + 2} starts at ${top}, above ${spans[i][1]}`))
        const parameters = { 'lettering.style': style, 'lettering.step': step }
        const { svg } = letteringTool.run(buildToolRequest(letteringTool, { seed: 1, ratio: '1:1', inputs: { words: rows.join(' '), latin: 'OPEN' }, parameters }))
        // The Latin line back in the word's own units: the picture's transform undone.
        const [, matrix] = svg.match(/<g transform="matrix\(([^)]*)\)"/)!
        const [size, , lean, , x, y] = matrix.split(' ').map(Number)
        const line = parsePath([...svg.matchAll(/<path d="([^"]+)"/g)].at(-1)![1])!.flatMap(({ points }) => points.map((point) => {
          const down = (point.y - y) / size
          return [(point.x - x - lean * down) / size / 100, down / 100]
        }))
        const [top] = reach(line.map((point) => point[1]))
        const ends = reach(line.map((point) => point[0]))
        // No character it stands under or beside comes down into it.
        for (const letter of own[rows.length - 1]) {
          const [x0, x1] = endsOf([letter], 0)
          const foot = endsOf([letter], 1)[1]
          assert(ends[1] < x0 + 0.02 || ends[0] > x1 - 0.02 || top > foot - 0.02, `the Latin line starts at ${top}, above ${foot}`)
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
        words: fc.oneof(fc.constantFrom('大排档', '山雨欲来', '逆流而上', '慢半拍'), text(1, 6), fc.tuple(text(1, 4), text(1, 4)).map((rows) => rows.join(' '))),
        latin: fc.constantFrom(...LATIN),
        style: fc.constantFrom(...styles),
        weight: fc.constantFrom(0.5, 1, 1.2),
        lean: fc.constantFrom(0, 0.2, 0.4),
        step: fc.constantFrom(0, 0.1, 0.3),
        surprise: fc.constantFrom('none', 'shutter', 'slice', 'waterline', 'inline'),
        amount: fc.constantFrom(0, 0.5, 1),
        ratio: fc.constantFrom('1:1' as const, '9:16' as const, '16:9' as const),
      })
      holds(asked, 50, ({ words, latin, ratio, ...rest }) => {
        const parameters = Object.fromEntries(Object.entries(rest).map(([key, value]) => [`lettering.${key}`, value]))
        const request = buildToolRequest(letteringTool, { seed: 1, ratio, inputs: { words, latin }, parameters })
        const { svg, ink, width, height } = letteringTool.run(request)
        assert(!/NaN|undefined|Infinity/.test(svg), 'a number is missing from the picture')
        assert(ink, 'the picture does not say where it is')
        const { content } = request.canvas
        assert(ink.x >= content.x - 0.01 && ink.y >= content.y - 0.01 && ink.x + ink.w <= content.x + content.w + 0.01 && ink.y + ink.h <= content.y + content.h + 0.01, 'the picture leaves its margins')
        assert(Math.abs(ink.w - content.w) < 0.01 || Math.abs(ink.h - content.h) < 0.01, 'the picture could be larger')
        if (rest.surprise !== 'none') return
        // The strokes are written in units of their own, under a transform.
        const [, matrix, strokes] = svg.match(/<mask id="strokes"[^>]*><g transform="matrix\(([^)]*)\)" fill="#fff">(.*?)<\/g>/s)!
        const [a, b, c, d, e, f] = matrix.split(' ').map(Number)
        const pointsOf = (markup: string) => [...markup.matchAll(/<path d="([^"]+)"/g)].flatMap(([, path]) => parsePath(path)!.flatMap(({ points: own }) => own))
        const points = [...pointsOf(strokes).map(({ x, y }) => ({ x: a * x + c * y + e, y: b * x + d * y + f })), ...pointsOf(svg.slice(svg.lastIndexOf('mask="url(#strokes)"')))]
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
      holds(fc.record({ rows: fc.array(text(1, 5), { minLength: 2, maxLength: 3 }), style: fc.constantFrom(...styles) }), 20, ({ rows, style }) => {
        const { letters } = drawWord(rows.join(' '), style, 1, 0)
        const widths = rows.map((_, i) => {
          const [left, right] = endsOf(letters.filter(({ row }) => row === i), 0)
          return right - left
        })
        const [least, most] = reach(widths)
        assert(most - least < most * 0.001, `rows of ${widths.map(Math.round).join(', ')}`)
      })
    },
  },
  {
    name: 'lettering: strokes weigh whole or half slits, and characters stand one to three apart in half steps',
    fix: 'the whites inside characters and between them had no unit in common',
    check: async () => {
      await ready()
      holds(fc.record({ word: text(2, 4), style: fc.constantFrom(...styles), weight: fc.constantFrom(0.6, 1, 1.2) }), 40, ({ word, style, weight }) => {
        const { letters, gaps } = drawWord(word, style, weight, 0)
        const whole = (value: number) => Math.abs(value - Math.round(value)) < 1e-6
        letters.forEach((letter, i) => {
          assert(whole((2 * letter.thin) / letter.slit), `a stroke of ${letter.thin / letter.slit} slits`)
          if (!i) return
          const gap = (endsOf([letter], 0)[0] - endsOf([letters[i - 1]], 0)[1]) / letter.slit
          assert((HANDS[style].gap < 2 ? [1, 1.5] : [1.5, 2, 2.5, 3]).some((step) => Math.abs(step - gap) < 1e-6) && Math.abs(gaps[0][i - 1] - gap) < 1e-6, `a gap of ${gap} slits`)
        })
      })
    },
  },
  {
    name: 'lettering: level strokes of one row weigh alike, the lightest a fifth less than the heaviest or half a slit',
    fix: 'a dense character came out at half the weight of its neighbours, as 雨 in 正在下雨',
    check: async () => {
      await ready()
      holds(fc.record({ words: fc.oneof(fc.constantFrom('正在下雨', '冬天来了', '生日快乐', '南风过境'), text(2, 4)), style: fc.constantFrom(...styles.filter((name) => !('full' in HANDS[name]))) }), 30, ({ words, style }) => {
        const { letters } = drawWord(words, style, 1, 0)
        if (!letters.some(({ thin }) => thin)) return
        const [least, most] = reach(letters.filter(({ thin }) => thin).map(({ thin, slit }) => thin / slit))
        assert(most <= Math.max(least + 0.5, least / 0.8) + 1e-6, `from ${least} to ${most} slits`)
      })
    },
  },
  {
    name: 'lettering: a dot at the head of a character stands within six slits of the stroke under it',
    fix: 'the dot of 过 stood nine slits over the stroke under it, which was set half way down',
    check: async () => {
      await ready()
      holds(fc.record({ word: fc.constantFrom('过', '话', '说', '这', '话说', '过'), weight: fc.constantFrom(0.8, 1) }), 12, ({ word, weight }) => {
        for (const letter of drawWord(word, 'block', weight, 0).letters) {
          const boxes = letter.shapes.map(({ outlines }) => {
            const points = traced(outlines).flat()
            return { x: reach(points.map(([x]) => x)), y: reach(points.map(([, y]) => y)) }
          })
          const [left] = endsOf([letter], 0)
          const [head] = endsOf([letter], 1)
          const dot = boxes.filter(({ x, y }) => y[0] < head + letter.slit && x[1] - x[0] < 5 && Math.abs(x[1] - x[0] - (y[1] - y[0])) < 0.5).sort((a, b) => a.x[0] - b.x[0])[0]
          assert(dot && dot.x[0] < left + 6, `no dot at the head of ${word}`)
          const under = Math.min(...boxes.filter(({ x, y }) => y[0] > dot.y[1] - 0.01 && x[0] < dot.x[1] && x[1] > dot.x[0]).map(({ y }) => y[0]))
          assert(under - dot.y[1] < 6 * letter.slit, `${(under - dot.y[1]) / letter.slit} slits under the dot of ${word}`)
        }
      })
    },
  },
  {
    name: 'lettering: a leg that starts from a stem shows on its own side of it only',
    fix: 'the far half of a leg of 不 and 来 came out as a splinter on the other side of the stem',
    check: () => {
      const leg = fc.record({ hand: fc.constantFrom<HandName>('full', 'octa'), way: fc.constantFrom(-1, 1), across: fc.integer({ min: 3, max: 9 }), down: fc.integer({ min: 6, max: 14 }), weight: fc.integer({ min: 2, max: 6 }), bend: fc.integer({ min: 0, max: 3 }) })
      holds(leg, 300, ({ hand, way, across, down, weight, bend }) => {
        const foot = 4 + bend + down
        const [near] = reach(traced([legOf(HANDS[hand], [10, 4], 4 + bend, [10 + way * across, foot], weight, 3, 2, true, foot + 6)]).flat().map(([x]) => way * (x - 10)))
        assert(near >= -1e-6, `${-near} past the middle of the stem`)
      })
    },
  },
  {
    name: 'lettering: strokes that swell keep a slit between them, inside their box and at most as heavy as they may be',
    fix: 'no past bug: written with the filled hands',
    check: () => {
      const bar = fc.record({ row: fc.integer({ min: 0, max: 5 }), from: fc.integer({ min: 0, max: 6 }), long: fc.integer({ min: 4, max: 14 }) })
      holds(fc.uniqueArray(bar, { minLength: 1, maxLength: 6, selector: ({ row }) => row }), 200, (bars) => {
        const [slit, most, reachOf] = [0.6, 6, { low: [0, 0] as [number, number], high: [20, 20] as [number, number] }]
        const blocks = bars.map(({ row, from, long }): Block => ({ low: [from, row * 3.3 + 1], high: [from + long, row * 3.3 + 2.5], across: 1 }))
        const before = blocks.map(({ low, high }) => high[1] - low[1])
        swell(blocks, slit, slit / 2, [most, most], reachOf)
        blocks.forEach((one, i) => {
          assert(one.low[1] >= -1e-6 && one.high[1] <= 20 + 1e-6 && one.high[1] - one.low[1] <= most + 1e-6, 'a stroke leaves its box or is too heavy')
          assert(one.high[1] - one.low[1] >= before[i] - 1e-6, 'a stroke got thinner')
          blocks.forEach((two) => {
            if (one === two || one.low[1] > two.low[1] || Math.min(one.high[0], two.high[0]) - Math.max(one.low[0], two.low[0]) < 0.2) return
            assert(two.low[1] - one.high[1] >= slit - 1e-6, `${two.low[1] - one.high[1]} between two strokes`)
          })
        })
      })
    },
  },
  {
    name: 'lettering: a part drawn the same on both sides is still so once it is opened up',
    fix: 'a stem drawn in the middle of its part came out beside it, as in 而',
    check: () => {
      const half = fc.record({ off: fc.integer({ min: 1, max: 9 }), from: fc.integer({ min: 0, max: 10 }), long: fc.integer({ min: 3, max: 12 }) })
      holds(fc.record({ sides: fc.array(half, { minLength: 1, maxLength: 3 }), level: fc.integer({ min: 0, max: 20 }) }), 300, ({ sides, level }) => {
        const upright = (x: number, from: number, to: number) => ({ kind: 'stroke' as const, points: [[x, from], [x, to]] as [number, number][] })
        const part: Component = {
          name: 'part',
          columns: 2,
          rows: 2.2,
          bones: [upright(1, 0, 2.2), { kind: 'stroke', points: [[0, level / 10], [2, level / 10]] }, ...sides.flatMap(({ off, from, long }) => [-1, 1].map((side) => upright(1 + (side * off) / 10, from / 10, (from + long) / 10)))],
        }
        const { bones, columns } = opened(part)
        const xs = bones.map((bone) => Number(bone.kind === 'stub' ? bone.x : bone.points[0][0]))
        assert(Math.abs(xs[0] - columns / 2) < 0.002, `the stem stands at ${xs[0]} of ${columns}`)
        sides.forEach((_, i) => assert(Math.abs(xs[2 + 2 * i] + xs[3 + 2 * i] - columns) < 0.002, `${xs[2 + 2 * i]} and ${xs[3 + 2 * i]} of ${columns}`))
      })
    },
  },
  {
    name: 'lettering: a character that no face has is named every time, and one that a face has is drawn',
    fix: 'an emoji in the Latin line was left out without a word, and one in the word was named only the first time it was drawn',
    check: async () => {
      await ready()
      const named = (words: string, lean: number) => withMissing([words], () => letteringTool.run(buildToolRequest(letteringTool, { seed: 1, inputs: { words, latin: '' }, parameters: { 'lettering.lean': lean } }))).missing.join('')
      for (const lean of [0, 0.1, 0.2]) assert(named('大🎄', lean) === '🎄', `${named('大🎄', lean)} named for 🎄 in the word, lean ${lean}`)
      const missing = (latin: string) => withMissing([latin], () => letteringTool.run(buildToolRequest(letteringTool, { seed: 1, inputs: { words: '大排档', latin }, parameters: {} }))).missing.join('')
      holds(fc.constantFrom('🎄', '🙂', 'ب'), 5, (char) => assert(missing(`A${char}B`) === char && missing(char) === char, `${missing(`A${char}B`)} named for ${char}`))
      assert(!missing('OPEN UNTIL FOUR'), 'a character that is drawn is named')
    },
  },
]
