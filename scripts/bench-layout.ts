/**
 * The layout benchmark: every poster structure against the layout standard in docs/LAYOUT_STANDARD.md.
 *
 * Two levels:
 * - Plans: 10 structures × mirrored or not × 5 canvas ratios × the text corpus below (short, long, Latin,
 *   mixed, numbers, punctuation, empty fields, Traditional Chinese, Japanese, Korean).
 * - Renders: every tool's layout preset through the real layer, every structure, three ratios, with the
 *   art's real ink (occupancy cells) placed as the layer places it.
 *
 * Hard checks fail the run. Soft scores (PosterLayout / CGL metrics and our own) are printed against the
 * baseline in scripts/fixtures/layout-bench.json; `--write` stores the current scores as the baseline.
 * `--report <file.md>` writes the full report.
 *
 * Usage: tsx scripts/bench-layout.ts [--write] [--report out.md] [--quick]
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { findTool, tools as allTools } from '../src/tools'
import { buildToolRequest } from '../src/tools/request'
import { loadAllSampleImages } from '../src/tools/image/store'
import { LAYOUT_PREFIX, layoutQa, readableAccent, readableInk, contrastRatio, type PosterQa } from '../src/tools/layout/layer'
import { faceMeasure, layoutFaces } from '../src/tools/layout/measure'
import { loadPhrases, breakStrength } from '../src/tools/layout/phrases'
import { POSTER_STRUCTURES, bareText, choosePoster, posterIssues, posterMissing, posterPlan, type PosterPlan, type PosterText, type Run } from '../src/tools/layout/poster'
import { overlaps } from '../src/tools/layout/solver/geometry'
import type { Box } from '../src/tools/layout/solver/types'
import { TextKit } from '../src/tools/micrographics/text'
import { RATIO_SIZES, type RatioId } from '../src/tools/ratios'
import type { ToolInputValues } from '../src/tools/types'
import { readToolAsset } from './toolAssets'

// Photo Print has no type layout of its own: a page sets its type.
const tools = allTools.filter((tool) => tool.parameters.some((parameter) => parameter.id.startsWith(LAYOUT_PREFIX)))

const args = process.argv.slice(2)
const WRITE = args.includes('--write')
const QUICK = args.includes('--quick')
const reportAt = args.includes('--report') ? args[args.indexOf('--report') + 1] : undefined
const BASELINE = 'scripts/fixtures/layout-bench.json'

await loadPhrases()
const host = findTool('subject-mask')!
await loadAllSampleImages(readToolAsset)
await host.prepare?.(readToolAsset)
await host.prepareFor?.({ 'layout.mode': 'avoid' }, readToolAsset)

// ---------------------------------------------------------------------------------------------------
// Corpus

/** Scripts the faces cover: GB2312 Han, kana, Latin, digits, CJK and ASCII punctuation. */
type Script = 'supported' | 'unsupported'
interface Sample extends PosterText {
  id: string
  script: Script
}
const DEFAULT_BODY = '城市在夜里换了一种语言。招牌、路灯和车流把街道写成一张会动的海报。我们只是把它排进网格，让图像和文字共用同一套尺度。'
const CORPUS: Sample[] = [
  { id: 'zh-6', script: 'supported', title: '城市更新计划', subtitle: 'Light & Matter', body: DEFAULT_BODY, meta: 'ATOM63 · 2026' },
  { id: 'zh-1-empty', script: 'supported', title: '光', subtitle: '', body: '', meta: 'ATOM63' },
  { id: 'zh-2', script: 'supported', title: '灯下', subtitle: 'Under the lamp', body: '夜里只留一盏台灯。光落在桌面上，形成一个温暖的圆。', meta: 'ATOM63 · 2026' },
  { id: 'zh-3', script: 'supported', title: '夜行者', subtitle: 'Night walker', body: DEFAULT_BODY, meta: 'ATOM63 · 2026' },
  { id: 'zh-4', script: 'supported', title: '夏日限定', subtitle: 'Summer only', body: DEFAULT_BODY, meta: 'ATOM63 · 2026' },
  { id: 'zh-8', script: 'supported', title: '一个人的博物馆计划', subtitle: 'A museum for one', body: DEFAULT_BODY, meta: 'ATOM63 · 2026' },
  { id: 'zh-12', script: 'supported', title: '睡不着的城市与看得见的光', subtitle: 'Sleepless cities, visible light', body: DEFAULT_BODY, meta: 'ATOM63 · 2026' },
  { id: 'zh-16-long', script: 'supported', title: '一把椅子在时间里慢慢变长的样子', subtitle: 'A chair, pulled through time, slice by slice', body: '把椅子切成格子，挑一些格子沿一条像素缝拉长。拉长的部分像时间的残影，椅子本身还站在原地。'.repeat(2), meta: 'ATOM63 · 图像拉伸 · 2026' },
  { id: 'zh-24', script: 'supported', title: '城市夜晚的光与影一次关于材料与时间的长久观察记录', subtitle: 'Notes', body: DEFAULT_BODY, meta: 'ATOM63' },
  { id: 'mixed', script: 'supported', title: 'PENDANT 吊灯', subtitle: 'A study of one lamp', body: 'A pendant lamp, cut out of a white-ground photo and put back on the grid.', meta: 'ATOM63 · 2026' },
  { id: 'latin-1', script: 'supported', title: 'LAMP', subtitle: 'Object study no. 4', body: 'One lamp, one grid, one evening of light.', meta: 'ATOM63 · 2026' },
  { id: 'latin-long', script: 'supported', title: 'The Shape of Light in a Quiet Room', subtitle: 'An essay', body: 'Light enters at an angle, finds the table and stops. Everything else in the room is arranged around that one bright shape.', meta: 'ATOM63 · 2026' },
  { id: 'numbers', script: 'supported', title: '2026', subtitle: 'Annual report', body: '十二个月，六百张海报，一套网格。', meta: '2026.12.15 — 2027.01.20' },
  { id: 'number-mix', script: 'supported', title: 'No.63 字体实验', subtitle: 'Type lab', body: DEFAULT_BODY, meta: 'ATOM63 · 2026' },
  { id: 'punct', script: 'supported', title: '「未完成」的风景', subtitle: '(Unfinished) landscapes', body: '风景从来没有完成过：山在长高，河在改道，我们只是在某一刻按下快门。「完成」只是一个比喻（或者一个借口）。', meta: 'ATOM63 · 2026' },
  { id: 'colon', script: 'supported', title: '设计周：未来的家', subtitle: 'Design Week 2026', body: '设计周 Design Week 2026：（未来的家）展览开幕。', meta: 'ATOM63 · 2026' },
  { id: 'url-body', script: 'supported', title: '链接', subtitle: 'Link', body: '地址 https://www.example.com/a-very-long-unbreakable-path-name-here 见附录。', meta: 'ATOM63' },
  { id: 'title-only', script: 'supported', title: '城市', subtitle: '', body: '', meta: '' },
  { id: 'no-title', script: 'supported', title: '', subtitle: 'Untitled', body: DEFAULT_BODY, meta: 'ATOM63 · 2026' },
  { id: 'long-subtitle', script: 'supported', title: '远方来信', subtitle: 'Letters from far away, read aloud on a winter evening by the window', body: DEFAULT_BODY, meta: 'ATOM63 · 2026' },
  { id: 'long-meta', script: 'supported', title: '远方来信', subtitle: 'Letters', body: DEFAULT_BODY, meta: 'ATOM63 · 远方来信 · 2026.12.15 — 2027.01.20 · 上海' },
  { id: 'kana', script: 'supported', title: 'ひかり', subtitle: 'Light', body: 'ひかりとかげ。', meta: 'ATOM63 · 2026' },
  { id: 'zh-hant', script: 'unsupported', title: '海邊設計週', subtitle: 'Seaside Design Week', body: '這是一段繁體中文的說明文字。', meta: 'ATOM63 · 2026' },
  { id: 'ja', script: 'unsupported', title: '光と影の展覧会', subtitle: 'Light and shadow', body: '展覧会は東京で開かれます。', meta: 'ATOM63 · 2026' },
  { id: 'ko', script: 'unsupported', title: '서울의 밤', subtitle: 'Seoul at night', body: '서울의 밤은 빛으로 가득하다.', meta: 'ATOM63 · 2026' },
]

