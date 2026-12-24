import { loadPhrases } from '../../src/tools/layout/phrases'
import { PHOTO_DIVERSITY_MIN, DIVERSITY_MIN, layoutDistance, photoDistance } from '../../src/tools/layout/solver/diverse'
import { solveLayouts, type SolverKind } from '../../src/tools/layout/solver/solve'
import type { Box, Layout, LayoutProblem, TextMeasure } from '../../src/tools/layout/solver/types'
import { assert, fc, holds, type Property } from './harness'

/*
 * The layout solver's set rules over generated problems: page shapes, grids, text sizes, photo and
 * subject shapes, and text in Han, Latin and both. The oracles are written out here from the rules
 * the fixes stated, not taken from validate.ts, so a rule dropped from the validator still fails.
 */

const TOL = 0.5
const isCjk = (ch: string) => /[\u3000-\u9fff\uff00-\uffef]/.test(ch)
/** Han one em, Latin 0.55 em, as verify-layout-solver measures. */
const measure: TextMeasure = {
  width: (text, size) => [...text].reduce((sum, ch) => sum + size * (isCjk(ch) ? 1 : 0.55), 0),
  wrap(text, size, width) {
    const lines: string[] = []
    let line = ''
    for (const ch of text) {
      if (line && measure.width(line + ch, size, false) > width) {
        lines.push(line)
        line = ch === ' ' ? '' : ch
      } else line += ch
    }
    if (line) lines.push(line)
    return lines
  },
}

const HAN = ['光', '与', '物', '城市', '夜晚', '材料', '观察', '一次', '关于', '的', '轮廓', '网格', '尺度', '图像', '文字', '：', '，', '。']
const LATIN = ['Light', 'Matter', 'and', 'the', 'City', 'Night', 'of', 'Study', 'A', 'Grid', '&', 'Objects', 'Form']
const words = (pool: string[], min: number, max: number, sep: string) => fc.array(fc.constantFrom(...pool), { minLength: min, maxLength: max }).map((list) => list.join(sep))
const text = (min: number, max: number) => fc.oneof(words(HAN, min, max, ''), words(LATIN, min, max, ' '))

const problem: fc.Arbitrary<LayoutProblem> = fc
  .record({
    short: fc.integer({ min: 800, max: 2400 }),
    aspect: fc.constantFrom(0.5625, 0.75, 0.8, 1, 1.333, 1.778),
    marginRatio: fc.double({ min: 0.03, max: 0.08, noNaN: true }),
    columns: fc.integer({ min: 4, max: 12 }),
    rows: fc.integer({ min: 4, max: 16 }),
    textSize: fc.double({ min: 0.01, max: 0.026, noNaN: true }),
    imageShare: fc.double({ min: 0.25, max: 0.7, noNaN: true }),
    photoAspect: fc.double({ min: 0.6, max: 1.6, noNaN: true }),
    centre: fc.record({ x: fc.double({ min: 0.2, max: 0.8, noNaN: true }), y: fc.double({ min: 0.2, max: 0.8, noNaN: true }) }),
    subjectSize: fc.option(fc.record({ w: fc.double({ min: 0.2, max: 0.85, noNaN: true }), h: fc.double({ min: 0.2, max: 0.85, noNaN: true }) }), { nil: undefined }),
    title: text(1, 6),
    subtitle: fc.oneof(fc.constant(''), text(1, 4)),
    body: fc.oneof(fc.constant(''), text(6, 60)),
    meta: fc.oneof(fc.constant(''), fc.constant('ATOM63 · 2026'), text(1, 3)),
  })
  .map((r) => {
    const [width, height] = r.aspect >= 1 ? [Math.round(r.short * r.aspect), r.short] : [r.short, Math.round(r.short / r.aspect)]
    return {
      width,
      height,
      margin: Math.round(r.marginRatio * Math.min(width, height)),
      columns: r.columns,
      rows: r.rows,
      textSize: r.textSize,
      imageShare: r.imageShare,
      photoAspect: r.photoAspect,
      subjectCentre: r.centre,
      ...(r.subjectSize ? { subjectSize: r.subjectSize } : {}),
      text: { title: r.title, subtitle: r.subtitle, body: r.body, meta: r.meta },
      measure,
    }
  })

