import type { FaceName } from '../face'
import { titlePieces } from '../poster'
import type { InterlockFaces } from './interlock'
import { abs, rank, STEP, TOL, union, type Box, type TypeLayout } from './common'
import { baselineInk, charInk, inkOf, type TypeRun } from './setter'
import type { TypeText } from './text'

/*
 * Type over type 字压字 (docs/LAYOUT_OPTICAL.md, "Type over type"): two texts share a place on the page and keep
 * apart by colour. The one behind is drawn in the back colour (`TypeRun.back`), the one in front in the ink. Runs
 * are listed back to front.
 */
export const LAYERED = ['cross', 'cover', 'ground', 'press'] as const
export type LayeredKind = (typeof LAYERED)[number]
export const LAYERED_FACES: InterlockFaces = { titles: ['hanSans'], latin: 'hostBold', caps: false, info: 'grotesk', date: 'grotesk' }

type Page = { width: number; height: number }
interface Area { L: number; R: number; T: number; B: number; W: number; H: number }
const areaOf = (page: Page, m: number): Area => ({ L: m, R: page.width - m, T: m, B: page.height - m, W: page.width - 2 * m, H: page.height - 2 * m })
const SMALL = 16

const run = (role: TypeRun['role'], text: string, face: FaceName, size: number, more: Partial<TypeRun> = {}): TypeRun => ({ role, text, face, size, x: 0, y: 0, ...more })
const hang = (r: TypeRun, at: { l?: number; r?: number; t?: number; b?: number }) => {
  const k = inkOf(r)
  if (at.l !== undefined) r.x = Math.round(at.l - k.l)
  if (at.r !== undefined) r.x = Math.round(at.r - k.r)
  if (at.t !== undefined) r.y = Math.round(at.t - k.t)
  if (at.b !== undefined) r.y = Math.round(at.b - k.b)
  return r
}
const wide = (r: TypeRun) => { const k = inkOf(r); return k.r - k.l }
const tall = (r: TypeRun) => { const k = inkOf(r); return k.b - k.t }
/** The size at which the widest of these texts is `width` wide in ink. */
const sizeFor = (texts: string[], face: FaceName, width: number, more: Partial<TypeRun> = {}) => Math.floor((100 * width) / Math.max(...texts.map((text) => wide(run('latin', text, face, 100, more)))) * 10) / 10

/** Words in `n` lines, the widest as narrow as it can be. */
function broken(words: string[], n: number, face: FaceName): string[] {
  const w = (from: number, to: number) => wide(run('latin', words.slice(from, to).join(' '), face, 100))
  let best: { cuts: number[]; worst: number } | undefined
  const go = (from: number, cuts: number[], worst: number) => {
    if (best && worst >= best.worst) return
    if (cuts.length === n - 1) {
      const last = Math.max(worst, w(from, words.length))
      if (!best || last < best.worst) best = { cuts, worst: last }
      return
    }
    for (let to = from + 1; to <= words.length - (n - 1 - cuts.length); to += 1) go(to, [...cuts, to], Math.max(worst, w(from, to)))
  }
  go(0, [], 0)
  const at = [0, ...(best?.cuts ?? []), words.length]
  return at.slice(1).map((end, i) => words.slice(at[i], end).join(' '))
}

/** Lines of one size on one step: a tight step from a baseline to the next capitals, more where a descender would touch them. */
function stackLatin(lines: string[], face: FaceName, size: number, more: Partial<TypeRun>, step?: number): { runs: TypeRun[]; step: number; cap: number } {
  const cap = -inkOf(run('latin', 'H', face, size)).t
  const runs = lines.map((line) => run('latin', line, face, size, more))
  const need = Math.max(0, ...runs.slice(0, -1).map((r) => inkOf(r).b + 4))
  const by = step ?? Math.round(cap + Math.max(STEP.tight, need))
  runs.forEach((r, i) => { r.y = i * by })
  return { runs, step: by, cap }
}

const overlapX = (a: Box, b: Box) => Math.min(a.r, b.r) - Math.max(a.l, b.l)
const parts = (text: TypeText) => text.info.split('\u3000').filter(Boolean)
const made = (runs: TypeRun[], page: Page, sig: string, score: number): TypeLayout => ({ runs, relations: [], width: page.width, height: page.height, sig, score })

/**
 * Cross 相交: the Han title in columns from the top right corner, the Latin title in rows from the bottom left one,
 * both in the ink. They meet once: the last character of the longest column stands on one row, on its baseline,
 * and what the two share is drawn in the second colour.
 */