// clreq / JLREQ line-start and line-end prohibitions (行头禁则, 行尾禁则).
const NO_LINE_START = new Set([...'，。、；：！？）」』》〉】〕｝…—・·%‰°′″℃,.;:!?)]}'])
const NO_LINE_END = new Set([...'（「『《〈【〔｛([{'])

// ---------------------------------------------------------------------------------------------------
// Checks

interface Finding {
  check: string
  where: string
}
const findings: Finding[] = []
const counts = new Map<string, { run: number; failed: number }>()
function hard(check: string, where: string, ok: boolean, detail = '') {
  const entry = counts.get(check) ?? { run: 0, failed: 0 }
  entry.run += 1
  if (!ok) {
    entry.failed += 1
    findings.push({ check, where: detail ? `${where}: ${detail}` : where })
  }
  counts.set(check, entry)
}

const runText = (run: Run): string => (run.kind === 'line' ? run.text : run.kind === 'stack' ? run.chars.join('') : run.kind === 'body' ? run.lines.join('') : '')
const strip = (value: string) => value.replace(/\s+/g, '')
const textRuns = (plan: PosterPlan) => plan.runs.filter((run) => run.kind !== 'rule')
const sizeOf = (run: Run) => ('size' in run ? run.size : 0)

// ---------------------------------------------------------------------------------------------------
// Soft scores

