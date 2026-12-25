import { buildToolRequest } from '../../src/tools/request'
import { typeRingsTool } from '../../src/tools/type-rings'
import { swingInner } from '../../src/layout-editor/moves'
import type { AxisPage, ResolvedElement } from '../../src/page/types'
import { readToolAsset } from '../toolAssets'
import { assert, fc, holds, type Property } from './harness'
import { frameCount, setSeconds } from '../../src/tools/timeline'
import { read } from './page-motion'

const FACE = 'rings.face'
const asked = fc.record({
  ring: fc.constantFrom('HO', 'OUT', '回声', 'ONCE MORE', 'A', ''),
  ball: fc.constantFrom('HO', '听', 'ABC', ''),
  letters: fc.integer({ min: 8, max: 48 }).map((half) => half * 2),
  size: fc.integer({ min: 0, max: 60 }).map((share) => share / 100),
  bounce: fc.constantFrom(0, 0.5, 1),
  ratio: fc.constantFrom('4:5' as const, '9:16' as const, '16:9' as const),
})
type Asked = typeof asked extends fc.Arbitrary<infer T> ? T : never

const draw = ({ ring, ball, letters, size, bounce, ratio }: Asked, push: number) =>
  typeRingsTool.run(buildToolRequest(typeRingsTool, { seed: 1, ratio, inputs: { ring, ball }, parameters: { 'rings.push': push, 'rings.letters': letters, 'rings.ball': size, 'rings.bounce': bounce, 'rings.shade': 0 } })).svg

/** Where the rings stand (their scales), and where each outline of the ball's letters starts, well inside its edge. */
function standing(svg: string, reach: number) {
  const rings = [...svg.matchAll(/scale\(([\d.]+)\)/g)].map(([, scale]) => Number(scale)).sort((a, b) => a - b)
  const [cx, cy] = (/translate\(([\d.]+) ([\d.]+)\)/.exec(svg) ?? /<circle cx="([\d.]+)" cy="([\d.]+)"/.exec(svg) ?? ['', '0', '0']).slice(1).map(Number)
  const skin = /<\/circle>|<circle[^>]*\/><path d="([^"]*)"/.exec(svg)?.[1] ?? ''
  const starts = [...skin.matchAll(/M\s*(-?[\d.]+)[ ,]*(-?[\d.]+)/g)].map(([, x, y]) => [Number(x) - cx, Number(y) - cy]).filter(([x, y]) => Math.hypot(x, y) < reach)
  return { rings, starts }
}

export const properties: Property[] = [
  {
    name: 'type rings: pushed out by a whole ring the picture is the same again, and just before it is all but there',
    fix: 'no past bug: written with the tool',
    check: async () => {
      await typeRingsTool.prepareFor?.({ [FACE]: 'heavy' }, readToolAsset, { ring: 'HOUTNCEMRA回声', ball: 'HO听ABC' })
      holds(fc.record({ given: asked, quarter: fc.integer({ min: 0, max: 3 }), rings: fc.integer({ min: 1, max: 8 }) }), 40, ({ given, quarter, rings }) => {
        assert(draw(given, quarter / 4) === draw(given, quarter / 4 + rings), `${rings} rings on is another picture`)
        const short = 1600
        const [end, start] = [0.99999, 1].map((push) => standing(draw(given, push), short * given.size * 0.8))
        // The outermost ring may have just gone, the one behind the ball just come.
        for (const scale of start.rings.slice(1, -1)) assert(end.rings.some((other) => Math.abs(other - scale) < 0.001 * scale), `no ring at ${scale} just before it closes`)
        for (const [x, y] of start.starts) assert(end.starts.some(([a, b]) => Math.hypot(a - x, b - y) < 1), 'a letter on the ball jumps where the loop closes')
      })
    },
  },
  {
    name: 'type rings: one press moves it by whole rings, from any push, to the last frame',
    fix: 'no past bug: written with the tool',
    check: () =>
      holds(fc.record({ push: fc.integer({ min: 0, max: 1200 }).map((share) => share / 100), seconds: fc.integer({ min: 1, max: 12 }), fps: fc.constantFrom(4, 8, 10, 12, 30), after: fc.integer({ min: 1, max: 12 }) }), 200, ({ push, seconds, fps, after }) => {
        const page: AxisPage = { format: 'axis/2', elements: [{ id: 'art-1', tool: 'type-rings', parameters: { 'rings.push': push } }], timeline: { seconds, fps, ease: 'out', tracks: [] } }
        const graphic = read(page).elements[0] as Extract<ResolvedElement, { kind: 'graphic' }>
        const swung = read(swingInner(page, read(page).timeline, graphic)).timeline
        const [{ keys }] = swung.tracks
        const [first, last] = [keys[0], keys[keys.length - 1]]
        const whole = (value: number) => Math.abs(value - Math.round(value)) < 1e-6
        assert(whole(Number(first.value) - push) && whole(Number(last.value) - Number(first.value)) && Number(last.value) > Number(first.value), `from ${push} it goes ${first.value} to ${last.value}`)
        assert(Math.abs(last.t - (1 - 1 / frameCount(swung))) < 1e-6, 'it starts back before the last frame')
        assert(keys.every(({ value }, i) => i === 0 || Number(value) >= Number(keys[i - 1].value)), 'the rings go back in')
        const longer = setSeconds(swung, after)
        assert(Math.abs(longer.tracks[0].keys.at(-1)!.t - (1 - 1 / frameCount(longer))) < 1e-6, `at ${after} seconds it starts back before the last frame`)
      }),
  },
]