function cross(text: TypeText, page: Page, a: Area, f: InterlockFaces): TypeLayout[] {
  const words = text.subtitle.split(/\s+/).filter(Boolean)
  const title = text.title.replace(/\s/g, '')
  const out: TypeLayout[] = []
  if (!words.length || [...title].length < 2) return out
  const info = parts(text)
  const foot = text.date ? hang(run('date', text.date, f.date, SMALL, { group: 'foot' }), { r: a.R, b: a.B }) : undefined
  const notes = info.map((part) => run('info', part, f.info, SMALL, { group: 'notes' }))
  let y = a.T
  for (const n of notes) { hang(n, { l: a.L, t: y }); y = abs(n).b + STEP.tight }
  for (let n = 1; n <= Math.min(5, words.length); n += 1) {
    const lines = broken(words, n, f.latin)
    for (const share of [1, 0.9, 0.8, 0.7]) {
      const size = sizeFor(lines, f.latin, a.W * share)
      if (size > page.width / 3) continue
      const { runs: rows, step, cap } = stackLatin(lines, f.latin, size, { group: 'latin', crossed: true })
      const base = (foot ? abs(foot).t - STEP.section : a.B - Math.max(0, inkOf(rows[n - 1]).b)) - (n - 1) * step
      rows.forEach((r, i) => { hang(r, { l: a.L }); r.y = Math.round(base + i * step) })
      if (rows[0].y - cap < (notes.length ? abs(notes[notes.length - 1]).b + STEP.section : a.T)) continue
      for (const count of [1, 2]) {
        const cols = count === 1 ? [title] : titlePieces(title, 2)
        if (cols.length !== count || (count === 1 && [...title].length > 5) || cols.some((c) => [...c].length < 2 && [...title].length > 2)) continue
        const long = cols.reduce((x, c, i) => ([...c].length > [...cols[x]].length ? i : x), 0)
        for (let k = 0; k < rows.length; k += 1) {
          let s = 100
          for (let i = 0; i < 3; i += 1) s = (s * (rows[k].y - a.T)) / tall(run('title', cols[long], f.titles[0], s, { vertical: true }))
          s = Math.min(Math.floor(s * 10) / 10, text.most?.title ?? Infinity)
          if (s < cap * 1.05 || s > page.width * ([...title].length === 2 ? 0.56 : 0.4)) continue
          const han = cols.map((c) => run('title', c, f.titles[0], s, { vertical: true, group: 'title' }))
          let right = a.R
          for (const h of han) { hang(h, { r: right, t: a.T }); right = abs(h).l - STEP.item }
          const boxes = han.map(abs)
          const rowBox = rows.map(abs)
          const last = { ...boxes[long], t: boxes[long].b - s }
          const met = overlapX(rowBox[k], last)
          if (met < 0.3 * s) continue
          // Only the last character of the longest column touches the Latin.
          const touch = boxes.some((box, i) => rowBox.some((row, j) => overlapX(row, box) > -STEP.item && row.t < (i === long ? last.t : box.b) + STEP.tight && !(i === long && j === k && rows[k].y - cap >= last.t - 2) && j <= k && (i !== long || row.t < last.t - TOL || j !== k)))
          if (touch) continue
          // A second row on that character crosses it as plainly, or keeps off it.
          if (rowBox.some((row, j) => j < k && row.b > last.t && overlapX(row, last) > -STEP.item && overlapX(row, last) < 0.3 * s)) continue
          if (notes.some((note) => abs(note).r > Math.min(...boxes.map((b) => b.l)) - STEP.section)) continue
          out.push(made([...rows, ...han, ...notes, ...(foot ? [foot] : [])], page, `cross-${n}-${count}-${k}`, cap / page.width * 4 + 0.5 * (s / page.width) + Math.min(met / s, 0.8) * 0.3))
        }
      }
    }
  }
  return out
}

/** The title in rows of one size that fill the width, no character cut from its word. */
function titleRows({ title, most: shared }: TypeText, face: FaceName, width: number, most: number, more: Partial<TypeRun>): TypeRun[] {
  const chars = [...title.replace(/\s/g, '')].length
  let best: TypeRun[] = []
  for (let n = 1; n <= Math.min(3, Math.max(1, Math.floor(chars / 2))); n += 1) {
    const rows = titlePieces(title, n)
    if (rows.length !== n || (n > 1 && rows.some((r) => [...r].length < 2))) continue
    let size = sizeFor(rows, face, width)
    size = Math.min(size, shared?.title ?? Infinity, (most - (n - 1) * STEP.item) / n / (tall(run('title', rows[0], face, 100)) / 100))
    if (best.length && size <= best[0].size * 1.05) continue
    best = rows.map((r) => run('title', r, face, Math.floor(size * 10) / 10, more))
  }
  return best
}
function stackRows(rows: TypeRun[], l: number, t: number, gap: number) {
  let y = t
  for (const r of rows) { hang(r, { l, t: y }); y = abs(r).b + gap }
}

