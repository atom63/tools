import { buildToolRequest } from '../../src/tools/request'
import { assert, fc, holds, type Property } from './harness'
import { option, prepareTools, sampleKey, stop, tool, toolSeed } from './harness-tools'

async function contour() {
  await prepareTools()
  return tool('contour')
}

export const properties: Property[] = [
  {
    name: 'contour ripple: every Spread step moves the rings, at any level count',
    fix: 'fix(contour): make every ripple Spread step move the rings',
    check: async () => {
      const t = await contour()
      const spreads = t.parameters.find((p) => p.id === 'contour.spread')
      if (spreads?.kind !== 'range') throw new Error('contour.spread is not a slider')
      const steps = Math.round((spreads.max - spreads.min) / spreads.step)
      const settings = fc.record({
        seed: toolSeed,
        subject: sampleKey,
        levels: stop(t, 'contour.levels'),
        style: option(t, 'contour.style'),
        step: fc.integer({ min: 0, max: steps - 1 }),
      })
      holds(settings, 25, (s) => {
        const at = (i: number) =>
          t.run(
            buildToolRequest(t, {
              seed: s.seed,
              inputs: { subject: s.subject },
              parameters: {
                'contour.source': 'ripple',
                'contour.levels': s.levels,
                'contour.style': s.style,
                'contour.relief': 0,
                'contour.spread': Number((spreads.min + i * spreads.step).toFixed(6)),
              },
            }),
          ).svg
        assert(at(s.step) !== at(s.step + 1), `Spread step ${s.step} → ${s.step + 1} drew the same rings`)
      })
    },
  },
  {
    name: 'contour ripple: rings on water carry no summit, elevation labels or contour interval, image or not',
    fix: 'fix(contour): a missing image under the ripple source no longer draws a summit',
    check: async () => {
      const t = await contour()
      const settings = fc.record({
        seed: toolSeed,
        subject: fc.oneof(sampleKey, fc.constant('upload:does-not-exist')),
        levels: stop(t, 'contour.levels'),
        style: option(t, 'contour.style'),
        spread: stop(t, 'contour.spread'),
        relief: stop(t, 'contour.relief'),
      })
      holds(settings, 25, (s) => {
        const output = t.run(
          buildToolRequest(t, {
            seed: s.seed,
            inputs: { subject: s.subject },
            parameters: {
              'contour.source': 'ripple',
              'contour.levels': s.levels,
              'contour.style': s.style,
              'contour.spread': s.spread,
              'contour.relief': s.relief,
            },
          }),
        )
        assert(output.stats.labels === 0, `${output.stats.labels} elevation labels on ripples`)
        assert(!output.svg.includes('等高距'), 'the caption gives a contour interval for ripples')
      })
    },
  },
]
