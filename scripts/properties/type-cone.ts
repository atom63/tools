import { buildToolRequest } from '../../src/tools/request'
import { FACES, letterOf, loadTypeFace, type TypeFace } from '../../src/tools/pieces/bend'
import { tierTurn, typeConeTool } from '../../src/tools/type-cone'
import { readToolAsset } from '../toolAssets'
import { assert, fc, holds, type Property } from './harness'

const asked = fc.record({
  words: fc.constantFrom('ROCK AROUND THE TREE', '一层 一层 往上爬', 'A', 'A B C D E F G H I J', 'TREE', ''),
  top: fc.constantFrom('*', '!', ''),
  taper: fc.constantFrom(0, 0.4, 1),
  tilt: fc.integer({ min: 0, max: 40 }).map((share) => share / 100),
  band: fc.constantFrom(0.2, 0.55, 0.9),
  ratio: fc.constantFrom('4:5' as const, '9:16' as const, '16:9' as const),
})
type Asked = typeof asked extends fc.Arbitrary<infer T> ? T : never

const draw = ({ words, top, taper, tilt, band, ratio }: Asked, turn: number, lines: number) =>
  typeConeTool.run(buildToolRequest(typeConeTool, { seed: 1, ratio, inputs: { words, top }, parameters: { 'cone.turn': turn, 'cone.taper': taper, 'cone.tilt': tilt, 'cone.band': band, 'cone.lines': lines } })).svg

export const properties: Property[] = [
  {
    name: 'type cone: a whole number of half turns on it is the same picture, and the words are back in place before the loop closes',
    fix: 'no past bug: written with the tool',
    check: async () => {
      await typeConeTool.prepareFor?.({}, readToolAsset, { words: 'ROCKAUNDTHEBFGIJ一层往上爬', top: '!' })
      holds(fc.record({ given: asked, quarter: fc.integer({ min: 0, max: 3 }), turns: fc.integer({ min: 1, max: 7 }) }), 40, ({ given, quarter, turns }) => {
        assert(draw(given, quarter / 4, 13) === draw(given, quarter / 4 + turns, 13), `${turns} half turns on is another picture`)
        assert(draw(given, 0.98, 0) === draw(given, 0, 0), 'a word is still on its way when the loop closes')
      })
    },
  },
  {
    name: 'type cone: every tier sets off after the one above it, never turns back, and has made whole turns where the number is whole',
    fix: 'no past bug: written with the tool',
    check: () =>
      holds(fc.record({ tiers: fc.integer({ min: 1, max: 8 }), whole: fc.integer({ min: 0, max: 7 }), at: fc.integer({ min: 0, max: 99 }) }), 200, ({ tiers, whole, at }) => {
        for (let tier = 0; tier < tiers; tier += 1) {
          const now = tierTurn(whole + at / 100, tier, tiers)
          assert(tierTurn(whole, tier, tiers) === whole, `tier ${tier} is not at rest at ${whole}`)
          assert(tierTurn(whole + (at + 1) / 100, tier, tiers) >= now - 1e-9, `tier ${tier} turns back`)
          assert(tier === 0 || now <= tierTurn(whole + at / 100, tier - 1, tiers) + 1e-9, `tier ${tier} is ahead of the one above it`)
        }
      }),
  },
  {
    name: 'type cone, type flake: in every face a ! is a mere stroke and a letter with arms is not',
    fix: 'the E, F, L and T of the narrow face were taken for strokes, so they stood thin between letters drawn out wide',
    check: async () => {
      for (const face of Object.keys(FACES) as TypeFace[]) {
        await loadTypeFace(face, readToolAsset, 'EFLTCHI!')
        for (const char of 'EFLTCH') assert(letterOf(char, face)?.stroke === false, `${char} of ${face} is taken for a stroke`)
        assert(letterOf('!', face)?.stroke === true, `! of ${face} is not taken for a stroke`)
      }
    },
  },
]
