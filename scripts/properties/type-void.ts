import { parsePath } from '../../src/shape/path'
import { buildToolRequest } from '../../src/tools/request'
import { SHAPES, typeVoidTool } from '../../src/tools/type-void'
import { readToolAsset } from '../toolAssets'
import { assert, fc, holds, type Property } from './harness'

const asked = fc.record({
  word: fc.constantFrom('OPEN SPACE', 'MOON', '下雨了 别出门', 'I', 'A LONGER WORD', 'gym 3PM', 'OPEN 😀'),
  shape: fc.constantFrom('circle', 'square', 'flower', 'star', 'diamond'),
  size: fc.integer({ min: 20, max: 75 }).map((share) => share / 100),
  away: fc.constantFrom(0, 0.5, 1),
  orbit: fc.integer({ min: 0, max: 99 }).map((share) => share / 100),
  look: fc.constantFrom('letters', 'cells'),
  ratio: fc.constantFrom('4:5' as const, '16:9' as const, '9:16' as const),
})
type Asked = typeof asked extends fc.Arbitrary<infer T> ? T : never

const draw = ({ word, shape, size, away, orbit, look, ratio }: Asked, more = 0) =>
  typeVoidTool.run(buildToolRequest(typeVoidTool, {
    seed: 1, ratio, inputs: { word },
    parameters: { 'void.shape': shape, 'void.size': size, 'void.away': away, 'void.orbit': orbit + more, 'void.look': look },
  }))
const prepare = () => typeVoidTool.prepareFor?.({}, readToolAsset, { word: 'OPENSPACEMOON下雨了别出门ILGRWDgym3' })

export const properties: Property[] = [
  {
    name: 'type void: once round is the same picture, and every number in it is one',
    fix: 'no past bug: written with the tool',
    check: async () => {
      await prepare()
      holds(fc.record({ given: asked, rounds: fc.integer({ min: 1, max: 3 }) }), 60, ({ given, rounds }) => {
        const still = draw({ ...given, orbit: 0 }).svg
        assert(still === draw({ ...given, orbit: 0 }, rounds).svg, `${rounds} rounds on is another picture`)
        assert(!/NaN|undefined|Infinity/.test(still + draw(given).svg), 'a number is missing')
      })
    },
  },
  {
    name: 'type void: every letter is on the page and none reaches into the empty shape',
    fix: 'no past bug: written with the tool',
    check: async () => {
      await prepare()
      holds(asked, 60, (given) => {
        const { svg, width, height, stats } = draw({ ...given, look: 'letters' })
        const drawn = [...svg.matchAll(/<path d="([^"]+)"/g)].map(([, d]) => parsePath(d)!.flatMap(({ points }) => points as { x: number; y: number }[]))
        const letters = [...given.word.replace(/[ 😀]/gu, '')].length
        assert(drawn.length === stats.glyphCount && drawn.length >= Math.max(6, letters), `${drawn.length} letters of ${given.word}`)
        const [short, radius] = [Math.min(width, height), Math.min(width, height) * 0.46 * given.size]
        for (const { x, y } of drawn.flat()) {
          assert(Math.min(x, y, width - x, height - y) > short * 0.04, `a letter leaves its cell at ${x}, ${y}`)
          const [dx, dy] = [x - stats.voidX, y - stats.voidY]
          assert(Math.hypot(dx, dy) > radius * SHAPES[given.shape](Math.atan2(dx, -dy)), `a letter stands in the empty shape at ${x}, ${y}`)
        }
      })
    },
  },
]