const solver = fc.constantFrom<SolverKind>('grid', 'split', 'free')
let phrases: Promise<void> | undefined
const solve = async () => {
  phrases ??= loadPhrases()
  await phrases
}
const label = (p: LayoutProblem, kind: SolverKind, i: number) => `${kind} layout ${i} on ${p.width}×${p.height}`
const named = (l: Layout) => Object.entries(l.boxes).filter((entry): entry is [string, Box] => Boolean(entry[1]))

export const properties: Property[] = [
  {
    name: 'layout solver: no two layouts in a set share a photo box, and each differs as a whole or in its title shape',
    fix: 'fix(layout-solver): no two layouts in a set share a photo box',
    check: async () => {
      await solve()
      holds(fc.tuple(problem, solver), 60, ([p, kind]) => {
        const set = solveLayouts(p, kind)
        for (let i = 0; i < set.length; i += 1) {
          for (let j = i + 1; j < set.length; j += 1) {
            assert(photoDistance(set[i], set[j], p) >= PHOTO_DIVERSITY_MIN, `${label(p, kind, i)} and ${j} share a photo box`)
            // A different title shape (line, stagger, vertical) is a different layout too.
            const shape = (l: Layout) => l.head ?? 'line'
            assert(shape(set[i]) !== shape(set[j]) || layoutDistance(set[i], set[j], p) >= DIVERSITY_MIN, `${label(p, kind, i)} and ${j} are the same layout`)
          }
        }
      })
    },
  },
  {
    name: 'layout solver: the title always reads before the body',
    fix: 'fix(layout-solver): the title always reads before the body',
    check: async () => {
      await solve()
      holds(fc.tuple(problem, solver), 60, ([p, kind]) => {
        solveLayouts(p, kind).forEach((l, i) => {
          const { head, body } = l.boxes
          if (!head || !body) return
          const beside = body.y < head.y + head.h && head.y < body.y + body.h
          assert(body.y >= head.y - TOL, `${label(p, kind, i)}: the body starts above the head`)
          assert(!beside || body.x >= head.x - TOL, `${label(p, kind, i)}: the body sits left of the head`)
        })
      })
    },
  },
  {
    name: 'layout solver: the crop keeps the subject whole, body lines are at most 30 ems, elements keep two gutters apart, meta sits on a margin line',
    fix: 'fix(layout-solver): keep the subject whole, cap the measure, space elements apart',
    check: async () => {
      await solve()
      holds(fc.tuple(problem, solver), 60, ([p, kind]) => {
        // The rules' numbers, written out: body size = textSize of the short side, gutter 2% of it, stacked elements two gutters apart.
        const short = Math.min(p.width, p.height)
        const r = { body: p.textSize * short, gutter: Math.round(0.02 * short), space: 2 * Math.round(0.02 * short) }
        const c = { x: p.margin, y: p.margin, w: p.width - 2 * p.margin, h: p.height - 2 * p.margin }
        solveLayouts(p, kind).forEach((l, i) => {
          const where = label(p, kind, i)
          const { photo, body, meta } = l.boxes
          if (photo && p.subjectSize) {
            // Cover-fit crop of the photo into its box: the visible share of each side, with 10% room around the subject.
            const a = photo.w / photo.h
            const visibleW = Math.min(1, a / p.photoAspect)
            const visibleH = Math.min(1, p.photoAspect / a)
            assert(visibleW >= Math.min(1, p.subjectSize.w * 1.1) - 1e-6 && visibleH >= Math.min(1, p.subjectSize.h * 1.1) - 1e-6, `${where}: the crop (aspect ${a.toFixed(3)}) cuts the subject`)
          }
          if (body) assert(body.w <= 30 * r.body + TOL, `${where}: body measure ${(body.w / r.body).toFixed(1)} ems`)
          const boxes = named(l)
          for (let m = 0; m < boxes.length; m += 1) {
            for (let n = m + 1; n < boxes.length; n += 1) {
              const [, a] = boxes[m]
              const [, b] = boxes[n]
              const gapX = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w))
              const gapY = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h))
              // Stacked: two gutters (space); side by side: one gutter.
              assert(gapY >= r.space - TOL || gapX >= r.gutter - TOL, `${where}: ${boxes[m][0]} and ${boxes[n][0]} are ${Math.max(gapX, gapY).toFixed(1)} px apart`)
            }
          }
          if (meta) assert(Math.abs(meta.y - c.y) <= TOL || Math.abs(meta.y + meta.h - (c.y + c.h)) <= TOL, `${where}: meta is off the top and bottom margin lines`)
        })
      })
    },
  },
]
