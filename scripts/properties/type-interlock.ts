import { loadFaces } from '../../src/tools/layout/face'
import { loadPhrases } from '../../src/tools/layout/phrases'
import { LARGE_TYPE, TYPE_FACES, typePoster } from '../../src/tools/layout/type'
import { contrastRatio, readableInk } from '../../src/tools/layout/layer'
import { INTERLOCK_FACES, interlockLayouts, BALANCE_MAX, middleLines, REST, TALLEST, titleOffset } from '../../src/tools/layout/type/interlock'
import { abs, offLadder, STEP, union } from '../../src/tools/layout/type/common'
import { baselineInk } from '../../src/tools/layout/type/setter'
import { readToolAsset } from '../toolAssets'
import { assert, fc, holds, type Property } from './harness'

/*
 * Interlocked lockups over generated titles and pages. The oracle is written out here: every piece of the main
 * title is set at one size and never outlined whole, a title longer than three characters is never cut into a single character, and
 * the title's centre of ink mass stays near the lockup's centre line, and what follows a Latin line stands a
 * whole step from its baseline.
 */

const HAN = ['夜读', '城市', '更新', '计划', '春日', '市集', '看不见的', '居民', '光与物', '材料']
const input = fc.record({
  title: fc.array(fc.constantFrom(...HAN), { minLength: 1, maxLength: 4 }).map((list) => list.join('')),
  subtitle: fc.constantFrom('Night Reading', 'Urban Renewal', 'Spring Market', ''),
  info: fc.constantFrom('每周五', '南岸码头', '北京　第三期', ''),
  date: fc.constantFrom('21:00', '2026.12.20', ''),
  page: fc.constantFrom({ width: 800, height: 1000 }, { width: 800, height: 800 }),
  seed: fc.integer({ min: 1, max: 9999 }),
})

