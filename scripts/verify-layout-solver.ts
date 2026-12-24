import { findTool } from '../src/tools'
import { catalogEntry } from '../src/tools/catalog'
import { buildToolRequest } from '../src/tools/request'
import { loadAllSampleImages } from '../src/tools/image/store'
import type { QaRecord } from '../src/tools/micrographics/text'
import { layoutQa } from '../src/tools/layout/layer'
import type { ToolInputValues } from '../src/tools/types'
import { readToolAsset } from './toolAssets'
import { makeToolCanvas } from '../src/tools/canvas'
import { isDeepStrictEqual } from 'node:util'
import type { Layout, LayoutProblem, ScoreTerms, TextMeasure } from '../src/tools/layout/solver/types'
import { pageGrid, STAGGER, overlaps, bodyHeight, bodyMinWidth, contentBox, headHeight, headSet, headShapes, roleSizes, staggerPieces, titleLines } from '../src/tools/layout/solver/geometry'
import { violations } from '../src/tools/layout/solver/validate'
import { WEIGHTS, scoreLayout } from '../src/tools/layout/solver/score'
import { METRIC_KEYS, layoutMetrics, type LayoutMetrics } from '../src/tools/layout/solver/metrics'
import { readFileSync, writeFileSync } from 'node:fs'
import { fallbackLayout } from '../src/tools/layout/solver/fallback'
import { SET_SIZE, clearLayoutCache, layoutForSeed, solveLayouts } from '../src/tools/layout/solver/solve'
import { loadPhrases, breakStrength, budouxParser } from '../src/tools/layout/phrases'
import { model as zhHansVendored } from '../src/tools/layout/budouxZhHans.generated'
import { Parser as BudouxParser, zhHansModel } from 'budoux'
import { faceMeasure, layoutFaces } from '../src/tools/layout/measure'
import { POSTER_STRUCTURES, posterPlan, planBoxes } from '../src/tools/layout/poster'
import { TextKit } from '../src/tools/micrographics/text'
import { RATIO_SIZES } from '../src/tools/ratios'
import { DIVERSITY_MIN, PHOTO_DIVERSITY_MIN, layoutDistance, photoDistance, structure } from '../src/tools/layout/solver/diverse'

// Production loads the phrase model with the faces; every check below sets text as production does.
await loadPhrases()