interface Scores {
  /** PosterLayout Ali: mean −log(1 − d) of each element's nearest alignment, d normalised by the page. Lower is better. */
  ali: number
  /** PosterLayout Uti: share of the art-free page that the type covers. */
  uti: number
  /** Visual balance: distance of the centre of mass (type + art) from the page centre, by half the diagonal. Lower is better. */
  balance: number
  /** Whitespace: share of the page neither type nor art covers. */
  white: number
  /** Type scale: largest title size by body size. */
  scale: number
  /** Distinct start edges of the type (rounded to the 2% step). Lower is more grid-like. */
  edges: number
  /** Share of gaps between neighbouring runs that land on a whole number of 2% steps (±0.25 step). */
  ladder: number
  /** Share of title cuts at a word break (a space or a BudouX/ICU phrase break). */
  wordcut: number
  /** Art share of the page (plan box). */
  art: number
}
const SCORE_KEYS: (keyof Scores)[] = ['ali', 'uti', 'balance', 'white', 'scale', 'edges', 'ladder', 'wordcut', 'art']
const LOWER_BETTER = new Set<keyof Scores>(['ali', 'balance', 'edges'])

function rasterCover(boxes: Box[], width: number, height: number, cells = 80) {
  const cw = width / cells
  const ch = height / Math.round((cells * height) / width)
  const rows = Math.round(height / ch)
  const grid = new Uint8Array(cells * rows)
  for (const b of boxes) {
    const c0 = Math.max(0, Math.floor(b.x / cw))
    const c1 = Math.min(cells - 1, Math.floor((b.x + b.w) / cw))
    const r0 = Math.max(0, Math.floor(b.y / ch))
    const r1 = Math.min(rows - 1, Math.floor((b.y + b.h) / ch))
    for (let r = r0; r <= r1; r += 1) for (let c = c0; c <= c1; c += 1) grid[r * cells + c] = 1
  }
  return { grid, cols: cells, rows }
}

function scorePlan(plan: PosterPlan, text: PosterText, width: number, height: number, body: number): Scores {
  const runs = textRuns(plan).filter((r) => r.w > 0 && r.h > 0)
  const elements: Box[] = [...plan.runs.filter((r) => r.w > 0 && r.h > 0), plan.art.box]
  // Ali (PosterLayout, after LayoutGAN++): six alignment lines per element.
  const keys = (b: Box) => [b.x / width, (b.x + b.w / 2) / width, (b.x + b.w) / width, b.y / height, (b.y + b.h / 2) / height, (b.y + b.h) / height]
  let ali = 0
  for (const [i, a] of elements.entries()) {
    let best = 1
    const ka = keys(a)
    for (const [j, b] of elements.entries()) {
      if (i === j) continue
      const kb = keys(b)
      for (let k = 0; k < 6; k += 1) best = Math.min(best, Math.abs(ka[k] - kb[k]))
    }
    ali += -Math.log(1 - Math.min(0.999, best))
  }
  ali /= Math.max(1, elements.length)
  const onPage = (b: Box): Box => {
    const x0 = Math.max(0, b.x)
    const y0 = Math.max(0, b.y)
    return { x: x0, y: y0, w: Math.max(0, Math.min(width, b.x + b.w) - x0), h: Math.max(0, Math.min(height, b.y + b.h) - y0) }
  }
  const art = onPage(plan.art.box)
  const typeCover = rasterCover(runs.map(onPage), width, height)
  const artCover = rasterCover([art], width, height)
  let free = 0
  let used = 0
  let either = 0
  for (let i = 0; i < typeCover.grid.length; i += 1) {
    if (!artCover.grid[i]) {
      free += 1
      if (typeCover.grid[i]) used += 1
    }
    if (artCover.grid[i] || typeCover.grid[i]) either += 1
  }
  // Mass: type by area, art by area.
  let mx = 0
  let my = 0
  let mass = 0
  for (const b of [...runs.map(onPage), art]) {
    const a = b.w * b.h
    mx += a * (b.x + b.w / 2)
    my += a * (b.y + b.h / 2)
    mass += a
  }
  const balance = mass ? Math.hypot(mx / mass - width / 2, my / mass - height / 2) / Math.hypot(width / 2, height / 2) : 0
  const titleSizes = runs.filter((r) => r.role === 'title').map(sizeOf)
  const step = Math.round(0.02 * Math.min(width, height))
  const edges = new Set(runs.map((r) => Math.round(r.x / step))).size
  // Gaps between runs stacked one over the other (sharing some width).
  let onLadder = 0
  let gaps = 0
  for (const a of plan.runs)
    for (const b of plan.runs) {
      if (a === b || b.y < a.y + a.h - 0.5) continue
      const share = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
      if (share <= 0) continue
      const between = plan.runs.some((c) => c !== a && c !== b && c.y >= a.y + a.h - 0.5 && c.y + c.h <= b.y + 0.5 && Math.min(c.x + c.w, a.x + a.w) - Math.max(c.x, a.x) > 0)
      if (between) continue
      const gap = b.y - (a.y + a.h)
      if (gap > 6 * step) continue
      gaps += 1
      const units = gap / step
      if (Math.abs(units - Math.round(units)) <= 0.25) onLadder += 1
    }
  // Word cuts: where the title was cut between runs.
  const titleRuns = plan.runs.filter((r) => r.role === 'title' && r.kind !== 'rule')
  let cuts = 0
  let wordCuts = 0
  if (titleRuns.length > 1) {
    const whole = text.title.trim()
    let at = 0
    for (const run of titleRuns.slice(0, -1)) {
      const piece = runText(run)
      const found = whole.indexOf(piece, at)
      if (found < 0) continue
      const end = found + piece.length
      at = end
      const index = [...whole.slice(0, end)].length
      cuts += 1
      const chars = [...whole]
      if (chars[index] === ' ' || chars[index - 1] === ' ' || breakStrength(whole, index) >= 1) wordCuts += 1
    }
  }
  return {
    ali,
    uti: free ? used / free : 0,
    balance,
    white: 1 - either / typeCover.grid.length,
    scale: titleSizes.length ? Math.max(...titleSizes) / body : 0,
    edges,
    ladder: gaps ? onLadder / gaps : 1,
    wordcut: cuts ? wordCuts / cuts : 1,
    art: (art.w * art.h) / (width * height),
  }
}