/** Cover 盖住: the Latin title in a column of words behind, from the foot up; the Han title as wide as the type area over its head. */
function cover(text: TypeText, page: Page, a: Area, f: InterlockFaces): TypeLayout[] {
  const words = text.subtitle.split(/\s+/).filter(Boolean)
  if (words.length < 2) return []
  const out: TypeLayout[] = []
  const rows = titleRows(text, f.titles[0], a.W, 0.56 * a.H, { group: 'title' })
  if (!rows.length) return out
  stackRows(rows, a.L, a.T, STEP.item)
  const first = [...rows[0].text]
  const notes = [...parts(text), text.date].filter(Boolean).map((part) => run('info', part, f.info, SMALL, { group: 'notes' }))
  let y = a.B
  for (const n of [...notes].reverse()) { hang(n, { l: a.L, b: y }); y = abs(n).t - STEP.tight }
  const noteR = Math.max(a.L, ...notes.map((n) => abs(n).r))
  for (let c = 1; c < first.length; c += 1) {
    const x = rows[0].x + charInk(rows[0], c).l
    if (x < noteR + STEP.group) continue
    for (let n = Math.min(words.length, 7); n >= Math.min(2, words.length); n -= 1) {
      const lines = broken(words, n, f.latin)
      const size = Math.min(sizeFor(lines, f.latin, a.R - x), a.H / n / 0.8)
      const { runs: col, step, cap } = stackLatin(lines, f.latin, size, { group: 'latin', back: true })
      const under = union(rows.map(abs)).b
      // From the foot up; a column too short for that starts half a capital into the title's foot.
      const foot = a.B - Math.max(0, inkOf(col[n - 1]).b - baselineInk(col[n - 1]))
      const last = Math.min(foot, under - cap / 2 + cap + (n - 1) * step)
      col.forEach((r, i) => { hang(r, { l: x }); r.y = Math.round(last - (n - 1 - i) * step) })
      const top = col[0].y - cap
      if (top < a.T - TOL || col[n - 1].y - cap < under) continue
      // No line is lost under the title.
      const lost = (r: TypeRun) => rows.map(abs).reduce((sum, t) => sum + (Math.max(0, overlapX(abs(r), t)) * Math.max(0, Math.min(r.y, t.b) - Math.max(r.y - cap, t.t))) / (wide(r) * cap), 0)
      if (col.some((r) => lost(r) > 0.8)) continue
      // How much of the column shows under the title.
      const shows = (a.B - under) / (a.B - top)
      out.push(made([...col, ...rows, ...notes], page, `cover-${c}-${n}`, (a.B - top) / a.H + 0.4 * shows + size / page.width))
    }
  }
  return out
}

/**
 * Ground 垫底: the Latin title in capitals behind, three rows or more of one size spread from the top margin to the bottom one; the
 * Han title as wide as the type area over the lower half of a middle row; the small text in the gaps between rows.
 */
function ground(text: TypeText, page: Page, a: Area, f: InterlockFaces): TypeLayout[] {
  const caps = text.subtitle.toUpperCase().split(/\s+/).filter(Boolean)
  const out: TypeLayout[] = []
  for (let n = Math.min(caps.length, 5); n >= 3; n -= 1) {
    const lines = broken(caps, n, f.latin)
    const size = Math.min(sizeFor(lines, f.latin, a.W), page.width * 0.42)
    const cap = -inkOf(run('latin', 'H', f.latin, size)).t
    const pitch = (a.H - cap) / (n - 1)
    if (pitch < cap + STEP.group + SMALL) continue
    const back = lines.map((line, i) => { const r = hang(run('latin', line, f.latin, size, { group: `ground${i}`, back: true }), { l: a.L }); r.y = Math.round(a.T + cap + i * pitch); return r })
    // A round capital stands a little over its line: its ink keeps the margin.
    hang(back[0], { t: Math.max(a.T, abs(back[0]).t) })
    for (let k = 1; k < n - 1; k += 1) {
      for (const share of [1, 0.84]) {
        const rows = titleRows(text, f.titles[0], a.W * share, 0.5 * a.H, { group: 'title' })
        if (!rows.length) continue
        stackRows(rows, a.L, 0, STEP.item)
        const u = union(rows.map(abs))
        const top = Math.round(back[k].y - cap / 2)
        for (const r of rows) r.y += top - u.t
        // The last row stays whole under the title.
        const under = top + (u.b - u.t)
        if (under > back[n - 1].y - cap - STEP.item) continue
        const gap = (i: number) => (back[i].y + back[i + 1].y - cap) / 2
        const small = (t: string, y: number, side: 'l' | 'r') => { const r = run('info', t, f.info, SMALL, { group: 'notes' }); hang(r, side === 'l' ? { l: a.L } : { r: a.R }); const b = inkOf(r); r.y = Math.round(y - (b.t + b.b) / 2); return r }
        const info = parts(text)
        const notes = [...(info[0] ? [small(info[0], gap(0), 'l')] : []), ...(info.length > 1 ? [small(info.slice(1).join('\u3000'), gap(0), 'r')] : [])]
        const low = (Math.max(under, back[n - 2].y) + back[n - 1].y - cap) / 2
        if (text.date && back[n - 1].y - cap - Math.max(under, back[n - 2].y) >= SMALL + STEP.group) notes.push(small(text.date, low, 'r'))
        else if (text.date) notes.push(hang(small(text.date, 0, 'r'), { b: a.B }))
        const boxes = [...back.map(abs), ...rows.map(abs)]
        if (notes.some((note) => { const b = abs(note); return boxes.some((o) => overlapX(b, o) > -STEP.item && b.t < o.b + STEP.tight && o.t < b.b + STEP.tight) })) continue
        out.push(made([...back, ...rows, ...notes], page, `ground-${n}-${k}-${share}`, share + (n * cap) / a.H))
      }
    }
  }
  return out
}