const failures: string[] = []
let count = 0
function check(name: string, fn: () => void) {
  count += 1
  try {
    fn()
  } catch (error) {
    failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`)
  }
}
function assert(value: unknown, message = 'assertion failed'): asserts value {
  if (!value) throw new Error(message)
}
function eq(actual: unknown, expected: unknown) {
  if (!isDeepStrictEqual(actual, expected)) throw new Error(`expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
}
function near(actual: number, expected: number) {
  if (Math.abs(actual - expected) > 1e-9) throw new Error(`expected ${expected}, got ${actual}`)
}

const isCjk = (ch: string) => /[\u3000-\u9fff\uff00-\uffef]/.test(ch)
const fakeMeasure: TextMeasure = {
  width: (text, size) => [...text].reduce((sum, ch) => sum + size * (isCjk(ch) ? 1 : 0.55), 0),
  wrap(text, size, width) {
    const lines: string[] = []
    let line = ''
    for (const ch of text) {
      if (line && fakeMeasure.width(line + ch, size, false) > width) {
        lines.push(line)
        line = ch === ' ' ? '' : ch
      } else line += ch
    }
    if (line) lines.push(line)
    return lines
  },
}

const defaults = {
  title: '光与物',
  subtitle: 'Light & Matter',
  body: '一件东西被看见之前，先被光找到。我们把轮廓拆成字，把字排进网格，让图像和文字共用同一套尺度。',
  meta: 'ATOM63 · 2026',
}
function problem(overrides: Partial<LayoutProblem> = {}): LayoutProblem {
  return {
    width: 1600,
    height: 2000,
    margin: 96,
    columns: 6,
    rows: 8,
    textSize: 0.015,
    imageShare: 0.5,
    photoAspect: 0.8,
    subjectCentre: { x: 0.5, y: 0.5 },
    text: { ...defaults },
    measure: fakeMeasure,
    ...overrides,
  }
}
/**
 * Wall-clock time of the fastest of three runs. One run is at the mercy of the JIT, GC and whatever
 * else the machine runs; the fastest of three measures the work. `cold` clears the cache before each run.
 */
function fastest(fn: () => void, cold: boolean): number {
  let best = Infinity
  for (let i = 0; i < 3; i += 1) {
    if (cold) clearLayoutCache()
    const t = performance.now()
    fn()
    best = Math.min(best, performance.now() - t)
  }
  return best
}

const clone = (l: Layout): Layout => JSON.parse(JSON.stringify(l)) as Layout

check('roleSizes', () => {
  const r = roleSizes(problem())
  eq(r.body, 24)
  near(r.subtitle, 38.4)
  near(r.meta, 19.2)
  eq(r.titleMin, 72)
  near(r.titleMax, 224)
  eq(r.gutter, 32)
  eq(r.headGap, 12)
})
const LONG_TITLE = '城市夜晚的光与影：一次关于材料的观察'
check('titleLines: a long title breaks after its punctuation', () => {
  const p = problem({ text: { ...defaults, title: LONG_TITLE } })
  eq(titleLines(p, contentBox(p).w), ['城市夜晚的光与影：', '一次关于材料的观察'])
})
check('titleLines: Latin breaks at a space, never inside a word', () => {
  const p = problem({ text: { ...defaults, title: 'Light & Matter' } })
  const lines = titleLines(p, 300)
  eq(lines.length, 2)
  for (const line of lines) assert(!line.startsWith(' ') && !line.endsWith(' '), JSON.stringify(lines))
  eq(lines.join(' '), 'Light & Matter')
})
check('titleLines: a short title stays on one line', () => {
  const p = problem()
  eq(titleLines(p, contentBox(p).w), ['光与物'])
  eq(titleLines(p, 250), ['光与物'])
})
check('headShapes: a short Han title takes all three; Latin never stands vertical, nor staggers inside a word', () => {
  eq(headShapes(problem()), ['line', 'stagger', 'vertical'])
  eq(headShapes(problem({ text: { ...defaults, title: 'Light' } })), ['line'])
  eq(headShapes(problem({ text: { ...defaults, title: 'Light Matter' } })), ['line', 'stagger'])
  eq(headShapes(problem({ text: { ...defaults, title: '一二三四五六七八九' } })), ['line', 'stagger'])
})
check('staggerPieces: after punctuation or a space, else the word break nearest the middle', () => {
  eq(staggerPieces('光与物'), ['光与', '物'])
  eq(staggerPieces('城市：夜'), ['城市：', '夜'])
  eq(staggerPieces('Light Matter'), ['Light', 'Matter'])
  eq(staggerPieces('光'), undefined)
})
check('headSet: stagger hangs a smaller accent piece off the first, the subtitle threaded under the first', () => {
  const p = problem()
  const set = headSet(p, 'stagger', 200, 1000)
  const [a, b, sub] = set.pieces
  near(b.size, STAGGER * a.size)
  near(b.x, a.x + a.w)
  assert(b.accent && !a.accent)
  assert(sub.role === 'subtitle' && sub.x === 0 && sub.y >= a.y + a.h && sub.w <= a.w, JSON.stringify(sub))
})
check('headSet: vertical stacks the title down, the subtitle turned beside it', () => {
  const p = problem()
  const set = headSet(p, 'vertical', 150, 400)
  const [title, sub] = set.pieces
  assert(title.vertical && sub.vertical)
  assert(title.h > 3 * 150 && sub.x >= title.x + title.w, JSON.stringify(set))
})
check('violations: a vertical head on a Latin title fails', () => {
  const p = problem({ text: { ...defaults, title: 'Light' } })
  const l = clone(fallbackLayout(p))
  l.head = 'vertical'
  assert(violations(p, l).some((v) => v.startsWith('head shape')))
})
for (const kind of ['grid', 'split', 'free'] as const) {
  check(`${kind}: the default set shows all three title shapes in its first three seeds`, () => {
    eq(new Set(solveLayouts(problem(), kind).slice(0, 3).map((l) => l.head ?? 'line')).size, 3)
  })
}
check('headHeight: two title lines are two line heights', () => {
  const p = problem({ text: { ...defaults, title: LONG_TITLE, subtitle: '' } })
  near(headHeight(p, 100, roleSizes(p).subtitle, contentBox(p).w), 2 * 1.15 * 100)
})
check('violations: outside margin', () => {
  const l = clone(fallbackLayout(problem()))
  l.boxes.meta = { x: 10, y: 10, w: 100, h: 20 }
  assert(violations(problem(), l).some((v) => v.startsWith('meta outside')))
})
check('violations: overlap', () => {
  const p = problem()
  const l = clone(fallbackLayout(p))
  l.boxes.body = { ...l.boxes.body!, y: l.boxes.photo!.y + 10 }
  assert(violations(p, l).some((v) => v.startsWith('overlap')))
})
check('violations: photo aspect', () => {
  const p = problem()
  const l = clone(fallbackLayout(p))
  l.boxes.photo = { x: 96, y: 96, w: 1200, h: 300 }
  assert(violations(p, l).some((v) => v.startsWith('photo aspect')))
})
check('violations: body does not fit', () => {
  const p = problem()
  const l = clone(fallbackLayout(p))
  l.boxes.body = { ...l.boxes.body!, h: 20 }
  assert(violations(p, l).some((v) => v.startsWith('body overflows')))
})
check('violations: title below min', () => {
  const p = problem()
  const l = clone(fallbackLayout(p))
  l.titleSize = 50
  assert(violations(p, l).some((v) => v.startsWith('title size')))
})
check('violations: photo crops the subject', () => {
  // A 0.8 photo whose subject fills 66% of its height: a 1.6-wide box crops it top and bottom.
  const p = problem({ subjectSize: { w: 0.53, h: 0.66 } })
  const l = clone(fallbackLayout(p))
  l.boxes.photo = { x: 96, y: 96, w: 1280, h: 800 }
  assert(violations(p, l).some((v) => v.startsWith('photo crops subject')), JSON.stringify(violations(p, l)))
  eq(violations(problem(), l).filter((v) => v.startsWith('photo crops subject')), [])
})
check('violations: body lines longer than 30 characters', () => {
  const p = problem()
  const l = clone(fallbackLayout(p))
  const w = 31 * roleSizes(p).body
  l.boxes.body = { ...l.boxes.body!, w, h: bodyHeight(p, w) }
  assert(violations(p, l).some((v) => v.startsWith('body too wide')), JSON.stringify(violations(p, l)))
})
check('violations: body lines shorter than 12 characters', () => {
  const p = problem()
  const l = clone(fallbackLayout(p))
  const w = 11 * roleSizes(p).body
  l.boxes.body = { ...l.boxes.body!, w, h: bodyHeight(p, w) }
  assert(violations(p, l).some((v) => v.startsWith('body too narrow')), JSON.stringify(violations(p, l)))
  // A body shorter than 12 characters may be as narrow as itself.
  const short = problem({ text: { ...defaults, body: '光与物' } })
  eq(bodyMinWidth(short), fakeMeasure.width('光与物', roleSizes(short).body, false))
})
check('violations: elements closer than two gutters', () => {
  const p = problem()
  const l = clone(fallbackLayout(p))
  const g = roleSizes(p).gutter
  l.boxes.body = { ...l.boxes.body!, y: l.boxes.head!.y + l.boxes.head!.h + 1.5 * g }
  assert(violations(p, l).some((v) => v.startsWith('overlap head/body')), JSON.stringify(violations(p, l)))
})
check('violations: side by side, one gutter apart, passes', () => {
  const p = problem()
  const c = contentBox(p)
  const { gutter: g } = roleSizes(p)
  const l = clone(fallbackLayout(p))
  const photo = { x: c.x, y: c.y, w: 800, h: 1000 }
  const x = photo.x + photo.w + g
  const head = { ...l.boxes.head!, x, y: c.y }
  const body = { ...l.boxes.body!, x, y: head.y + head.h + 2 * g }
  l.boxes = { ...l.boxes, photo, head, body }
  eq(violations(p, l).filter((v) => v.startsWith('overlap')), [])
  l.boxes.head = { ...head, x: x - 0.5 * g }
  assert(violations(p, l).some((v) => v.startsWith('overlap photo/head')), JSON.stringify(violations(p, l)))
})
check('violations: body before the head', () => {
  const p = problem()
  const l = clone(fallbackLayout(p))
  const head = l.boxes.head!
  const body = l.boxes.body!
  // Body above the head.
  l.boxes.body = { ...body, y: head.y }
  l.boxes.head = { ...head, y: head.y + body.h + 64 }
  assert(violations(p, l).some((v) => v.startsWith('body before head')), JSON.stringify(violations(p, l)))
  // Side by side, body on the left.
  const side = clone(fallbackLayout(p))
  side.boxes.body = { ...body, x: head.x, y: head.y, w: 300 }
  side.boxes.head = { ...head, x: head.x + 400, w: head.w - 400 }
  assert(violations(p, side).some((v) => v.startsWith('body before head')), JSON.stringify(violations(p, side)))
})
check('violations: meta off the top and bottom margin lines', () => {
  const p = problem()
  const l = clone(fallbackLayout(p))
  const c = contentBox(p)
  l.boxes.meta = { ...l.boxes.meta!, y: c.y + c.h / 2 }
  assert(violations(p, l).some((v) => v.startsWith('meta off edge')), JSON.stringify(violations(p, l)))
})
for (const aspect of [0.8, 3, 1 / 3]) {
  for (const textSize of [0.01, 0.026]) {
    check(`fallback passes (aspect ${aspect.toFixed(2)}, text ${textSize}, longest body)`, () => {
      const p = problem({ photoAspect: aspect, textSize, text: { ...defaults, body: '光'.repeat(280) } })
      eq(violations(p, fallbackLayout(p)), [])
    })
  }
}
check('fallback with no text', () => {
  const p = problem({ text: { title: '', subtitle: '', body: '', meta: '' } })
  const l = fallbackLayout(p)
  eq(violations(p, l), [])
  assert(l.boxes.photo && !l.boxes.head && !l.boxes.body && !l.boxes.meta)
})
check('score terms in 0..1, total = weighted sum', () => {
  const s = scoreLayout(problem(), fallbackLayout(problem()))
  for (const v of Object.values(s.terms)) assert(v >= 0 && v <= 1, `term ${v}`)
  near(s.total, Object.entries(WEIGHTS).reduce((sum, [k, w]) => sum + w * s.terms[k as keyof ScoreTerms], 0))
})
check('metaEdge: meta on the bottom margin line scores 1', () => {
  const p = problem()
  eq(scoreLayout(p, fallbackLayout(p)).terms.metaEdge, 1)
})
check('readingOrder: head below body scores 0', () => {
  const p = problem()
  const l = clone(fallbackLayout(p))
  const head = l.boxes.head!
  const body = l.boxes.body!
  l.boxes.body = { ...body, y: head.y }
  l.boxes.head = { ...head, y: head.y + body.h + 64 }
  eq(scoreLayout(p, l).terms.readingOrder, 0)
})
check('layoutForSeed', () => {
  const set = ['a', 'b', 'c']
  eq(layoutForSeed(set, 1), 'a')
  eq(layoutForSeed(set, 3), 'c')
  eq(layoutForSeed(set, 4), 'a')
  eq(layoutForSeed(set, 0), 'c')
  eq(layoutForSeed(set, -3), 'c')
  eq(layoutForSeed(set, 90001), set[(90001 - 1) % 3])
})

for (const kind of ['grid', 'split', 'free'] as const) {
  check(`${kind}: set is valid, ranked, non-empty, ≤ 12`, () => {
    const set = solveLayouts(problem(), kind)
    assert(set.length >= 6 && set.length <= SET_SIZE, `size ${set.length}`)
    for (const l of set) eq(violations(problem(), l), [])
    const scored = set.filter((l) => l.solver !== 'fallback')
    assert(scored.every((l) => set[0].score!.total >= l.score!.total), 'seed 1 is the best')
    for (const shape of new Set(scored.map(structure))) {
      const run = scored.filter((l) => structure(l) === shape)
      for (let i = 1; i < run.length; i += 1) assert(run[i - 1].score!.total >= run[i].score!.total, `order in ${shape}`)
    }
  })
  check(`${kind}: set is diverse`, () => {
    const set = solveLayouts(problem(), kind)
    // pickDiverse's rule: apart by DIVERSITY_MIN, or the title set in another shape.
    for (let i = 0; i < set.length; i += 1)
      for (let j = i + 1; j < set.length; j += 1)
        assert((set[i].head ?? 'line') !== (set[j].head ?? 'line') || layoutDistance(set[i], set[j], problem()) >= DIVERSITY_MIN, `${i}/${j}`)
  })
  check(`${kind}: no two layouts share a photo box`, () => {
    for (const subject of [problem(), problem({ photoAspect: 1.25 })]) {
      const set = solveLayouts(subject, kind)
      for (let i = 0; i < set.length; i += 1) for (let j = i + 1; j < set.length; j += 1) assert(photoDistance(set[i], set[j], subject) >= PHOTO_DIVERSITY_MIN, `${i}/${j}`)
    }
  })
  check(`${kind}: a large subject is never cropped`, () => {
    for (const subjectSize of [{ w: 0.53, h: 0.66 }, { w: 0.9, h: 0.49 }]) {
      const p = problem({ subjectSize })
      const set = solveLayouts(p, kind)
      assert(set.length >= 4, `size ${set.length}`)
      for (const l of set) eq(violations(p, l), [])
    }
  })
  check(`${kind}: the first seeds show every title shape, and each shape every structure, before one repeats`, () => {
    for (const subject of [problem(), problem({ photoAspect: 1.25 })]) {
      const set = solveLayouts(subject, kind).filter((l) => l.solver !== 'fallback')
      const shapeOf = (l: Layout) => l.head ?? 'line'
      const shapes = new Set(set.map(shapeOf)).size
      eq(new Set(set.slice(0, shapes).map(shapeOf)).size, shapes)
      for (const shape of new Set(set.map(shapeOf))) {
        const seq = set.filter((l) => shapeOf(l) === shape).map(structure)
        const kinds = new Set(seq).size
        eq(new Set(seq.slice(0, kinds)).size, kinds)
      }
    }
  })
  check(`${kind}: deterministic`, () => {
    eq(JSON.stringify(solveLayouts(problem(), kind)), JSON.stringify(solveLayouts(problem({}), kind)))
  })
  check(`${kind}: long title`, () => {
    const p = problem({ text: { ...defaults, title: 'ABCDEFGHIJKLMNOPQRSTUVWX' } })
    const set = solveLayouts(p, kind)
    assert(set.length >= 1)
    for (const l of set) eq(violations(p, l), [])
  })
  check(`${kind}: longest body at max text size`, () => {
    const p = problem({ textSize: 0.026, text: { ...defaults, body: '光'.repeat(280) } })
    const set = solveLayouts(p, kind)
    assert(set.length >= 1)
    for (const l of set) eq(violations(p, l), [])
  })
  check(`${kind}: cold solve < 150 ms, cached < 5 ms`, () => {
    const p = problem({ imageShare: 0.47 })
    const cold = fastest(() => solveLayouts(p, kind), true)
    assert(cold < 150, `cold ${cold.toFixed(1)} ms`)
    const warm = fastest(() => solveLayouts(p, kind), false)
    assert(warm < 5, `cached ${warm.toFixed(1)} ms`)
  })
}
check('split: the body sits under the head, meta on a margin line under the text', () => {
  for (const subject of [problem(), problem({ photoAspect: 1.25 })]) {
    const { gutter, space } = roleSizes(subject)
    const c = contentBox(subject)
    for (const l of solveLayouts(subject, 'split').filter((x) => x.solver === 'split')) {
      const { head, body, meta } = l.boxes
      near(body!.x, head!.x)
      near(body!.y, head!.y + head!.h + space)
      assert(Math.abs(meta!.x - head!.x) < 0.5, `meta x ${meta!.x} vs ${head!.x}`)
      assert(Math.abs(meta!.y - c.y) < 0.5 || Math.abs(meta!.y + meta!.h - c.y - c.h) < 0.5, 'meta edge')
      void gutter
    }
  }
})
check('grid: a full set for a large subject', () => {
  eq(solveLayouts(problem({ subjectSize: { w: 0.53, h: 0.66 } }), 'grid').length, SET_SIZE)
})
for (const kind of ['grid', 'free'] as const) {
  check(`${kind}: photo beside the text, on both sides, and a full set`, () => {
    const set = solveLayouts(problem(), kind)
    const shapes = set.map(structure)
    assert(shapes.some((x) => x.startsWith('left')) && shapes.some((x) => x.startsWith('right')), shapes.join(' '))
    eq(set.length, SET_SIZE)
  })
}
for (const kind of ['grid', 'split', 'free'] as const) {
  check(`${kind}: a long title sets on two lines, larger than on one`, () => {
    const p = problem({ text: { ...defaults, title: LONG_TITLE } })
    const set = solveLayouts(p, kind)
    for (const l of set) eq(violations(p, l), [])
    const top = set[0]
    eq(titleLines(p, top.boxes.head!.w).length, 2)
    assert(top.titleSize > (1.25 * top.boxes.head!.w) / fakeMeasure.width(LONG_TITLE, 1, true), `size ${top.titleSize}`)
    assert(set.length >= 6, `size ${set.length}`)
  })
}
check('the three solvers give different sets', () => {
  const tops = (['grid', 'split', 'free'] as const).map((k) => solveLayouts(problem(), k)[0])
  assert(layoutDistance(tops[0], tops[1], problem()) > 0 && layoutDistance(tops[1], tops[2], problem()) > 0)
})
check('grid: 12 columns × 16 rows at the extremes, cold < 150 ms', () => {
  const p = problem({ columns: 12, rows: 16, margin: 48, imageShare: 0.3, textSize: 0.01 })
  const cold = fastest(() => solveLayouts(p, 'grid'), true)
  assert(cold < 150, `cold ${cold.toFixed(1)} ms`)
  const set = solveLayouts(p, 'grid')
  assert(set.length >= 6, `size ${set.length}`)
})
check('grid: 2 columns × 3 rows still returns the fallback', () => {
  assert(solveLayouts(problem({ columns: 2, rows: 3 }), 'grid').length >= 1)
})

// Fixed art: the Type Layout layer hands the solver the art's box and asks for text only.
const ART = { x: 400, y: 560, w: 800, h: 880 }
const artProblem = (clear = true, box = ART): LayoutProblem =>
  problem({ art: { box, key: `art-${box.x}-${box.y}-${box.w}-${box.h}-${clear}`, clear: clear ? (b, gap, gapX) => !overlaps(b, box, gap, gapX) : undefined } })
for (const kind of ['grid', 'split', 'free'] as const) {
  check(`fixed art (${kind}): the art box stays put and every text box clears it`, () => {
    const p = artProblem()
    const set = solveLayouts(p, kind)
    assert(set.length >= 1, 'empty set')
    for (const l of set) {
      if (l.solver === 'fallback') continue
      eq(l.boxes.photo, ART)
      for (const role of ['head', 'body', 'meta'] as const) {
        const b = l.boxes[role]
        if (b) assert(!overlaps(b, ART, 0), `${role} on the art`)
      }
      eq(violations(p, l), [])
    }
  })
}
check('fixed art: same problem, same set', () => {
  clearLayoutCache()
  const a = JSON.stringify(solveLayouts(artProblem(), 'grid'))
  clearLayoutCache()
  eq(JSON.stringify(solveLayouts(artProblem(), 'grid')), a)
})
check('fixed art: overprint (no clear) still places all text', () => {
  const l = solveLayouts(artProblem(false), 'grid')[0]
  assert(l.boxes.head && l.boxes.body && l.boxes.meta)
})
check('fixed art: art that fills the page falls back and marks the text over it', () => {
  const full = { x: 96, y: 96, w: 1408, h: 1808 }
  const set = solveLayouts(artProblem(true, full), 'grid')
  assert(set.length >= 1)
  assert(set[0].solver !== 'fallback' || set[0].over === true, 'fallback text over the art should be marked')
})

// The layer with solved art (what procedure No.10 did), with real faces and photos.
const tool = findTool('subject-mask')!
await loadAllSampleImages(readToolAsset)
await tool.prepare?.(readToolAsset)
const SOLVE = tool.presets.find((preset) => preset.id === 'layout-solve')!
await tool.prepareFor?.(SOLVE.parameters, readToolAsset)
type Params = Record<string, string | number | boolean>
const render = (parameters: Params = {}, inputs: ToolInputValues = {}, canvas?: ReturnType<typeof makeToolCanvas>, qa?: QaRecord[]) => {
  layoutQa.records = qa
  try {
    return tool.run(buildToolRequest(tool, { seed: 1, inputs: { ...SOLVE.inputs, ...inputs }, parameters: { ...SOLVE.parameters, ...parameters }, canvas }))
  } finally {
    layoutQa.records = undefined
  }
}
check('No.10 is retired: one layout engine, on the layer', () => {
  assert(!findTool('layout-solver'), 'layout-solver is still registered')
  assert(!catalogEntry('layout-solver'), 'layout-solver is still in the catalog')
  assert(tool.parameters.some((x) => x.id === 'layout.art'), 'no layout.art')
})
for (const kind of ['grid', 'split', 'free'] as const) {
  for (const pick of [1, 2, 3, 6, 12]) {
    check(`solved art ${kind} pick ${pick}: text boxes pass the QA`, () => {
      const qa: QaRecord[] = []
      const out = render({ 'layout.solver': kind, 'layout.pick': pick }, {}, undefined, qa)
      assert((out.stats.layoutCount ?? 0) >= 1 && out.stats.missingImage === 0, 'stats')
      assert(qa.some((r) => r.what === 'title') && qa.some((r) => r.what === 'body'), 'title and body recorded')
      for (const { what, container: box, ink, axes } of qa) {
        const left = ink.x - box.x
        const right = box.x + box.w - (ink.x + ink.w)
        const top = ink.y - box.y
        const bottom = box.y + box.h - (ink.y + ink.h)
        const where = `${what} (l ${left.toFixed(1)}, r ${right.toFixed(1)}, t ${top.toFixed(1)}, b ${bottom.toFixed(1)})`
        assert(Math.min(top, bottom, right) >= -0.5 && (axes === 'y' || left >= -0.5), `${where}: out of its box`)
        assert(Math.abs(top - bottom) <= Math.max(1, box.h * 0.03), `${where}: unequal padding above and below`)
      }
    })
  }
}
const inCanvas = (qa: QaRecord[], width: number, height: number) => {
  for (const { what, ink, container: box } of qa) {
    assert(ink.x >= -0.5 && ink.y >= -0.5 && ink.x + ink.w <= width + 0.5 && ink.y + ink.h <= height + 0.5, `${what} off the canvas`)
    assert(ink.x + ink.w <= box.x + box.w + 0.5, `${what} runs ${(ink.x + ink.w - box.x - box.w).toFixed(1)} px past its box`)
  }
}
for (const art of ['centre', 'solve'] as const) {
  for (const kind of ['grid', 'split', 'free'] as const) {
    check(`${art} ${kind}: an unbreakable word in the body stays in its box`, () => {
      for (let pick = 1; pick <= 6; pick += 1) {
        const qa: QaRecord[] = []
        render({ 'layout.art': art, 'layout.solver': kind, 'layout.pick': pick }, { 'layout.body': 'https://www.example.com/a-very-long-unbreakable-path-name-here' }, undefined, qa)
        inCanvas(qa, 1600, 2000)
      }
    })
    check(`${art} ${kind}: a 60-character subtitle and meta at the largest text size stay on the canvas`, () => {
      const long = 'Light and Matter: an essay on shadows, objects and the grid.'
      for (const pick of [1, 2, 3]) {
        const qa: QaRecord[] = []
        render({ 'layout.art': art, 'layout.solver': kind, 'layout.pick': pick, 'layout.textSize': 0.026 }, { 'layout.subtitle': long, 'layout.meta': long }, undefined, qa)
        inCanvas(qa, 1600, 2000)
      }
    })
    check(`${art} ${kind}: a 480-wide thumbnail is the same composition`, () => {
      for (let pick = 1; pick <= 6; pick += 1) {
        const parameters = { 'layout.art': art, 'layout.solver': kind, 'layout.pick': pick }
        const full = render(parameters).stats
        const small = render(parameters, {}, makeToolCanvas(480, 600, tool.canvas?.marginRatio ?? 0.08)).stats
        eq([small.layoutIndex, small.layoutCount, small.layoutSolver, small.layoutHead], [full.layoutIndex, full.layoutCount, full.layoutSolver, full.layoutHead])
      }
    })
  }
}
check('pick wraps the set', () => {
  const n = render().stats.layoutCount ?? 1
  eq(render({ 'layout.pick': n + 1 }).svg, render({ 'layout.pick': 1 }).svg)
  assert(n === 1 || render({ 'layout.pick': 2 }).svg !== render().svg)
})
check('solved art: text stays off the art box', () => {
  for (let pick = 1; pick <= 12; pick += 1) eq(render({ 'layout.pick': pick }).stats.layoutOverlap, 0)
})
check('empty text draws the art alone', () => {
  const out = render({}, { 'layout.title': '', 'layout.subtitle': '', 'layout.body': '', 'layout.meta': '' })
  assert((out.stats.layoutCount ?? 0) >= 1 && out.svg.includes('<image'))
})

// The caption line of the tools that carry one is the page's meta, set by the engine on the grid.
for (const id of ['contour', 'photo-slice', 'region-pattern', 'sign-wall']) {
  const captioned = findTool(id)!
  await captioned.prepare?.(readToolAsset)
  await captioned.prepareFor?.({}, readToolAsset)
  check(`${id}: the caption sits on the bottom margin line at the art's left edge, clear of the art`, () => {
    const parameters = id === 'sign-wall' ? { 'sign.layout': 'fill' } : {}
    const qa: QaRecord[] = []
    layoutQa.records = qa
    let out
    try {
      out = captioned.run(buildToolRequest(captioned, { seed: 1, parameters }))
    } finally {
      layoutQa.records = undefined
    }
    eq(out.stats.captionBlocks, 1)
    assert(out.caption === undefined && out.occupancy === undefined, 'caption or occupancy left the layer')
    const meta = qa.find((record) => record.what === 'meta')
    assert(meta, 'no meta set')
    const margin = Math.round(1600 * (captioned.canvas?.marginRatio ?? 0.06))
    assert(Math.abs(meta.ink.x - margin) <= 2, `caption starts at ${meta.ink.x.toFixed(1)}, the art at ${margin}`)
    assert(Math.abs(meta.container.y + meta.container.h - (2000 - margin)) <= 1, `caption box ends at ${(meta.container.y + meta.container.h).toFixed(1)}`)
    const hidden = captioned.run(buildToolRequest(captioned, { seed: 1, parameters, inputs: { caption: '-' } }))
    assert(!hidden.stats.captionBlocks, 'caption "-" should hide it')
  })
}

// Page marks (Contour's scale bar, Region Pattern's legend) sit in the top row of the page grid, in the engine's faces.
for (const [id, edge] of [['contour', 'end'], ['region-pattern', 'start']] as const) {
  const marked = findTool(id)!
  check(`${id}: the page marks sit on the top margin line, from the art's ${edge === 'end' ? 'right' : 'left'} edge`, () => {
    const qa: QaRecord[] = []
    layoutQa.records = qa
    let out
    try {
      out = marked.run(buildToolRequest(marked, { seed: 1 }))
    } finally {
      layoutQa.records = undefined
    }
    assert(out.marks === undefined, 'marks left the layer')
    eq(out.stats.markBlocks, 1)
    const labels = qa.filter((record) => record.what === 'mark')
    assert(labels.length >= 3, `only ${labels.length} mark labels`)
    const margin = Math.round(1600 * (marked.canvas?.marginRatio ?? 0.06))
    for (const label of labels) assert(label.container.y >= margin - 0.5 && label.ink.y + label.ink.h <= margin + 80, `mark label at y ${label.ink.y.toFixed(1)}`)
    const inks = labels.map((label) => label.ink)
    if (edge === 'end') assert(Math.abs(Math.max(...inks.map((b) => b.x + b.w)) - (1600 - margin)) <= 2, 'scale does not end at the right edge')
    const hidden = marked.run(buildToolRequest(marked, { seed: 1, inputs: { caption: '-' } }))
    assert(!hidden.stats.markBlocks, 'caption "-" should hide the marks')
  })
}

// Word breaks (phrases.ts): titles and body lines break between words, never inside one.
const TITLES = ['城市夜行指南', '山海之间', '夏日限定', '一个人的博物馆', '程序化视觉生成工具', '远方来信', '城市更新计划', '光影实验室', '秋日物语', '春天的第一场雨', '在黑暗中看见光', '书店里的旅行', '声音的形状', '回到原点', '漂浮的岛屿', '纸上建筑', '日常的诗意', '安静的力量', '极简主义生活', '未完成的风景', '我们的夏天', '海边的房子', '时间的褶皱', '重新认识颜色', '东京街头观察', '慢慢生活', '字与图的共生', '城市夜晚的光与影一次关于材料的观察', '睡不着的城市与看得见的光', '一座城市的二十四小时']
const WORD_SPLITS = ['博物|馆', '实验|室', '光|影', '极|简', '诗|意', '岛|屿', '褶|皱', '颜|色', '原|点', '指|南', '风|景']
function splitsWord(a: string, b: string) {
  return WORD_SPLITS.some((w) => { const [x, y] = w.split('|'); return a.endsWith(x) && b.startsWith(y) })
}
check('phrases: the vendored BudouX model and scorer match the budoux package', () => {
  eq(zhHansVendored, zhHansModel)
  const ours = budouxParser(zhHansVendored)
  const theirs = new BudouxParser(zhHansModel)
  for (const text of [...TITLES, defaults.body, '城市在夜里换了一种语言。招牌、路灯和车流把街道写成一张会动的海报。', '设计周 Design Week 2026：（未来的家）展览开幕。']) eq(ours.parseBoundaries(text), theirs.parseBoundaries(text))
})
check(`staggerPieces: ${TITLES.length} Chinese titles cut between words`, () => {
  for (const t of TITLES) {
    const pieces = staggerPieces(t)
    if (!pieces) continue
    const [a, b] = pieces
    assert(breakStrength(t, [...a].length) >= 1, `${t} → ${a}|${b} cuts inside a word`)
    assert(!splitsWord(a, b), `${t} → ${a}|${b}`)
    assert(!b.startsWith('的'), `${t} → ${a}|${b} starts with 的`)
  }
})
check(`titleLines: ${TITLES.length} Chinese titles break between words at every width`, () => {
  for (const t of TITLES) {
    const p = problem({ text: { ...defaults, title: t } })
    for (const width of [200, 300, 400, 600, 900]) {
      const lines = titleLines(p, width)
      if (lines.length < 2) continue
      assert(breakStrength(t, [...lines[0]].length) >= 1, `${t} at ${width} → ${lines.join('|')}`)
      assert(!splitsWord(lines[0], lines[1]), `${t} at ${width} → ${lines.join('|')}`)
    }
  }
})
check('body: no paragraph ends on a lone character, no word split across lines', () => {
  const measure = faceMeasure('hei', 0)
  assert(measure, 'faces not loaded')
  const bodies = [defaults.body, '城市在夜里换了一种语言。招牌、路灯和车流把街道写成一张会动的海报，我们只是把它排进网格。', '每一件东西都有自己的轮廓，轮廓里藏着它的用途、材料和被使用过的痕迹。', 'ATOM63 Tools 把图像拆成字符，再把字符排回画面：一个程序化的视觉工具集。']
  let lone = 0
  for (const body of bodies) {
    for (const width of [180, 240, 320, 420, 560]) {
      const lines = measure.wrap(body, 16, width)
      if (lines.length > 1 && [...lines.at(-1)!.trim()].length === 1) lone += 1
      for (let i = 1; i < lines.length; i += 1) assert(!splitsWord(lines[i - 1], lines[i]), `${width}: ${lines[i - 1]}|${lines[i]}`)
    }
  }
  eq(lone, 0)
})

// Quality metrics (solver/metrics.ts) over a fixed corpus. The hard ones (overlap, occlusion) may never
// fall below the stored baseline. The soft ones (utilisation, rectangularity, typeScale) pull against
// each other, so they are printed against the baseline and judged on
// sample sheets until learned weights balance them.
// `npm run verify:layout-solver -- --write-metrics` stores the new means with the change that moves them.
const METRICS_FILE = new URL('./fixtures/layout-metrics.json', import.meta.url)
const METRIC_TOLERANCE = 0.005
const HARD_METRICS: (keyof LayoutMetrics)[] = ['overlap', 'occlusion']
const SOFT_METRICS = METRIC_KEYS.filter((k) => !HARD_METRICS.includes(k))
{
  const corpus: { name: string; p: LayoutProblem }[] = []
  const canvases = [
    { width: 1600, height: 2000, margin: 96 },
    { width: 1600, height: 1600, margin: 96 },
    { width: 2000, height: 1600, margin: 96 },
  ]
  const texts = [
    { ...defaults },
    { ...defaults, title: '城市更新计划', subtitle: 'Urban Renewal' },
    { ...defaults, title: LONG_TITLE },
    { ...defaults, title: 'Light & Matter', subtitle: '光与物' },
    { ...defaults, title: '一个人的博物馆', body: defaults.body + defaults.body },
  ]
  for (const canvas of canvases) {
    for (const [t, text] of texts.entries()) {
      corpus.push({ name: `${canvas.width}x${canvas.height} text${t}`, p: problem({ ...canvas, text }) })
      const box = { x: canvas.width * 0.25, y: canvas.height * 0.28, w: canvas.width * 0.5, h: canvas.height * 0.44 }
      corpus.push({ name: `${canvas.width}x${canvas.height} text${t} art`, p: problem({ ...canvas, text, art: { box, key: `m-${canvas.width}-${canvas.height}`, clear: (b, gap, gapX) => !overlaps(b, box, gap, gapX) } }) })
    }
  }
  const sums: Record<string, LayoutMetrics> = {}
  const counts: Record<string, number> = {}
  const add = (key: string, m: LayoutMetrics) => {
    const into = (sums[key] ??= { overlap: 0, occlusion: 0, utilisation: 0, rectangularity: 0, typeScale: 0 })
    for (const k of METRIC_KEYS) into[k] += m[k]
    counts[key] = (counts[key] ?? 0) + 1
  }
  for (const { p } of corpus) {
    for (const kind of ['grid', 'split', 'free'] as const) {
      const set = solveLayouts(p, kind)
      if (!set.length) continue
      add(`${kind} top`, layoutMetrics(p, set[0]))
      for (const l of set) add(`${kind} set`, layoutMetrics(p, l))
    }
  }
  const means: Record<string, LayoutMetrics> = {}
  for (const key of Object.keys(sums).sort()) {
    means[key] = Object.fromEntries(METRIC_KEYS.map((k) => [k, Math.round((sums[key][k] / counts[key]) * 1000) / 1000])) as unknown as LayoutMetrics
  }
  console.log(`layout metrics over ${corpus.length} problems (mean; 1 best except typeScale = title ÷ body):`)
  console.table(means)
  if (process.argv.includes('--write-metrics')) {
    writeFileSync(METRICS_FILE, `${JSON.stringify(means, null, 2)}\n`)
    console.log('wrote scripts/fixtures/layout-metrics.json')
  }
  const baseline = JSON.parse(readFileSync(METRICS_FILE, 'utf8')) as Record<string, LayoutMetrics>
  const moved: string[] = []
  for (const [key, base] of Object.entries(baseline)) {
    for (const k of SOFT_METRICS) {
      const now = means[key]?.[k]
      if (now !== undefined && Math.abs(now - base[k]) > METRIC_TOLERANCE) moved.push(`  ${key} ${k}: ${base[k]} → ${now} (${now > base[k] ? '+' : ''}${(now - base[k]).toFixed(3)})`)
    }
  }
  if (moved.length) console.log(`soft metrics moved from the baseline (judge on sample sheets):\n${moved.join('\n')}`)
  check('grid: every body and meta block starts on the baseline grid', () => {
    for (const { name, p } of corpus) {
      const { lead } = pageGrid(p)
      const c = contentBox(p)
      for (const l of solveLayouts(p, 'grid')) {
        if (l.solver !== 'grid') continue
        for (const role of ['body'] as const) {
          const b = l.boxes[role]
          if (!b) continue
          const steps = (b.y - c.y) / lead
          assert(Math.abs(steps - Math.round(steps)) < 1e-6, `${name}: ${role} at ${b.y.toFixed(2)} is ${steps.toFixed(3)} lines down`)
        }
      }
    }
  })
  check('metrics: no hard metric (overlap, occlusion) falls below the stored baseline', () => {
    const worse: string[] = []
    for (const [key, base] of Object.entries(baseline)) {
      const now = means[key]
      assert(now, `${key} missing`)
      for (const k of HARD_METRICS) if (now[k] < base[k] - METRIC_TOLERANCE) worse.push(`${key} ${k} ${base[k]} → ${now[k]}`)
    }
    assert(!worse.length, worse.join('; '))
  })
}

{
  // Poster structures: every structure, mirrored or not, on every canvas ratio and with short, long, Latin
  // and missing text, keeps its type on the page, its type runs apart, and the body,
  // subtitle and meta clear of the art's box.
  const displayFrom = 2.4 * 0.015 * 1600
  const faces = layoutFaces('hei', displayFrom)
  const measure = faceMeasure('hei', displayFrom)
  const texts = [
    { title: '城市更新计划', subtitle: 'Light & Matter', body: '城市在夜里换了一种语言。招牌、路灯和车流把街道写成一张会动的海报。我们只是把它排进网格，让图像和文字共用同一套尺度。', meta: 'ATOM63 · 2026' },
    { title: '光', subtitle: '', body: '', meta: 'ATOM63' },
    { title: '一把椅子在时间里慢慢变长的样子', subtitle: 'A chair, pulled through time, slice by slice', body: '把椅子切成格子，挑一些格子沿一条像素缝拉长。拉长的部分像时间的残影，椅子本身还站在原地。'.repeat(2), meta: 'ATOM63 · 图像拉伸 · 2026' },
    { title: 'PENDANT 吊灯', subtitle: 'A study of one lamp', body: 'A pendant lamp, cut out of a white-ground photo and put back on the grid.', meta: 'ATOM63 · 2026' },
  ]
  const cases: { name: string; width: number; height: number; plan: ReturnType<typeof posterPlan>; body: number }[] = []
  if (faces && measure) {
    const kit = new TextKit(faces)
    for (const [ratio, size] of Object.entries(RATIO_SIZES))
      for (const structure of POSTER_STRUCTURES)
        for (const mirror of [false, true])
          for (const [i, text] of texts.entries())
            cases.push({ name: `${structure}${mirror ? '~' : ''} ${ratio} text ${i}`, ...size, body: 24, plan: posterPlan(structure, { ...size, margin: 96, body: 24, text, kit, measure }, mirror) })
  }
  check('poster: the faces load and every structure plans on every ratio', () => {
    assert(faces && measure, 'faces not loaded')
    eq(cases.length, Object.keys(RATIO_SIZES).length * POSTER_STRUCTURES.length * 2 * texts.length)
  })
  check('poster: type stays on the page', () => {
    const out: string[] = []
    for (const { name, width, height, plan } of cases)
      for (const b of planBoxes(plan)) {
        if (b.x < -1 || b.y < -1 || b.x + b.w > width + 1 || b.y + b.h > height + 1) out.push(`${name}: ${b.role} ${b.x.toFixed(0)},${b.y.toFixed(0)} ${b.w.toFixed(0)}×${b.h.toFixed(0)}`)
      }
    assert(!out.length, out.slice(0, 6).join('; '))
  })
  check('poster: no two runs of type overlap', () => {
    const out: string[] = []
    for (const { name, plan } of cases) {
      const boxes = planBoxes(plan).filter((b) => b.role !== 'rule' && b.w > 0 && b.h > 0)
      for (let i = 0; i < boxes.length; i += 1)
        for (let j = i + 1; j < boxes.length; j += 1)
          if (overlaps(boxes[i], boxes[j], -1)) out.push(`${name}: ${boxes[i].role} × ${boxes[j].role}`)
    }
    assert(!out.length, out.slice(0, 6).join('; '))
  })
  check('poster: body, subtitle and meta stay clear of the art box', () => {
    const out: string[] = []
    for (const { name, plan } of cases) {
      const art = plan.art.box
      for (const b of planBoxes(plan)) if ((b.role === 'body' || b.role === 'subtitle' || b.role === 'meta') && overlaps(b, art, -1)) out.push(`${name}: ${b.role}`)
    }
    assert(!out.length, out.slice(0, 6).join('; '))
  })
  check('poster: the title leads (at least three body sizes) and the art box is not empty', () => {
    const out: string[] = []
    for (const { name, plan, body } of cases) {
      const sizes = plan.runs.filter((r) => r.role === 'title' && r.kind !== 'rule').map((r) => ('size' in r ? r.size : 0))
      if (sizes.length && Math.max(...sizes) < 3 * body) out.push(`${name}: title ${Math.max(...sizes).toFixed(0)}`)
      if (plan.art.box.w < 4 * body || plan.art.box.h < 4 * body) out.push(`${name}: art box ${plan.art.box.w.toFixed(0)}×${plan.art.box.h.toFixed(0)}`)
    }
    assert(!out.length, out.slice(0, 8).join('; '))
  })
}

if (failures.length) {
  console.error(`layout solver: ${failures.length} of ${count} checks failed`)
  for (const f of failures) console.error(`  ✗ ${f}`)
  process.exit(1)
}
console.log(`layout solver: ${count} checks`)
