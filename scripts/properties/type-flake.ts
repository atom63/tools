import { buildToolRequest } from '../../src/tools/request'
import { flakeAt, TURNS, typeFlakeTool } from '../../src/tools/type-flake'
import { readToolAsset } from '../toolAssets'
import { assert, fc, holds, type Property } from './harness'

const asked = fc.record({
  word: fc.constantFrom('SNOW', '大雪', 'I', 'BLOOMS', ''),
  arms: fc.integer({ min: 4, max: 8 }),
  twigs: fc.constantFrom(0, 1),
  ratio: fc.constantFrom('4:5' as const, '16:9' as const),
})
type Asked = typeof asked extends fc.Arbitrary<infer T> ? T : never

const draw = ({ word, arms, twigs, ratio }: Asked, turn: number, lines: number) =>
  typeFlakeTool.run(buildToolRequest(typeFlakeTool, { seed: 1, ratio, inputs: { word }, parameters: { 'flake.turn': turn, 'flake.arms': arms, 'flake.lines': lines, 'flake.twigs': twigs } })).svg

/** The flake as it lies on the page: every part's drawing at the angle it is seen at, in order round the page. */
function lying(svg: string) {
  const turned = Number(/translate\([^)]*\) rotate\((-?[\d.]+)\)/.exec(svg)![1])
  const size = Number(/scale\(([\d.]+)\)/.exec(svg)![1])
  const parts = [...svg.matchAll(/<path d="([^"]*)" transform="rotate\((-?[\d.]+)\)"/g)].map(([, d, angle]) => ({ d, angle: Math.round((Number(angle) + turned) * 10 + 36000) % 3600 }))
  return JSON.stringify([size, parts.sort((a, b) => a.angle - b.angle || a.d.localeCompare(b.d))])
}

const words = { word: 'SNOWILMB大雪G' }
export const properties: Property[] = [
  {
    name: 'type flake: three turns on it is the same picture, and a turn ends as the next one begins',
    fix: 'no past bug: written with the tool',
    check: async () => {
      await typeFlakeTool.prepareFor?.({}, readToolAsset, words)
      holds(fc.record({ given: asked, turn: fc.integer({ min: 0, max: 8 }), rounds: fc.integer({ min: 1, max: 3 }) }), 40, ({ given, turn, rounds }) => {
        assert(lying(draw(given, turn, 0)) === lying(draw(given, turn + TURNS * rounds, 0)), `${TURNS * rounds} turns on is another picture`)
        assert(lying(draw(given, turn + 0.999, 0)) === lying(draw(given, turn + 1, 0)), 'the flake jumps where a turn ends')
        const pens = [0, TURNS].map((at) => draw(given, at, 13).match(/stroke-width="[\d.]+"/g)!.join())
        assert(pens[0] === pens[1], 'the lines jump where the loop closes')
      })
    },
  },
  {
    name: 'type flake: each change gives every arm another face, and it never turns back',
    fix: 'no past bug: written with the tool',
    check: () => {
      for (let arms = 4; arms <= 8; arms += 1) {
        // The arm keeps its place in the drawing, so its letters differ once the faces have changed.
        const arm = (turn: number, word = 'SNOW') => [...draw({ word, arms, twigs: 0, ratio: '4:5' }, turn, 0).matchAll(/<path d="([^"]*)" transform="rotate/g)].map(([, d]) => d)
        for (let turn = 0; turn < TURNS; turn += 1) {
          const [before, after] = [arm(turn), arm(turn + 1)]
          if (arms === 6) assert(arm(turn, '雪').every((d, i) => d !== arm(turn + 1, '雪')[i]) && lying(draw({ word: '雪', arms, twigs: 0, ratio: '4:5' }, turn, 0)) !== lying(draw({ word: '雪', arms, twigs: 0, ratio: '4:5' }, turn + 1, 0)), `a Han word keeps its faces in turn ${turn + 1}`)
          before.forEach((d, i) => assert(d !== after[i], `with ${arms} arms, arm ${i} keeps its face in turn ${turn + 1}`))
        }
      }
      for (let i = 0; i < 1200; i += 1) assert(flakeAt((i + 1) / 100).turned >= flakeAt(i / 100).turned - 1e-9, `it turns back at ${i / 100}`)
    },
  },
]