/** Press 压印: each row of the title in the second colour, and a smaller line in the ink pressed into its foot from one of its characters on. */
function press(text: TypeText, page: Page, a: Area, f: InterlockFaces): TypeLayout[] {
  const out: TypeLayout[] = []
  const info = [...parts(text), text.date].filter(Boolean)
  const notes = [text.subtitle, info.join('\u3000')].filter(Boolean)
  if (!notes.length) return out
  for (const share of [1, 0.86]) {
    const rows = titleRows(text, f.titles[0], a.W * share, 0.62 * a.H, { group: 'title', back: true })
    if (!rows.length) continue
    const sets = rows.length > 1 ? [[notes[0]], notes[1] ? info : []] : [[...(text.subtitle ? [text.subtitle] : []), ...info]]
    const A = tall(rows[0])
    const size = Math.round(Math.min(A / 3.6, 64))
    const chars = [...rows[0].text].length
    for (let c = Math.max(1, Math.floor(chars / 3)); c < chars; c += 1) {
      const runs: TypeRun[] = []
      const over: TypeRun[] = []
      let y = a.T
      let ok = true
      rows.forEach((r, i) => {
        hang(r, { l: a.L, t: y })
        runs.push({ ...r })
        const box = abs(r)
        const x = r.x + charInk(r, Math.min(c, [...r.text].length - 1)).l
        let top = box.b - 0.3 * A
        let end = box.b
        for (const line of sets[i] ?? []) {
          const latin = !/[\u2E80-\u9FFF]/u.test(line)
          const n = run(line === text.subtitle ? 'latin' : line === text.date ? 'date' : 'info', line, latin ? f.latin : f.info, size, { group: `press${i}` })
          hang(n, { l: x, t: top })
          if (abs(n).r > a.R + TOL) { n.size = Math.floor(n.size * (a.R - x) / wide(n)); hang(n, { l: x, t: top }); if (n.size < 22) ok = false }
          top = Math.max(n.y + size * 0.06, n.y + baselineInk(n)) + STEP.item
          end = Math.max(end, abs(n).b)
          over.push(n)
        }
        y = end + STEP.group
      })
      if (!ok) continue
      const all = [...runs, ...over]
      const u = union(all.map(abs))
      if (u.b > a.B) continue
      const dy = Math.round(Math.max(a.T, Math.min(a.B - (u.b - u.t), 0.45 * page.height - (u.b - u.t) / 2)) - u.t)
      for (const r of all) r.y += dy
      out.push(made(all, page, `press-${share}-${c}`, share - c * 0.02))
    }
  }
  return out
}

const KINDS = { cross, cover, ground, press }

/** Only a Han title over or under a Latin subtitle: the two scripts are what keeps them apart. */
export function layeredLayouts(kind: LayeredKind, text: TypeText, page: Page, margin: number, faces: InterlockFaces = LAYERED_FACES, keep = 4): TypeLayout[] {
  if (!/^[\u3400-\u9FFF\uF900-\uFAFF\s]+$/u.test(text.title) || /[\u2E80-\u9FFF]/u.test(text.subtitle)) return []
  return rank(KINDS[kind](text, page, areaOf(page, margin), faces), keep)
}
