import { loadFaces } from '../../src/tools/layout/face'
import { loadPhrases } from '../../src/tools/layout/phrases'
import { abs, STEP } from '../../src/tools/layout/type/common'
import { LAYERED, LAYERED_FACES, layeredLayouts } from '../../src/tools/layout/type/layered'
import { typeText } from '../../src/tools/layout/type/text'
import { readToolAsset } from '../toolAssets'
import { assert, fc, holds, type Property } from './harness'

const TITLES = ['末班船', '坏了再做', '落地之前', '活水', '五座山一个人', '上楼请走左边', '今天没有人来', '红', 'Night Boat']
const LATIN = ['Last Boat Out', 'Break It, Make It Again', 'Running Water', 'Nobody Came Today', 'Echo', '', '末班']

export const properties: Property[] = [
  {
    name: 'type layered: a Han title and a Latin one over each other: every word set once, the title one size, all inside the margins and nothing tracked; what lies behind is listed first and marked; only the crossing has marked rows; the same again when asked again',
    fix: 'new arrangements (layered.ts), no earlier bug: the oracle of docs/LAYOUT_OPTICAL.md "Type over type", on the glyph outlines',
    async check() {
      await Promise.all([loadFaces([...LAYERED_FACES.titles, LAYERED_FACES.latin, LAYERED_FACES.info], readToolAsset, [...TITLES, '露天放映七号码头'].join('')), loadPhrases(readToolAsset)])
      let made = 0
      const input = fc.record({
        kind: fc.constantFrom(...LAYERED),
        title: fc.constantFrom(...TITLES),
        subtitle: fc.constantFrom(...LATIN),
        meta: fc.constantFrom('', '露天放映 · 5.14—5.18 · 七号码头', '5.14'),
        height: fc.integer({ min: 800, max: 1422 }),
        margin: fc.constantFrom(32, 48, 64),
      })
      await holds(input, 150, ({ kind, title, subtitle, meta, height, margin }) => {
        const page = { width: 800, height }
        const text = typeText({ title, subtitle, body: '', meta })
        const layouts = layeredLayouts(kind, text, page, margin)
        if (!/^[一-鿿]+$/u.test(title) || /[一-鿿]/u.test(subtitle)) assert(!layouts.length, `${title} / ${subtitle}: one script over itself`)
        for (const { runs } of layouts) {
          made += 1
          const said = (role: string[]) => runs.filter((run) => role.includes(run.role)).map((run) => run.text).join('').replace(/\s/g, '').toLowerCase()
          assert(said(['title']) === title && said(['latin']) === subtitle.replace(/\s/g, '').toLowerCase(), `${kind}: the page reads ${said(['title'])} / ${said(['latin'])}`)
          const small = [...text.info.split('　'), text.date].filter(Boolean)
          for (const part of small) assert(runs.some((run) => run.text.includes(part)), `${kind}: ${part} is lost`)
          assert(new Set(runs.filter((run) => run.role === 'title').map((run) => run.size)).size === 1, `${kind}: the title has two sizes`)
          assert(runs.every((run) => !run.tracking), `${kind}: a run is tracked`)
          for (const run of runs) {
            const box = abs(run)
            assert(box.l >= margin - 2 && box.r <= 800 - margin + 2 && box.t >= margin - 2 && box.b <= height - margin + (run.role === 'latin' ? STEP.group : 2), `${kind}: ${run.text} leaves the margins`)
          }
          const back = runs.findLastIndex((run) => run.back)
          const front = runs.findIndex((run) => !run.back)
          assert(kind === 'cross' ? back < 0 : back >= 0 && back < front, `${kind}: what lies behind is not first`)
          assert(runs.every((run) => !!run.crossed === (kind === 'cross' && run.role === 'latin')), `${kind}: the wrong runs turn what crosses them`)
        }
        assert(JSON.stringify(layeredLayouts(kind, text, page, margin)) === JSON.stringify(layouts), `${kind}: asked again, it differs`)
      })
      assert(made > 0, 'no poster was made')
    },
  },
]
