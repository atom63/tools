import { patchElement, swapGraphic, toolPage } from '../../src/layout-editor/document'
import type { AxisPage, GraphicElement } from '../../src/page/types'
import { arrange, sheetTool } from '../../src/tools/pieces/sheetTool'
import { loadWords } from '../../src/tools/pieces/words'
import { readToolAsset } from '../toolAssets'
import { assert, fc, holds, type Property } from './harness'

/** Lines as people write them, which no low column holds. */
const LONG = ['19:00  Opening talk by the curators and a short walk', '一只左手手套和半张车票都在南站旧候车厅的失物招领处等人来取']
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
  {
    name: 'overlay sheet: the rows never end up smaller for standing beside the title',
    fix: 'found in review: long lines on a sheet of any height were moved to a narrower column and halved',
    check: async () => {
      await loadWords([...Object.values(WORDS), ...ROWS, ...LONG], readToolAsset)
      holds(fc.record({ high: fc.integer({ min: 500, max: 2400 }), rows: fc.array(fc.constantFrom(...ROWS, ...LONG), { minLength: 1, maxLength: 6 }) }), 150, ({ high, rows }) => {
        const inputs = { ...WORDS, list: rows.join('\n') }
        const [chosen, beside] = [arrange(inputs, 1600, high).rows, arrange(inputs, 1600, high, true).rows]
        assert(chosen >= Math.min(beside, 40) - 1e-9, `set at ${chosen}, beside the title at ${beside}`)
        const long = arrange({ ...inputs, list: LONG[0] }, 1600, 2057)
        assert(long.rows > 26, `a long line is set at ${long.rows}`)
      })
    },
  },
  {
    name: 'overlay sheet: another preset on a page that started with it brings its own words, and those a hand wrote stay',
    fix: 'found in review: the words the page started with hid every preset’s',
    check: () => {
      for (const { id } of sheetTool.presets) {
        const page = toolPage(sheetTool)
        const words = (from: AxisPage) => (swapGraphic(from, sheetTool.id, sheetTool, id).elements[0] as GraphicElement).inputs
        const fresh = toolPage(sheetTool, { preset: id }).elements[0] as GraphicElement
        assert(JSON.stringify(words(page)) === JSON.stringify(fresh.inputs), `${id}: ${JSON.stringify(words(page))}`)
        const written = patchElement(page, sheetTool.id, { inputs: { ...sheetTool.piece?.alone, title: 'Mine' } })
        assert(JSON.stringify(words(written)) === '{"title":"Mine"}', `${id}: ${JSON.stringify(words(written))}`)
      }
    },
  },
]