// ---------------------------------------------------------------------------------------------------
// Level 1: plans

const displayFrom = 2.4 * 0.015 * 1600
const faces = layoutFaces('hei', displayFrom)
const measure = faceMeasure('hei', displayFrom)
if (!faces || !measure) throw new Error('layout faces did not load')
const kit = new TextKit(faces)
const BODY = 24
const MARGIN = 96
const ratios = Object.keys(RATIO_SIZES) as RatioId[]
const planScores = new Map<string, Scores[]>()
const planTimes: number[] = []
let plans = 0

const mirrorBox = (b: Box, width: number): Box => ({ ...b, x: width - b.x - b.w })

const eligible = new Map<string, { asked: number; passed: number }>()
for (const sample of CORPUS) {
  for (const ratio of ratios) {
    const size = RATIO_SIZES[ratio]
    for (const [si, asked] of POSTER_STRUCTURES.entries()) {
      const input = { ...size, margin: MARGIN, body: BODY, text: sample, kit, measure }
      const where = `${asked} ${ratio} ${sample.id}`
      let chosen: ReturnType<typeof choosePoster>
      let mirrored: ReturnType<typeof choosePoster>
      try {
        const started = performance.now()
        chosen = choosePoster(si, input)
        planTimes.push(performance.now() - started)
        mirrored = choosePoster(si + POSTER_STRUCTURES.length, input)
      } catch (error) {
        hard('H0 plans without error', where, false, error instanceof Error ? error.message : String(error))
        continue
      }
      hard('H0 plans without error', where, true)
      plans += 2
      const { plan, structure } = chosen
      const { width, height } = size
      const runs = textRuns(plan)
      const all = [...plan.runs, { ...plan.art.box, role: 'art' }]
      // H1 numbers are finite.
      hard('H1 finite geometry', where, all.every((b) => [b.x, b.y, b.w, b.h].every(Number.isFinite) && b.w >= 0 && b.h >= 0))
      // H11 glyph coverage: supported scripts draw every character; the rest are reported (layoutMissingGlyphs).
      const missing = posterMissing(kit, plan)
      if (sample.script === 'supported') hard('H11 every glyph drawn', where, !missing.length, missing.join(''))
      else {
        hard('H11 missing glyphs are reported', where, missing.length > 0)
        continue
      }
      if (sample.script === 'supported') {
        const e = eligible.get(asked) ?? { asked: 0, passed: 0 }
        e.asked += 1
        if (!posterIssues(posterPlan(asked, input), input, asked).length) e.passed += 1
        eligible.set(asked, e)
      }
      // H2 on the page (Val).
      const off = plan.runs.filter((r) => (r.x < -1 || r.y < -1 || r.x + r.w > width + 1 || r.y + r.h > height + 1))
      hard('H2 type on the page', where, !off.length, off.map((r) => r.role).join(', '))
      // H3 inside the safe area: a third of the margin from the trim (marginalia may use the margin).
      const safe = MARGIN / 3
      const out = plan.runs.filter((r) => r.role !== 'rule' && (r.x < safe - 1 || r.y < safe - 1 || r.x + r.w > width - safe + 1 || r.y + r.h > height - safe + 1))
      hard('H3 type inside the safe area', where, !out.length, out.map((r) => `${structure} ${r.role} ${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.w)}×${Math.round(r.h)}`).join('; '))
      // H4 no two runs of type overlap (Ove).
      const hits: string[] = []
      for (let i = 0; i < runs.length; i += 1)
        for (let j = i + 1; j < runs.length; j += 1) if (runs[i].w > 0 && runs[j].w > 0 && overlaps(runs[i], runs[j], -1)) hits.push(`${runs[i].role}×${runs[j].role}`)
      hard('H4 no overlapping type', where, !hits.length, `${structure} ${hits.join(', ')}`)
      // H5 small type stays clear of the art box (Occ for small text).
      const under = runs.filter((r) => r.role !== 'title' && overlaps(r, plan.art.box, -1))
      hard('H5 small type clear of the art', where, !under.length, `${structure} ${under.map((r) => r.role).join(', ')}`)
      // H6 hierarchy: the title is the largest type and at least 3 body sizes.
      const titles = runs.filter((r) => r.role === 'title').map(sizeOf)
      if (titles.length) {
        const top = Math.max(...titles)
        const rest = runs.filter((r) => r.role !== 'title').map(sizeOf)
        hard('H6 title leads', where, top >= 3 * BODY && rest.every((x) => x < top), `${structure} title ${top.toFixed(0)}, others ${[...new Set(rest.map((x) => x.toFixed(0)))].join('/')}`)
      }
      // H7 legibility: no type below 0.75 body size.
      const tiny = runs.filter((r) => sizeOf(r) > 0 && sizeOf(r) < 0.75 * BODY - 0.01)
      hard('H7 no type below 0.75 body', where, !tiny.length, tiny.map((r) => `${r.role} ${sizeOf(r).toFixed(1)}`).join(', '))
      // H8 nothing lost: every field's characters appear, in order (marks the structures add are ignored).
      const shown = bareText(plan.runs.map(runText).join(''))
      const lost = (['title', 'subtitle', 'body', 'meta'] as const).filter((field) => bareText(sample[field]) && !shown.includes(bareText(sample[field])))
      hard('H8 no text lost', where, !lost.length, `${structure} ${lost.join(', ')}`)
      // H9 line breaking (clreq 禁则): no line or column starts with closing punctuation or ends with an opening bracket.
      const bad: string[] = []
      for (const run of plan.runs) {
        const lines = run.kind === 'body' ? run.lines : run.kind === 'stack' && run.role === 'body' ? [run.chars.join('')] : []
        for (const line of lines) {
          const chars = [...line.trim()]
          if (!chars.length) continue
          if (NO_LINE_START.has(chars[0])) bad.push(`starts「${chars[0]}」`)
          if (NO_LINE_END.has(chars[chars.length - 1])) bad.push(`ends「${chars[chars.length - 1]}」`)
        }
      }
      // Title pieces too: a piece never ends on an opening bracket or starts with closing punctuation.
      for (const run of plan.runs.filter((r) => r.role === 'title' && r.kind !== 'rule')) {
        const chars = [...runText(run).trim()]
        if (chars.length > 1 && NO_LINE_START.has(chars[0]) && run !== plan.runs.find((r) => r.role === 'title')) bad.push(`title piece starts「${chars[0]}」`)
        if (NO_LINE_END.has(chars[chars.length - 1])) bad.push(`title piece ends「${chars[chars.length - 1]}」`)
      }
      hard('H9 clreq line-break rules', where, !bad.length, `${structure} ${bad.join(', ')}`)
      // H15 a title is cut between words: never inside a Latin word or a number.
      const titleRuns = plan.runs.filter((r) => r.role === 'title' && r.kind === 'line')
      const inside: string[] = []
      for (let i = 0; i + 1 < titleRuns.length; i += 1) {
        const a = runText(titleRuns[i])
        const b = runText(titleRuns[i + 1])
        const joined = `${a}${b}`
        if (/[A-Za-z0-9]$/.test(a) && /^[A-Za-z0-9]/.test(b) && strip(sample.title).includes(strip(joined)) && !sample.title.includes(`${a} ${b}`)) inside.push(`${a}|${b}`)
      }
      hard('H15 no cut inside a Latin word or number', where, !inside.length, `${structure} ${inside.join(', ')}`)
      // H10 no orphan: a body of several lines does not end on one lone character (孤字), punctuation aside.
      const widows: string[] = []
      for (const run of plan.runs) {
        if (run.kind !== 'body' || run.lines.length < 2) continue
        const last = [...strip(run.lines[run.lines.length - 1])].filter((ch) => !NO_LINE_START.has(ch) && !NO_LINE_END.has(ch))
        if (last.length <= 1) widows.push(run.lines[run.lines.length - 1])
      }
      hard('H10 no lone last character', where, !widows.length, widows.join(' | '))
      // H12 determinism.
      hard('H12 deterministic', where, isDeepStrictEqual(plan, choosePoster(si, input).plan))
      // H13 mirror: the mirrored pick is this plan reflected.
      const reflected = plan.runs.map((r) => mirrorBox(r, width))
      const ok = mirrored.structure === structure && mirrored.plan.runs.length === plan.runs.length && mirrored.plan.runs.every((r, i) => Math.abs(r.x - reflected[i].x) < 0.5 && Math.abs(r.y - reflected[i].y) < 0.5)
      hard('H13 mirror is a reflection', where, ok)
      const list = planScores.get(asked) ?? []
      list.push(scorePlan(plan, sample, width, height, BODY))
      planScores.set(asked, list)
    }
  }
}
planTimes.sort((a, b) => a - b)
const planP95 = planTimes[Math.floor(planTimes.length * 0.95)]
hard('H14 plan time p95 ≤ 20 ms', 'all plans', planP95 <= 20, `${planP95.toFixed(1)} ms`)

