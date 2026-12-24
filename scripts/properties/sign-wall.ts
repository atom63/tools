import { buildToolRequest } from '../../src/tools/request'
import { assert, fc, holds, type Property } from './harness'
import { option, prepareTools, sampleKey, stop, tool, toolSeed } from './harness-tools'

/** The boards' colours and the glyphs they draw, in order: what flickers when a discrete choice flips. */
const fills = (svg: string) => Array.from(svg.matchAll(/<rect x="[\d.-]+" y="[\d.-]+" width="[\d.-]+" height="[\d.-]+" fill="([^"]+)"/g), (m) => m[1]).join(' ')
const glyphs = (svg: string) => Array.from(svg.matchAll(/<use href="#(s[ab]?w?\d+)"/g), (m) => m[1]).join(' ')

export const properties: Property[] = [
  {
    name: 'sign-wall: animating Skew or gliding the seed before the push only moves boards (no flicker)',
    fix: 'fix(tools): stop Sign Wall flicker in animation',
    check: async () => {
      await prepareTools()
      const t = tool('sign-wall')
      const settings = fc.record({
        seed: toolSeed,
        subject: sampleKey,
        layout: option(t, 'sign.layout'),
        count: stop(t, 'sign.count'),
        skews: fc.tuple(stop(t, 'sign.skew'), stop(t, 'sign.skew')),
        // The next wall starts pushing in at amount 0.12; before that the wall is the start seed's.
        amount: fc.double({ min: 0, max: 0.119, noNaN: true }),
      })
      holds(settings, 30, (s) => {
        const at = (skew: number, amount: number) =>
          t.run(
            buildToolRequest(t, {
              seed: s.seed,
              seedBlend: amount > 0 ? { to: s.seed + 1, amount } : undefined,
              inputs: { subject: s.subject },
              parameters: {
                'sign.layout': s.layout,
                'sign.count': s.count,
                'sign.skew': skew,
              },
            }),
          ).svg
        const base = at(s.skews[0], 0)
        const moved = at(s.skews[1], s.amount)
        assert(fills(moved) === fills(base), `board colours changed between skew ${s.skews[0]} and ${s.skews[1]} (glide ${s.amount})`)
        assert(glyphs(moved) === glyphs(base), `board glyphs changed between skew ${s.skews[0]} and ${s.skews[1]} (glide ${s.amount})`)
      })
    },
  },
]