export const properties: Property[] = [
  {
    name: 'type interlock: the main title is one size and no piece is a single character cut from a longer title',
    fix: 'sample review: titles set in several sizes, pieces of a single character',
    async check() {
      await loadFaces(TYPE_FACES.interlock, readToolAsset)
      await loadPhrases(readToolAsset)
      let seen = 0
      holds(input, 40, ({ title, subtitle, info, date, page, seed }) => {
        for (const layout of interlockLayouts({ title, subtitle, info, date, body: '' }, page, seed, 6)) {
          const pieces = layout.runs.filter((run) => run.role === 'title')
          const sizes = pieces.map((run) => run.size)
          seen += 1
          assert(Math.max(...sizes) - Math.min(...sizes) < 0.01, `title "${title}" is set in ${new Set(sizes.map((s) => s.toFixed(1))).size} sizes`)
          if ([...title].length > 3) assert(pieces.every((run) => [...run.text.replace(/\s/g, '')].length >= 2), `title "${title}" has a single-character piece: ${pieces.map((run) => run.text).join(' / ')}`)
        }
      })
      assert(seen > 100, `only ${seen} generated lockups reached the rule`)
    },
  },
  {
    name: 'type interlock: the main title is never outlined whole, an outline is one piece of several',
    fix: 'sample review: a main title outlined whole',
    async check() {
      await loadFaces(TYPE_FACES.interlock, readToolAsset)
      await loadPhrases(readToolAsset)
      let seen = 0
      holds(input, 40, ({ title, subtitle, info, date, page, seed }) => {
        for (const layout of interlockLayouts({ title, subtitle, info, date, body: '' }, page, seed, 6)) {
          const pieces = layout.runs.filter((run) => run.role === 'title')
          seen += 1
          assert(pieces.some((run) => !run.outline), `title "${title}" is outlined whole`)
        }
      })
      assert(seen > 100, `only ${seen} generated lockups reached the rule`)
    },
  },
  {
    name: 'type interlock: the title\'s centre of ink mass stays within 12% of the lockup\'s width from its centre line',
    fix: 'sample review: titles that stood off balance left to right',
    async check() {
      await loadFaces(TYPE_FACES.interlock, readToolAsset)
      await loadPhrases(readToolAsset)
      let seen = 0
      holds(input, 40, ({ title, subtitle, info, date, page, seed }) => {
        for (const layout of interlockLayouts({ title, subtitle, info, date, body: '' }, page, seed, 6)) {
          seen += 1
          const off = titleOffset(layout.runs)
          assert(off <= BALANCE_MAX + 1e-6, `title "${title}" stands ${(off * 100).toFixed(1)}% of the lockup's width off its centre line`)
        }
      })
      assert(seen > 100, `only ${seen} generated lockups reached the rule`)
    },
  },
  {
    name: 'type interlock: what stands over or under a Latin line is a whole step from its baseline, descenders hang',
    fix: 'sample review: gaps were set from the descender, 26 to 28 and 60 px for steps of 16 and 48',
    async check() {
      await loadFaces(TYPE_FACES.interlock, readToolAsset)
      await loadPhrases(readToolAsset)
      const steps = [STEP.tight, STEP.item, STEP.group, STEP.section]
      let seen = 0
      holds(input, 40, ({ title, info, date, page, seed }) => {
        // Subtitles with descenders: g, p, y.
        const subtitle = ['Night Reading', 'Spring Market', 'Light and Objects'][seed % 3]
        for (const layout of interlockLayouts({ title, subtitle, info, date, body: '' }, page, seed, 6)) {
          const off = offLadder(layout.runs)
          assert(off.length === 0, `"${title}": facing ink ${off.map((g) => g.toFixed(1)).join(', ')} px apart, on no step`)
          const latin = layout.runs.filter((run) => run.role === 'latin')
          const last = latin[latin.length - 1]
          if (!last) continue
          const base = last.y + baselineInk(last)
          const L = abs(last)
          // The nearest run under the line that shares its columns.
          const rest = layout.runs.filter((run) => run.role !== 'latin').map(abs)
          // Only a line stacked over or under the title: beside a row it shares the row's lines instead.
          const titleBox = union(layout.runs.filter((run) => run.role === 'title').map(abs))
          if (L.t < titleBox.b && L.b > titleBox.t) continue
          const under = rest.filter((b) => Math.min(b.r, L.r) - Math.max(b.l, L.l) > 0 && b.t >= base).sort((a, b) => a.t - b.t)[0]
          if (!under || under.t - base > STEP.section + 1) continue
          seen += 1
          const gap = under.t - base
          assert(steps.some((step) => Math.abs(gap - step) <= 0.5), `"${subtitle}" over "${title}": ${gap.toFixed(1)} px from the baseline to the ink under it`)
          assert(under.t - L.b >= STEP.tight - 2 - 0.5, `"${subtitle}": descenders stand ${(under.t - L.b).toFixed(1)} px from the ink under them`)
        }
      })
      assert(seen > 60, `only ${seen} generated lockups reached the rule`)
    },
  },
  {
    name: 'type interlock: a lockup with a phrase and a date carries a middle level and keeps to its height on the page',
    fix: 'ten reference lockups marked by hand: 2–6 lines stand between the title (A) and A/4, the engine set none',
    async check() {
      await loadFaces(TYPE_FACES.interlock, readToolAsset)
      await loadPhrases(readToolAsset)
      const faces = process.env.INTERLOCK_MIDDLE === '0' ? { ...INTERLOCK_FACES, middle: false } : INTERLOCK_FACES
      let seen = 0
      holds(input, 30, ({ title, page, seed }) => {
        const text = { title, subtitle: 'Urban Renewal', info: '旧城改造提案展　南岸美术馆', date: '12.20—01.18', body: '' }
        const best = interlockLayouts(text, page, seed, 24, faces).sort((a, b) => b.score - a.score)[0]
        if (!best) return
        seen += 1
        // A line reaches the title's width by its size alone (no spreading), so a phrase or a date the
        // height cap stops short stays small: one line of the middle level is asked, the Latin line at the least.
        // A title of seven characters or more is set small: no count is asked of it.
        if ([...title].length <= 6) assert(middleLines(best.runs) >= 1, `"${title}": ${middleLines(best.runs)} line(s) between the title and a quarter of it`)
        const all = union(best.runs.map(abs))
        assert(all.b - all.t <= TALLEST * page.height + 0.5, `"${title}": the lockup stands ${Math.round(((all.b - all.t) / page.height) * 100)}% of the page high`)
      })
      assert(seen > 20, `only ${seen} generated lockups reached the rule`)
    },
  },
  {
    name: 'type interlock: small text in a notch of the title stands an item step from the row beside it, inside the title\'s ink',
    fix: 'ten reference lockups marked by hand: in eight the small blocks stand in the title\'s notches, the engine stacked full rows',
    async check() {
      await loadFaces(TYPE_FACES.interlock, readToolAsset)
      await loadPhrases(readToolAsset)
      let seen = 0
      holds(input, 30, ({ title, page, seed }) => {
        const text = { title, subtitle: 'Urban Renewal', info: '提案展　南岸　周末', date: '12.20—01.18', body: '' }
        for (const layout of interlockLayouts(text, page, seed, 12)) {
          const titles = layout.runs.filter((run) => run.role === 'title').map(abs)
          const box = union(titles)
          for (const run of layout.runs.filter((r) => r.group === 'notch')) {
            seen += 1
            const b = abs(run)
            assert(b.l >= box.l - 0.5 && b.r <= box.r + 0.5, `"${title}": "${run.text}" leaves the title's ink`)
            const beside = titles.filter((t) => Math.min(t.b, b.b) - Math.max(t.t, b.t) > 0).map((t) => Math.min(Math.abs(b.l - t.r), Math.abs(t.l - b.r)))
            assert(beside.length > 0 && Math.abs(Math.min(...beside) - STEP.item) <= 0.5, `"${title}": "${run.text}" stands ${Math.min(...beside).toFixed(1)} px from the row`)
          }
        }
      })
      assert(seen > 20, `only ${seen} notch texts were generated`)
    },
  },
  {
    name: 'type interlock: the accent falls on one role, a piece of the title or the Latin line, and both are generated',
    fix: 'colour measured on the references: some references set the Latin line in the second colour, the engine only ever tinted a title piece',
    async check() {
      await loadFaces(TYPE_FACES.interlock, readToolAsset)
      await loadPhrases(readToolAsset)
      const seen = { title: 0, latin: 0 }
      holds(input, 30, ({ title, page, seed }) => {
        const text = { title, subtitle: 'Urban Renewal', info: '提案展　南岸　周末', date: '12.20—01.18', body: '' }
        for (const layout of interlockLayouts(text, page, seed, 12)) {
          const roles = new Set(layout.runs.filter((run) => run.accent).map((run) => run.role))
          assert(roles.size <= 1, `"${title}": the accent is on ${[...roles].join(' and ')}`)
          assert(![...roles].some((role) => role !== 'title' && role !== 'latin'), `"${title}": the accent is on ${[...roles].join(', ')}`)
          if (roles.has('title')) seen.title += 1
          if (roles.has('latin')) {
            seen.latin += 1
            assert(layout.runs.filter((run) => run.role === 'latin').every((run) => run.accent), `"${title}": one Latin line of two is tinted`)
          }
        }
      })
      assert(seen.title > 10 && seen.latin > 10, `accent on a title piece ${seen.title} times, on the Latin line ${seen.latin} times`)
    },
  },
  {
    name: 'type interlock: every line of the middle level touches both ink edges of the title, and the lines under the title stand one step apart',
    fix: 'sample review: lines stopped by the height cap ended 37 to 224 px short of the title\'s edge, each at its own place, and the date stood a group step under lines an item step apart',
    async check() {
      await loadFaces(TYPE_FACES.interlock, readToolAsset)
      await loadPhrases(readToolAsset)
      let seen = 0
      let fitted = 0
      holds(input, 30, ({ title, page, seed }) => {
        const text = { title, subtitle: 'Urban Renewal', info: '旧城改造提案展　南岸美术馆', date: '12.20—01.18', body: '' }
        for (const layout of interlockLayouts(text, page, seed, 12)) {
          const titles = layout.runs.filter((run) => run.role === 'title')
          const box = union(titles.map(abs))
          const A = Math.max(...titles.map((run) => abs(run).b - abs(run).t))
          // The lines under the title that belong to the middle level: horizontal, taller than a quarter of the title.
          const lines = layout.runs
            .filter((run) => run.role !== 'title' && !run.vertical && run.group !== 'notch' && abs(run).t >= box.b)
            .sort((a, b) => abs(a).t - abs(b).t)
          let floor = box.b
          for (const run of lines) {
            const b = abs(run)
            const tall = (run.role === 'info' ? b.b : run.y + baselineInk(run)) - b.t >= A / 4
            if (tall) seen += 1
            const [dl, dr] = [Math.abs(b.l - box.l), Math.abs(b.r - box.r)]
            // The signature's `m` digits say which lines were set at the middle level: Latin, phrase, date.
            const mid = /-m(\d)(\d)(\d)/.exec(layout.sig)!
            const middle = run.role === 'latin' ? mid[1] === '1' : run.role === 'date' ? mid[3] === '1' : mid[2] === '1' && run === lines.find((line) => line.role === 'info')
            if (middle) fitted += 1
            assert(!middle || (dl <= 1 && dr <= 1), `"${title}": "${run.text}" stands ${(b.l - box.l).toFixed(1)} and ${(b.r - box.r).toFixed(1)} px off the title's edges`)
            const gap = b.t - floor
            // An item step; a group step where descenders hang from the line above; the date outside the middle level stands a section under.
            assert(Math.abs(gap - STEP.item) <= 0.5 || Math.abs(gap - STEP.group) <= 0.5 || (!middle && run.role === 'date' && gap >= STEP.section - 0.5), `"${title}": "${run.text}" stands ${gap.toFixed(1)} px under the line above it`)
            floor = run.role === 'info' ? b.b : run.y + baselineInk(run)
          }
        }
      })
      assert(seen > 100 && fitted > 100, `only ${seen} tall lines and ${fitted} middle lines were generated`)
    },
  },
  {
    name: "type interlock: a title's tracking never tightens, small text keeps the face's own fit, and no line is spread over the title's width",
    fix: 'sample review: a hung title piece was tracked to -5 px (strokes touching) to meet an edge; then small text was tracked 6% em and the small date 12% em, and middle lines were spread up to 1 em to fill the width of the title; all three are withdrawn',
    async check() {
      await loadFaces(TYPE_FACES.interlock, readToolAsset)
      await loadPhrases(readToolAsset)
      let titles = 0
      let small = 0
      holds(input, 60, ({ title, subtitle, info, date, page, seed }) => {
        for (const layout of interlockLayouts({ title, subtitle, info, date, body: '' }, page, seed, 12)) {
          const A = Math.max(...layout.runs.filter((run) => run.role === 'title').map((run) => abs(run).b - abs(run).t))
          for (const run of layout.runs) {
            if (run.role === 'title') {
              titles += 1
              assert((run.tracking ?? 0) >= 0, `"${title}": the piece "${run.text}" is tracked ${run.tracking} px`)
            } else if ((run.role === 'info' || run.role === 'date') && abs(run).b - abs(run).t < A / 4 && !run.vertical && [...run.text].length > 1) {
              small += 1
              assert((run.tracking ?? 0) === 0, `"${title}": the small text "${run.text}" at ${run.size} px is tracked ${run.tracking} px`)
            } else {
              assert(Math.abs(run.tracking ?? 0) <= run.size * REST + 0.01, `"${title}": the line "${run.text}" at ${run.size} px is tracked ${run.tracking} px`)
            }
          }
        }
      })
      assert(titles > 200 && small > 50, `only ${titles} title pieces and ${small} small lines were generated`)
    },
  },
  {
    name: 'type colour: small type is drawn in an ink that reads at 4.5:1 on any ground, large type keeps the ink',
    fix: 'display schemes from the references (ink at 3:1 to 4.5:1) were let in; small text must not inherit their ink',
    async check() {
      await loadFaces(TYPE_FACES.interlock, readToolAsset)
      await loadPhrases(readToolAsset)
      const hex = fc.integer({ min: 0, max: 0xffffff }).map((n) => `#${n.toString(16).padStart(6, '0')}`)
      holds(fc.record({ ink: hex, ground: hex }), 300, ({ ink, ground }) => {
        const text = readableInk(ink, ground)
        assert((contrastRatio(text, ground) ?? 0) >= 4.5, `${ink} on ${ground}: small type in ${text} reads at ${contrastRatio(text, ground)?.toFixed(2)}`)
        assert((contrastRatio(ink, ground) ?? 0) < 4.5 || text === ink, `${ink} on ${ground} already reads and was changed to ${text}`)
      })
      const [ink, ground] = ['#f1e7dc', '#ef3795']
      const text = readableInk(ink, ground)
      const poster = typePoster('interlock', { title: '城市更新计划', subtitle: 'Urban Renewal', body: '', meta: '旧城改造提案展 · 12.20—01.18 · 南岸美术馆 三号厅' }, 0.8, 1, { ink, accent: '#241615', text })!
      const small = poster.layout.runs.filter((run) => !run.accent && !run.outline && run.size < LARGE_TYPE)
      assert(small.length > 0, 'the poster carries no small type')
      assert(poster.svg.includes(`fill="${text}"`) && poster.svg.includes(`fill="${ink}"`), 'small type and large type are not drawn in two inks')
    },
  },
]
