import { drawChart, KINDS, type Look } from '../../src/tools/data-chart/layouts'
import { readRows, readTimes, sideBySide, ticks } from '../../src/tools/data-chart/rows'
import { loadVoice, VOICES, type Voice } from '../../src/tools/data-chart/type'
import { readToolAsset } from '../toolAssets'
import { assert, fc, holds, type Property } from './harness'

const CELLS = ['灯塔', 'Lighthouse', '老邮局 Old Post Office', 'Room B', 'I', '31 杯', '0:47.3', '05:40', '12', '1,200 kg', '没有鼓手的鼓组']
const voice = fc.constantFrom(...(Object.keys(VOICES) as Voice[]))
const look = fc.record({ voice, down: fc.boolean(), solid: fc.boolean(), line: fc.integer({ min: 0, max: 16 }), size: fc.double({ min: 0.4, max: 1, noNaN: true }) })
const colors = { ground: '#fefefe', ink: '#111111', accent: '#e40516', secondary: '#1077c5' }
const frame = fc.record({ w: fc.integer({ min: 200, max: 1600 }), h: fc.integer({ min: 200, max: 2000 }) })
const load = () => Promise.all((Object.keys(VOICES) as Voice[]).map((one) => loadVoice(one, CELLS.concat('0123456789:.·'), readToolAsset)))
const boxes = (body: string, fill: string) => [...body.matchAll(/<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)" fill="([^"]+)" \/>/g)].filter((found) => found[5] === fill).map((found) => found.slice(1, 5).map(Number))
const whole = (one: Omit<Look, 'grow' | 'colors'>): Look => ({ ...one, grow: 1, colors })

export const properties: Property[] = [
  {
    name: 'data chart: whatever the rows, the structure and the frame, no type runs out of the frame',
    fix: 'no past bug: written with the tool',
    check: async () => {
      await load()
      const row = fc.record({ sign: fc.constantFrom('', '', '*', '#'), cells: fc.array(fc.constantFrom(...CELLS), { minLength: 1, maxLength: 5 }) })
      holds(fc.record({ rows: fc.array(row, { minLength: 1, maxLength: 12 }), kind: fc.constantFrom(...KINDS), look, frame }), 250, ({ rows, kind, look, frame }) => {
        const text = rows.map(({ sign, cells }) => sign + cells.join('  ')).join('\n')
        const { over, body } = drawChart(kind, readRows(text), frame.w, frame.h, whole(look))
        assert(!/NaN|Infinity/.test(body), `${kind}: draws no number`)
        // A comma hangs under the line it stands on.
        assert(over <= Math.min(frame.w, frame.h) * 0.012, `${kind}: ${over} px over`)
      })
    },
  },
  {
    name: 'data chart: bars are as long as their numbers, and a time bar lies where its times are',
    fix: 'no past bug: written with the tool',
    check: async () => {
      await load()
      holds(fc.record({ amounts: fc.array(fc.integer({ min: 1, max: 900 }), { minLength: 2, maxLength: 9 }), look, frame }), 100, ({ amounts, look, frame }) => {
        const one = whole({ ...look, solid: true, line: 0 })
        const long = boxes(drawChart('bars', readRows(amounts.map((amount) => `I  ${amount}`).join('\n')), frame.w, frame.h, one).body, colors.ink).map(([, , w, h]) => (look.down ? h : w))
        assert(long.length === amounts.length, `${long.length} bars for ${amounts.length} numbers`)
        const most = amounts.indexOf(Math.max(...amounts))
        amounts.forEach((amount, i) => assert(Math.abs(long[i] / long[most] - amount / amounts[most]) < 0.01, `${amount} is drawn ${long[i]} beside ${long[most]} for ${amounts[most]}`))
      })
      const span = fc.record({ from: fc.integer({ min: 0, max: 80 }), long: fc.integer({ min: 12, max: 40 }) })
      holds(fc.record({ spans: fc.array(span, { minLength: 2, maxLength: 7 }), look, frame }), 100, ({ spans, look, frame }) => {
        const first = Math.min(...spans.map(({ from }) => from))
        const all = Math.max(...spans.map(({ from, long }) => from + long)) - first
        // Marked bars take a colour that no line has.
        const drawn = boxes(drawChart('timeline', readRows(spans.map(({ from, long }) => `* ${from}-${from + long}  I`).join('\n')), frame.w, frame.h, whole({ ...look, solid: true })).body, colors.accent)
        assert(drawn.length === spans.length, `${drawn.length} bars for ${spans.length} spans`)
        const scale = (look.down ? drawn[0][3] : drawn[0][2]) / spans[0].long
        const start = (look.down ? drawn[0][1] : drawn[0][0]) - (spans[0].from - first) * scale
        spans.forEach(({ from, long }, i) => {
          const [at, size] = look.down ? [drawn[i][1], drawn[i][3]] : [drawn[i][0], drawn[i][2]]
          assert(Math.abs(at - start - (from - first) * scale) < 0.02 * all * scale && Math.abs(size - long * scale) < 0.02 * all * scale, `${from} to ${from + long} lies at ${at}, ${size} long`)
        })
      })
    },
  },
  {
    name: 'data chart: a clock runs on past midnight, its scale is round and spans side by side never overlap',
    fix: 'no past bug: written with the tool',
    check: () => {
      const night = readTimes(['23:30-1:00', '1:15', '2:00-3:30'])
      assert(JSON.stringify(night.spans) === JSON.stringify([{ from: 1410, to: 1500 }, { from: 1515, to: 1515 }, { from: 1560, to: 1650 }]), `reads ${JSON.stringify(night.spans)}`)
      const years = readTimes(['1998-2004', '2001'])
      assert(!years.clock && years.spans[0]!.to === 2004, 'a span of years is not read')
      holds(fc.record({ from: fc.integer({ min: 0, max: 5000 }), long: fc.integer({ min: 1, max: 9000 }), clock: fc.boolean(), most: fc.integer({ min: 2, max: 13 }) }), 300, ({ from, long, clock, most }) => {
        const at = ticks(from, from + long, clock, most)
        assert(at.length <= most && at.every((tick) => tick >= from - 1e-6 && tick <= from + long + 1e-6), `${at.length} ticks of ${most}: ${at}`)
      })
      holds(fc.array(fc.record({ from: fc.integer({ min: 0, max: 50 }), long: fc.integer({ min: 0, max: 20 }) }), { minLength: 1, maxLength: 12 }), 300, (given) => {
        const spans = given.map(({ from, long }) => ({ from, to: from + long }))
        const columns = sideBySide(spans)
        spans.forEach((a, i) => spans.forEach((b, j) => assert(i >= j || columns[i] !== columns[j] || a.to <= b.from || b.to <= a.from, 'two spans lie on each other')))
      })
    },
  },
]
