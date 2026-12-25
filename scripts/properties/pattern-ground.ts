import { photoPalettes } from '../../src/tools/image/palettes'
import { patternGroundTool } from '../../src/tools/pattern-ground'
import { buildToolRequest } from '../../src/tools/request'
import { readToolAsset } from '../toolAssets'
import { assert, fc, holds, type Property } from './harness'

const asked = fc.record({
  kind: fc.constantFrom('stripes', 'braid', 'rings', 'parts', 'strata'),
  word: fc.constantFrom('', 'SEA', '夜', '回声', 'GO ON', '🙂'),
  count: fc.integer({ min: 2, max: 16 }),
  fine: fc.integer({ min: 1, max: 12 }),
  weight: fc.constantFrom(0.15, 0.5, 0.85),
  change: fc.constantFrom(0, 0.5, 1),
  palette: fc.constantFrom(...photoPalettes.map(({ id }) => id)),
  ratio: fc.constantFrom('4:5' as const, '16:9' as const, '9:16' as const),
  seed: fc.integer({ min: 1, max: 99 }),
})
type Asked = typeof asked extends fc.Arbitrary<infer T> ? T : never

const draw = ({ kind, word, count, fine, weight, change, palette, ratio, seed }: Asked, shift: number) =>
  patternGroundTool.run(buildToolRequest(patternGroundTool, {
    seed, ratio, inputs: { word },
    parameters: { 'pattern.kind': kind, 'pattern.count': count, 'pattern.fine': fine, 'pattern.weight': weight, 'pattern.change': change, 'pattern.shift': shift, 'palette.preset': palette },
  })).svg

const colours = (svg: string) => new Set([...svg.matchAll(/(?:fill|stroke)="(#[0-9a-f]+)"/gi)].map(([, color]) => color.toLowerCase()))

export const properties: Property[] = [
  {
    name: 'pattern ground: shifted by whole numbers it is the same picture, and every number in it is one',
    fix: 'no past bug: written with the tool',
    check: async () => {
      await patternGroundTool.prepareFor?.({}, readToolAsset, { word: 'SEAGON夜回声🙂' })
      holds(fc.record({ given: asked, rounds: fc.integer({ min: 1, max: 6 }) }), 60, ({ given, rounds }) => {
        const still = draw(given, 0)
        assert(still === draw(given, rounds), `${rounds} on is another picture`)
        assert(still !== draw(given, 0.4), 'it stands still')
        assert(!/NaN|undefined|Infinity/.test(still), 'a number is missing')
      }, { examples: [{ given: { kind: 'braid', word: '', count: 2, fine: 1, weight: 0.15, change: 0, palette: 'studio-white', ratio: '4:5', seed: 1 }, rounds: 6 }] })
    },
  },
  {
    name: 'pattern ground: the ground round a word shares no colour with it',
    fix: 'no past bug: written with the tool',
    check: async () => {
      await patternGroundTool.prepareFor?.({}, readToolAsset, { word: 'SEA夜' })
      holds(fc.record({ given: asked, word: fc.constantFrom('SEA', '夜') }), 40, ({ given, word }) => {
        if (given.kind === 'stripes' || given.kind === 'strata') return // Told apart by direction and by place.
        const [ground, inside] = draw({ ...given, word }, 0).split('<mask id="word"')
        assert(inside !== undefined, 'the word is not drawn')
        const round = colours(ground)
        // The first rectangle is what the word is drawn on, and the pattern covers all of it.
        const own = [...colours(inside.slice(inside.indexOf('/>', inside.indexOf('<g mask')) + 2))]
        assert(own.length > 0 && own.every((color) => !round.has(color)), `the word shares a colour with the ground round it: ${own.join()} on ${[...round].join()}`)
      })
    },
  },
]
