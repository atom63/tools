import { arrange } from '../../src/tools/pieces/sheetTool'
import { loadWords } from '../../src/tools/pieces/words'
import { readToolAsset } from '../toolAssets'
import { assert, fc, holds, type Property } from './harness'

const ROWS = ['9.10  周五 19:45', '9.11  周六 14:30', '9.12  周日 19:45', '9.13  周一 20:00', '9.14  周二 20:00']
const WORDS = { title: '落地之前', latin: 'Before Landing', note: '南站旧候车厅\n没有座位，请站在白线外', mark: '2' }
/** Under this, in px of a sheet 1600 wide, the rows cannot be read beside the rest. */
const READ = 38

export const properties: Property[] = [
  {
    name: 'overlay sheet: the rows can be read on a low sheet as on a tall one, and nothing on it lies over anything else',
    fix: 'on a page of 16:9 the timetable was a third as large as the small note under it',
    check: async () => {
      await loadWords([...Object.values(WORDS), ...ROWS], readToolAsset)
      const asked = fc.record({ high: fc.integer({ min: 760, max: 2400 }), rows: fc.integer({ min: 1, max: 5 }), without: fc.subarray(['title', 'latin', 'note', 'mark'] as const) })
      holds(asked, 150, ({ high, rows, without }) => {
        const inputs = { ...WORDS, ...Object.fromEntries(without.map((field) => [field, ''])), list: ROWS.slice(0, rows).join('\n') }
        const { sets, over } = arrange(inputs, 1600, high)
        const least = Math.min(...sets.slice(-2 * rows).flatMap(({ runs }) => runs.map(({ size }) => size)))
        assert(least >= READ, `the rows are set at ${least}`)
        assert(over < 4, `the words leave the sheet by ${over}`)
        sets.forEach(({ box: a }, i) =>
          sets.slice(i + 1).forEach(({ box: b }) => assert(Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) < 1 || Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) < 1, `two texts lie over each other: ${JSON.stringify([a, b])}`)),
        )
      })
    },
  },
]
