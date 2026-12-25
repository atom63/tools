import { drawChart, KINDS, type Look } from '../../src/tools/data-chart/layouts'
import { numberIn, readRows, readTimes, sideBySide, ticks, timesAt, type TimeKind, withAmounts } from '../../src/tools/data-chart/rows'
import { loadVoice, VOICES, type Voice } from '../../src/tools/data-chart/type'
import { readToolAsset } from '../toolAssets'
import { assert, fc, holds, type Property } from './harness'

const CELLS = ['灯塔', 'Lighthouse', '老邮局 Old Post Office', 'Room B', 'I', '31 杯', '0:47.3', '05:40', '12', '1,200 kg', '没有鼓手的鼓组', '19:00-19:10', '19:02', '-8', 'Bus 12', '¥38', '￥38 美式']
const voice = fc.constantFrom(...(Object.keys(VOICES) as Voice[]))
const look = fc.record({ voice, down: fc.boolean(), solid: fc.boolean(), line: fc.integer({ min: 0, max: 16 }) })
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
        // Every character typed is drawn, however little room there is.
        const typed = rows.filter(({ sign }, i) => sign !== '#' || i === rows.findIndex((row) => row.sign === '#')).flatMap(({ cells }) => cells).join('').replace(/\s/g, '').length
        const drawn = body.split('<use ').length - 1
        assert(!rows.some(({ sign }) => sign !== '#') || drawn >= typed, `${kind}: draws ${drawn} characters of ${typed}`)
        // A comma hangs under the line it stands on.
        assert(over <= Math.min(frame.w, frame.h) * 0.012, `${kind}: ${over} px over`)
      })
    },
  },
  {
    name: 'data chart: long sentences are broken into lines and stay readable, with every character and none over the frame',
    fix: 'tool check: a long sentence stayed on one line, and all the type of the chart shrank with it',
    check: async () => {
      const LONG = ['The harbour office opens early and closes when the last boat has left the pier', 'Bring your own cup, the last ones were gone again before noon', '码头办公室一早就开门，等最后一班船离开以后才会关门', '请自己带杯子，这个星期的杯子又被大家用完了']
      await Promise.all((Object.keys(VOICES) as Voice[]).map((one) => loadVoice(one, LONG.concat('0123456789:.·'), readToolAsset)))
      const row = fc.record({ name: fc.constantFrom(...LONG), amount: fc.integer({ min: 1, max: 99 }) })
      const size = fc.record({ w: fc.integer({ min: 700, max: 1400 }), h: fc.integer({ min: 700, max: 1400 }) })
      holds(fc.record({ rows: fc.array(row, { minLength: 2, maxLength: 4 }), kind: fc.constantFrom('table', 'lanes', 'grid', 'bars'), look, frame: size }), 60, ({ rows, kind, look, frame }) => {
        const short = Math.min(frame.w, frame.h)
        const text = rows.map(({ name, amount }) => `${name}  ${amount}`).join('\n')
        // A long heading is set in lines of its own and does not keep the rows small.
        const headed = drawChart(kind, readRows(`# ${LONG[0]}, ${LONG[1]}\n${text}`), frame.w, frame.h, whole(look))
        assert(headed.over <= short * 0.012 && headed.words >= short * 0.014, `${kind} under a heading: ${headed.over} px over, type of ${headed.words} px in ${short}`)
        const { over, body, words } = drawChart(kind, readRows(text), frame.w, frame.h, whole(look))
        assert(over <= short * 0.012, `${kind}: ${over} px over`)
        assert(words >= short * 0.014, `${kind}: type of ${words} px in ${short}`)
        const typed = rows.map(({ name, amount }) => name + amount).join('').replace(/\s/g, '').length
        const drawn = body.split('<use ').length - 1
        assert(drawn >= typed, `${kind}: draws ${drawn} characters of ${typed}`)
      })
    },
  },
  {
    name: 'data chart: an amount said in a long sentence is broken into lines too, its bar as long as its number and its lines clear of the next row',
    fix: 'independent review: `1 200` broken in two was measured as 1, and the lines of an amount ran over the rows beside it',
    check: async () => {
      const tail = 'people came early and stayed until the very last lamp was put out and the doors were shut'
      await Promise.all((Object.keys(VOICES) as Voice[]).map((one) => loadVoice(one, [tail, 'Day', '0123456789'], readToolAsset)))
      const size = fc.record({ w: fc.integer({ min: 500, max: 1600 }), h: fc.integer({ min: 500, max: 1600 }) })
      holds(fc.record({ amounts: fc.array(fc.integer({ min: 200, max: 9000 }), { minLength: 2, maxLength: 14 }), voice, down: fc.boolean(), before: fc.integer({ min: 0, max: 17 }), frame: size }), 60, ({ amounts, voice, down, before, frame }) => {
        const said = (amount: number) => (amount < 1000 ? `${amount}` : `${Math.floor(amount / 1000)} ${String(amount % 1000).padStart(3, '0')}`)
        const words = amounts.map((amount) => `${tail.split(' ').slice(0, before).join(' ')} ${said(amount)} ${tail}`.trim())
        const { body } = drawChart('bars', readRows(words.map((text) => `* Day  ${text}`).join('\n')), frame.w, frame.h, whole({ voice, down, solid: true, line: 0 }))
        const long = boxes(body, colors.accent).map(([, , w, h]) => (down ? h : w))
        const most = amounts.indexOf(Math.max(...amounts))
        amounts.forEach((amount, i) => assert(Math.abs(long[i] / long[most] - amount / amounts[most]) < 0.02, `${amount} is ${long[i]} long beside ${amounts[most]} of ${long[most]}`))
        // After each bar its amount is set, a character at a time.
        const step = frame.h / amounts.length
        const lines = body.split('<rect ').slice(1).map((after, i) => [...after.matchAll(/translate\(\S+ (\S+)\)/g)].slice(0, words[i].replace(/\s/g, '').length).map(([, y]) => Number(y)))
        if (!down) lines.forEach((at, i) => assert(Math.min(...at) > i * step && Math.max(...at) < (i + 1) * step, `row ${i} is set from ${Math.min(...at)} to ${Math.max(...at)} px in rows of ${step}`))
      })
    },
  },
  {
    name: 'data chart: a parted table keeps its middle clear, and one in one half the other half',
    fix: 'no past bug: written with the picture that stands among the rows',
    check: async () => {
      await load()
      const row = fc.array(fc.constantFrom(...CELLS), { minLength: 2, maxLength: 4 })
      holds(fc.record({ rows: fc.array(row, { minLength: 2, maxLength: 8 }), voice, frame }), 150, ({ rows, voice, frame }) => {
        const { over, clear } = drawChart('table', readRows(rows.map((cells) => cells.join('  ')).join('\n')), frame.w, frame.h, { ...whole({ voice, down: false, solid: false, line: 2 }), parted: true })
        assert(over <= Math.min(frame.w, frame.h) * 0.012, `${over} px over`)
        assert(!!clear && clear[1] - clear[0] > frame.w * 0.3, `only ${clear} of ${frame.w} is clear`)
        for (const half of ['start', 'end'] as const) {
          const one = drawChart('table', readRows(rows.map((cells) => cells.join('  ')).join('\n')), frame.w, frame.h, { ...whole({ voice, down: false, solid: false, line: 2 }), half })
          assert(one.over <= Math.min(frame.w, frame.h) * 0.012 && !!one.clear && one.clear[1] - one.clear[0] > frame.w * 0.5, `${half}: ${one.over} px over, ${one.clear} clear`)
        }
      })
    },
  },
  {
    name: 'data chart: bars are as long as their numbers, and a time bar lies where its times are',
    fix: 'no past bug: written with the tool',
    check: async () => {
      await load()
      holds(fc.record({ amounts: fc.array(fc.integer({ min: -900, max: 900 }).filter((amount) => Math.abs(amount) > 20), { minLength: 2, maxLength: 9 }), look, frame }), 100, ({ amounts, look, frame }) => {
        const one = whole({ ...look, solid: true, line: 0 })
        const long = boxes(drawChart('bars', readRows(amounts.map((amount) => `* I  ${amount}`).join('\n')), frame.w, frame.h, one).body, colors.accent).map(([, , w, h]) => (look.down ? h : w))
        assert(long.length === amounts.length, `${long.length} bars for ${amounts.length} numbers`)
        const sizes = amounts.map(Math.abs)
        const most = sizes.indexOf(Math.max(...sizes))
        sizes.forEach((amount, i) => assert(Math.abs(long[i] / long[most] - amount / sizes[most]) < 0.01, `${amount} is drawn ${long[i]} beside ${long[most]} for ${sizes[most]}`))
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
    name: 'data chart: bars are drawn for `Mon 12` as for two columns, and rows without a number are set as a table',
    fix: 'one space or a comma before the number, or no number at all, left the chart without a bar',
    check: async () => {
      await load()
      const amounts = fc.array(fc.integer({ min: 21, max: 900 }), { minLength: 2, maxLength: 9 })
      holds(fc.record({ amounts, by: fc.constantFrom(' ', ', ', '，', '：'), look, frame }), 100, ({ amounts, by, look, frame }) => {
        const draw = (by: string) => drawChart('bars', readRows(amounts.map((amount) => `* I${by}${amount}`).join('\n')), frame.w, frame.h, whole(look)).body
        assert(draw(by) === draw('  '), `"${by}" is not read as two spaces are`)
      })
      const read = (...rows: string[]) => withAmounts(rows.map((row) => row.split('  '))).map((cells) => cells.join('|')).join(' ')
      assert(read('Mon 12 cups', '东京 5 000', '周一，12 杯') === 'Mon|12 cups 东京|5 000 周一|12 杯', 'a name and its number are not told apart')
      for (const rows of [['31 cups in 2024', '9 cups in 2022'], ['Room 11  30', 'Room 12']]) assert(read(...rows) === rows.map((row) => row.replace('  ', '|')).join(' '), `${rows[0]} is cut in two`)
      holds(fc.record({ words: fc.array(fc.constantFrom('Lighthouse', '灯塔', 'I'), { minLength: 1, maxLength: 6 }), look, frame }), 50, ({ words, look, frame }) => {
        const draw = (kind: 'bars' | 'table') => drawChart(kind, readRows(words.join('\n')), frame.w, frame.h, whole(look)).body
        assert(draw('bars') === draw('table'), 'words alone are not a table')
      })
    },
  },
  {
    name: 'data chart: the numbers of lanes that run down stand upright in all of them or in none',
    fix: '`23:00` ran down its lane beside an upright `0:30`',
    check: async () => {
      await load()
      const times = fc.array(fc.record({ hour: fc.integer({ min: 0, max: 23 }), minute: fc.integer({ min: 0, max: 59 }) }), { minLength: 2, maxLength: 7 })
      holds(fc.record({ times, frame }), 100, ({ times, frame }) => {
        const rows = times.map(({ hour, minute }) => `${hour}:${String(minute).padStart(2, '0')}  I`).join('\n')
        const { body } = drawChart('lanes', readRows(rows), frame.w, frame.h, whole({ voice: 'sans', down: true, solid: false, line: 0 }))
        assert(body.split('rotate(').length - 1 === times.length, 'a time lies on its side')
      })
    },
  },
  {
    name: 'data chart: times and numbers are read as they are written, a scale is round and spans side by side never overlap',
    fix: 'no past bug: written with the tool',
    check: async () => {
      await load()
      const reads = (cells: string[], kind: TimeKind, spans: [number, number][]) => {
        const read = readTimes(cells)
        assert(read.kind === kind && JSON.stringify(read.spans.map((span) => span && [span.from, span.to])) === JSON.stringify(spans), `${cells} reads ${JSON.stringify(read)}`)
      }
      reads(['23:30-1:00', '1:15', '2:00-3:30'], 'clock', [[1410, 1500], [1515, 1515], [1560, 1650]])
      reads(['19：00～20：00', '9am-5pm', '1:30 PM'], 'clock', [[1140, 1200], [540, 1020], [810, 810]])
      reads(['1998-2004', '2001', '1,200', '-500'], 'number', [[1998, 2004], [2001, 2001], [1200, 1200], [-500, -500]])
      const day = (year: number, month: number, date: number) => Date.UTC(year, month - 1, date) / 864e5
      reads(['3月5日-8日', '4月2日', 'Mar 20'], 'date', [[day(2024, 3, 5), day(2024, 3, 8)], [day(2024, 4, 2), day(2024, 4, 2)], [day(2024, 3, 20), day(2024, 3, 20)]])
      reads(['2026-03-01', '2026-04-15'], 'date', [[day(2026, 3, 1), day(2026, 3, 1)], [day(2026, 4, 15), day(2026, 4, 15)]])
      reads(['3/14', '4/2-4/9', '12/31/2025'], 'date', [[day(2024, 3, 14), day(2024, 3, 14)], [day(2024, 4, 2), day(2024, 4, 9)], [day(2025, 12, 31), day(2025, 12, 31)]])
      assert(timesAt([['1990', 'Won 3/4 of seats'], ['1995', 'Second']]) === 0 && timesAt([['1', '3/14'], ['2', '4/2']]) === 1, 'a fraction in the words is taken for a date')
      reads(['24/7', '3'], 'number', [[7, 24], [3, 3]])
      for (const [cell, number] of [['0:58.2', 58.2], ['1:02.8', 62.8], ['1.2万', 12000], ['5 000', 5000], ['.5', 0.5], ['−5', -5], ['-¥8', -8], ['1,200 kg', 1200], ['31 杯', 31], ['Bus 12', 12]] as const) assert(numberIn(cell) === number, `${cell} reads ${numberIn(cell)}`)
      assert(ticks(2023, 2025, 'number', 9).join() === '2023,2024,2025', 'years are cut in parts')
      const { body } = drawChart('timeline', readRows('#Hall one\n19:00  I\nTBA  Bo\n20:00-21:00  A'), 800, 600, whole({ voice: 'sans', down: false, solid: false, line: 2 }))
      assert([...body.matchAll(/<use /g)].length >= 'HalloneI19:00TBABoA20:00-21:00'.length, 'a row without a time, or the heading, is left out')
      holds(fc.record({ from: fc.integer({ min: 0, max: 5000 }), long: fc.integer({ min: 1, max: 9000 }), kind: fc.constantFrom('clock' as const, 'date' as const, 'number' as const), most: fc.integer({ min: 2, max: 13 }) }), 300, ({ from, long, kind, most }) => {
        const at = ticks(from, from + long, kind, most)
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