// ---------------------------------------------------------------------------------------------------
// Level 2: real renders through the layer

interface RenderRow {
  tool: string
  structure: string
  ratio: RatioId
  ms: number
  occ: number
  titleOverArt: number
  artOnPage: number
  artShare: number
  block: boolean
  front: boolean
  halo: boolean
}
const rows: RenderRow[] = []
const renderRatios: RatioId[] = QUICK ? ['4:5'] : ['4:5', '1:1', '16:9']

const contrast = contrastRatio

for (const tool of tools) {
  await tool.prepare?.(readToolAsset)
  const preset = tool.presets.find((p) => p.id.startsWith('layout-'))
  const parameters = { ...(preset?.parameters ?? {}), 'layout.mode': preset?.parameters?.['layout.mode'] ?? 'avoid', 'layout.solver': 'poster' }
  const inputs: ToolInputValues = {
    'layout.title': '城市更新计划',
    'layout.subtitle': 'Light & Matter',
    'layout.body': DEFAULT_BODY,
    'layout.meta': 'ATOM63 · 2026',
    ...(preset?.inputs ?? {}),
  }
  await tool.prepareFor?.(parameters, readToolAsset)
  // R1 contrast (WCAG 2.2): the ink on the ground ≥ 3:1 (large type), small type in readableInk() ≥ 4.5:1, an accent title ≥ 3:1, in every palette.
  for (const palette of tool.palettes) {
    const { background, ink, accent } = palette.roles as { background: string; ink: string; accent?: string }
    const body = contrast(ink, background)
    if (body !== undefined) hard('R1 contrast: ink ≥ 3:1 (large type)', `${tool.id} ${palette.id}`, body >= 3, body.toFixed(2))
    const small = contrast(readableInk(ink, background), background)
    if (small !== undefined) hard('R1 contrast: small type ≥ 4.5:1', `${tool.id} ${palette.id}`, small >= 4.5, small.toFixed(2))
    // The layer draws accent type in readableAccent(): the palette's accent, or a mix toward the ink that reaches 3:1.
    const used = accent ? readableAccent(accent, ink, background) : undefined
    const acc = used ? contrastRatio(used, background) : undefined
    if (acc !== undefined) hard('R1 contrast: accent type ≥ 3:1', `${tool.id} ${palette.id}`, acc >= 3, `${used} ${acc.toFixed(2)}`)
  }
  for (const ratio of renderRatios) {
    for (let pick = 1; pick <= (QUICK ? 10 : 20); pick += 1) {
      if (ratio !== '4:5' && pick > 10) continue
      let qa: PosterQa | undefined
      layoutQa.poster = (value) => {
        qa = value
      }
      const where = `${tool.id} ${ratio} pick ${pick}`
      let svg: string
      let ms: number
      try {
        const started = performance.now()
        const out = tool.run(buildToolRequest(tool, { seed: 1, inputs, parameters: { ...parameters, 'layout.pick': pick }, ratio }))
        ms = performance.now() - started
        svg = out.svg
        hard('R0 renders', where, Boolean(qa) && !/NaN|undefined/.test(svg.replace(/data:[^"')]*/g, '')), qa ? 'NaN in svg' : 'not a poster render')
      } catch (error) {
        hard('R0 renders', where, false, error instanceof Error ? error.message : String(error))
        continue
      } finally {
        layoutQa.poster = undefined
      }
      if (!qa) continue
      const { k, plan, ink, placed, scale, occupancy, block, front, halo } = qa
      const canvas = RATIO_SIZES[ratio]
      // The art's inked cells, where they were placed (canvas px).
      const cells: Box[] = []
      if (occupancy) {
        const { cols, rows: rr, cell, data } = occupancy
        for (let r = 0; r < rr; r += 1)
          for (let c = 0; c < cols; c += 1)
            if (data[r * cols + c] > 0) cells.push({ x: placed.x + (c * cell - ink.x) * scale, y: placed.y + (r * cell - ink.y) * scale, w: cell * scale, h: cell * scale })
      } else cells.push(placed)
      const toCanvas = (b: Box): Box => ({ x: b.x / k, y: b.y / k, w: b.w / k, h: b.h / k })
      const area = (b: Box) => b.w * b.h
      const inter = (a: Box, b: Box) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
      const covered = (box: Box) => cells.reduce((sum, c) => sum + inter(box, c), 0) / Math.max(1, area(box))
      // R2 small type never on the art's ink (Occ at ink level).
      const small = textRuns(plan).filter((r) => r.role !== 'title').map((r) => ({ role: r.role, share: covered(toCanvas(r)) }))
      const onInk = small.filter((s) => s.share > 0.001)
      hard('R2 small type off the ink', where, !onInk.length, onInk.map((s) => `${s.role} ${(100 * s.share).toFixed(1)}%`).join(', '))
      // R3 a title over the art is either behind it (front) or haloed; never bare over a sparse picture.
      const titleShare = Math.max(0, ...textRuns(plan).filter((r) => r.role === 'title').map((r) => covered(toCanvas(r))))
      hard('R3 title over art is behind it or haloed', where, titleShare <= 0.02 || front || halo, `${(100 * titleShare).toFixed(1)}% of the title on the ink`)
      // R4 the art stays visible: most of its ink on the page, and a real share of the page.
      const inkArea = cells.reduce((s, c) => s + area(c), 0)
      const pageBox = { x: 0, y: 0, w: canvas.width, h: canvas.height }
      const onPage = cells.reduce((s, c) => s + inter(c, pageBox), 0) / Math.max(1, inkArea)
      const share = area({ x: 0, y: 0, w: Math.min(canvas.width, placed.x + placed.w) - Math.max(0, placed.x), h: Math.min(canvas.height, placed.y + placed.h) - Math.max(0, placed.y) }) / area(pageBox)
      hard('R4 art ink ≥ 60% on the page', where, onPage >= 0.6, `${(100 * onPage).toFixed(0)}%`)
      hard('R4 art box ≥ 6% of the page', where, share >= 0.06, `${(100 * share).toFixed(1)}%`)
      // R5 deterministic output.
      const again = tool.run(buildToolRequest(tool, { seed: 1, inputs, parameters: { ...parameters, 'layout.pick': pick }, ratio })).svg
      hard('R5 deterministic svg', where, again === svg)
      // R6 a 480-px thumbnail has the same composition (same plan, relative boxes within 1%).
      if (ratio === '4:5' && pick <= 10) {
        let small480: PosterQa | undefined
        layoutQa.poster = (value) => {
          small480 = value
        }
        // The same page made smaller: its margins shrink with it.
        const { width, content } = buildToolRequest(tool, { seed: 1, ratio }).canvas
        const small = 480 / width
        try {
          tool.run(buildToolRequest(tool, { seed: 1, inputs, parameters: { ...parameters, 'layout.pick': pick }, canvas: { width: 480, height: 600, content: { x: content.x * small, y: content.y * small, w: content.w * small, h: content.h * small } } }))
        } finally {
          layoutQa.poster = undefined
        }
        const sameStructure = small480?.structure === qa.structure && small480.plan.runs.length === plan.runs.length
        const sameArt = small480 ? Math.abs(small480.placed.x / 480 - placed.x / canvas.width) < 0.03 && Math.abs(small480.placed.w / 480 - placed.w / canvas.width) < 0.03 : false
        hard('R6 thumbnail keeps the composition', where, sameStructure && sameArt, small480 ? `${small480.structure}/${small480.plan.runs.length} vs ${qa.structure}/${plan.runs.length}; art x ${(small480.placed.x / 480).toFixed(3)} vs ${(placed.x / canvas.width).toFixed(3)}, w ${(small480.placed.w / 480).toFixed(3)} vs ${(placed.w / canvas.width).toFixed(3)}` : 'no render')
      }
      const occ = textRuns(plan).length ? textRuns(plan).reduce((s, r) => s + covered(toCanvas(r)), 0) / textRuns(plan).length : 0
      rows.push({ tool: tool.id, structure: qa.structure + (qa.mirror ? '~' : ''), ratio, ms, occ, titleOverArt: titleShare, artOnPage: onPage, artShare: share, block, front, halo })
    }
  }
}
const renderTimes = rows.map((r) => r.ms).sort((a, b) => a - b)
const renderP95 = renderTimes[Math.floor(renderTimes.length * 0.95)] ?? 0

// ---------------------------------------------------------------------------------------------------
// Report

const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0)
const softByStructure: Record<string, Record<string, number>> = {}
for (const [structure, list] of planScores) {
  softByStructure[structure] = Object.fromEntries(SCORE_KEYS.map((key) => [key, Number(mean(list.map((s) => s[key])).toFixed(4))]))
}
const all = [...planScores.values()].flat()
softByStructure.all = Object.fromEntries(SCORE_KEYS.map((key) => [key, Number(mean(all.map((s) => s[key])).toFixed(4))]))
softByStructure.render = {
  occ: Number(mean(rows.map((r) => r.occ)).toFixed(4)),
  artShare: Number(mean(rows.map((r) => r.artShare)).toFixed(4)),
  artOnPage: Number(mean(rows.map((r) => r.artOnPage)).toFixed(4)),
}

let baseline: Record<string, Record<string, number>> | undefined
try {
  baseline = JSON.parse(readFileSync(BASELINE, 'utf8'))
} catch {
  baseline = undefined
}

const lines: string[] = []
const hardFailed = [...counts.values()].reduce((s, c) => s + c.failed, 0)
const hardRun = [...counts.values()].reduce((s, c) => s + c.run, 0)
lines.push(`# Layout benchmark`, '')
lines.push(`Plans: ${plans} (${CORPUS.length} texts × ${POSTER_STRUCTURES.length} structures × 2 mirror × ${ratios.length} ratios). Renders: ${rows.length} (${tools.length} tools × picks × ${renderRatios.join(', ')}).`)
lines.push(`Plan time p95 ${planP95.toFixed(1)} ms; render time p95 ${renderP95.toFixed(0)} ms (tool + layout).`, '')
lines.push(`## Hard checks: ${hardRun - hardFailed} of ${hardRun} pass`, '')
lines.push('| Check | Run | Failed |', '| --- | ---: | ---: |')
for (const [check, c] of [...counts.entries()].sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))) lines.push(`| ${check} | ${c.run} | ${c.failed} |`)
lines.push('')
if (findings.length) {
  lines.push('### Failures (first 5 per check)', '')
  const shown = new Map<string, number>()
  for (const f of findings) {
    const n = shown.get(f.check) ?? 0
    if (n < (process.env.ALL ? 999 : 5)) lines.push(`- **${f.check}**: ${f.where}`)
    shown.set(f.check, n + 1)
  }
  lines.push('')
}
lines.push('## Soft scores (supported-script plans, mean per structure)', '')
lines.push(`| Structure | ${SCORE_KEYS.join(' | ')} |`, `| --- | ${SCORE_KEYS.map(() => '---:').join(' | ')} |`)
for (const structure of [...POSTER_STRUCTURES, 'all']) {
  const s = softByStructure[structure]
  if (!s) continue
  const b = baseline?.[structure]
  const cell = (key: keyof Scores) => {
    const value = s[key]
    if (!b || b[key] === undefined) return value.toFixed(3)
    const delta = value - b[key]
    if (Math.abs(delta) < 0.0005) return value.toFixed(3)
    const better = LOWER_BETTER.has(key) ? delta < 0 : delta > 0
    return `${value.toFixed(3)} (${delta > 0 ? '+' : ''}${delta.toFixed(3)} ${better ? '▲' : '▼'})`
  }
  lines.push(`| ${structure} | ${SCORE_KEYS.map(cell).join(' | ')} |`)
}
lines.push('')
lines.push('## Structure fit (share of supported-script plans the asked structure passes by itself; the rest fall to the next structure)', '')
lines.push('| Structure | Fits |', '| --- | ---: |')
for (const structure of POSTER_STRUCTURES) {
  const e = eligible.get(structure)
  if (e) lines.push(`| ${structure} | ${((100 * e.passed) / e.asked).toFixed(0)}% |`)
}
lines.push('')
lines.push('## Renders (mean per tool)', '')
lines.push('| Tool | Renders | ms p50 | Occ (type on ink) | Art share | Art ink on page | Block art | Haloed |', '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |')
for (const tool of tools) {
  const list = rows.filter((r) => r.tool === tool.id)
  if (!list.length) continue
  const times = list.map((r) => r.ms).sort((a, b) => a - b)
  lines.push(`| ${tool.id} | ${list.length} | ${times[Math.floor(times.length / 2)].toFixed(0)} | ${mean(list.map((r) => r.occ)).toFixed(3)} | ${mean(list.map((r) => r.artShare)).toFixed(3)} | ${mean(list.map((r) => r.artOnPage)).toFixed(3)} | ${list.filter((r) => r.block).length} | ${list.filter((r) => r.halo).length} |`)
}
lines.push('')
const unsupported = CORPUS.filter((s) => s.script === 'unsupported')
lines.push('## Scripts the faces do not cover', '')
for (const sample of unsupported) {
  const plan = posterPlan('stack', { ...RATIO_SIZES['4:5'], margin: MARGIN, body: BODY, text: sample, kit, measure })
  const missing = posterMissing(kit, plan)
  lines.push(`- ${sample.id}: ${missing.length} characters missing (${missing.slice(0, 12).join('')}${missing.length > 12 ? '…' : ''}); the layer reports them as \`layoutMissingGlyphs\`.`)
}
const report = lines.join('\n')
console.log(report)
if (reportAt) writeFileSync(reportAt, report + '\n')
if (WRITE) {
  writeFileSync(BASELINE, JSON.stringify(softByStructure, null, 2) + '\n')
  console.log(`\nwrote ${BASELINE}`)
}
if (hardFailed) {
  console.error(`\nlayout bench: ${hardFailed} of ${hardRun} hard checks failed`)
  process.exit(1)
}
console.log(`\nlayout bench: all ${hardRun} hard checks pass`)
