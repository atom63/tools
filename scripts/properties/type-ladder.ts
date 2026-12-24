import { loadFaces } from '../../src/tools/layout/face'
import { loadPhrases } from '../../src/tools/layout/phrases'
import { TYPE_FACES } from '../../src/tools/layout/type'
import { abs } from '../../src/tools/layout/type/common'
import { LADDERS, ladderColumns, type LadderName } from '../../src/tools/layout/type/ladder'
import { baselineInk } from '../../src/tools/layout/type/setter'
import { readToolAsset } from '../toolAssets'
import { assert, fc, holds, type Property } from './harness'

/*
 * The six-column type poster over generated titles, Latin subtitles with and without descenders, small
 * text, ladders and pages. The oracle is written out here: the small text beside a bottom subtitle stands
 * on the subtitle's baseline, so a g or y hangs under the line both share.
 */

const HAN = ['夜读', '城市', '更新', '计划', '春日', '市集', '看不见的', '居民', '光与物', '材料']
const LATIN = ['Night', 'Reading', 'Spring', 'Market', 'Urban', 'Renewal', 'Typography', 'Light', 'City', 'Play', 'Query', 'Form']
const input = fc.record({
  title: fc.array(fc.constantFrom(...HAN), { minLength: 1, maxLength: 3 }).map((list) => list.join('')),
  subtitle: fc.array(fc.constantFrom(...LATIN), { minLength: 1, maxLength: 2 }).map((list) => list.join(' ')),
  info: fc.constantFrom('每周五', '南岸码头', '北京　第三期', ''),
  date: fc.constantFrom('21:00', '2026.12.20', '04.12—04.14'),
  ladder: fc.constantFrom(...(Object.keys(LADDERS) as LadderName[])),
  page: fc.constantFrom({ width: 800, height: 1000 }, { width: 800, height: 800 }, { width: 800, height: 1067 }),
  seed: fc.integer({ min: 1, max: 9999 }),
})

export const properties: Property[] = [
  {
    name: 'type ladder: small text beside a bottom Latin subtitle stands on its baseline, not on its descenders',
    fix: 'sample review (Reading\'s g against 21:00)',
    async check() {
      await loadFaces(TYPE_FACES.columns, readToolAsset)
      await loadPhrases(readToolAsset)
      let seen = 0
      holds(input, 300, ({ title, subtitle, info, date, ladder, page, seed }) => {
        const layout = ladderColumns({ title, subtitle, info, date, body: '' }, page, seed, ladder)
        if (!layout) return
        const latin = layout.runs.filter((run) => run.role === 'latin')
        const small = layout.runs.filter((run) => run.role === 'info' || run.role === 'date')
        const titleRuns = layout.runs.filter((run) => run.role === 'title')
        if (!latin.length || !small.length) return
        // Title on top, and the small text beside the subtitle (it starts right of every Latin line).
        const titleBottom = Math.max(...titleRuns.map((run) => abs(run).b))
        if (latin.some((run) => abs(run).t < titleBottom)) return
        if (small.some((run) => abs(run).l < Math.max(...latin.map((l) => abs(l).r)))) return
        const last = latin.reduce((a, b) => (abs(b).b > abs(a).b ? b : a))
        const base = last.y + baselineInk(last)
        const foot = Math.max(...small.map((run) => abs(run).b))
        seen += 1
        assert(Math.abs(foot - base) <= 0.5, `small text foot ${foot.toFixed(1)} is off the subtitle baseline ${base.toFixed(1)} ("${subtitle}")`)
      })
      assert(seen > 20, `only ${seen} generated layouts reached the rule`)
    },
  },
]
