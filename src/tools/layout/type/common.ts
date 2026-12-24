import { baselineInk, charInk, inkOf, type TypeRun } from './setter'

/**
 * The poster ladder: the design system's spacing ladder (tight 4, item 8, group 16, section 24) doubled on
 * a page whose short side is 800 px. Every gap in a type poster is one of these steps, measured ink to ink.
 */
export const STEP = { tight: 8, item: 16, group: 32, section: 48 } as const
/** How far a measured relation may miss, px at the 800 px short side. */
export const TOL = 2
/** Short side of the page the posters are planned on. */
export const PAGE = 800

/** `ob` is the optical bottom: a horizontal Latin run ends on its baseline (descenders hang), everything else on its ink. */
export type Edge = 'l' | 'r' | 't' | 'b' | 'cx' | 'base' | 'ob'
/** An ink line: the union of some runs' ink edges, the ink of one character of a run, or a fixed value. */
export type Ref = { runs: number[]; edge: Edge; k?: number } | { c: number }

/** A relation written down as the layout is made; the checks measure it again. */
export type Relation = { kind: 'align'; axis: 'x' | 'y'; a: Ref; b: Ref } | { kind: 'gap'; axis: 'x' | 'y'; a: Ref; b: Ref; step: number }

export interface TypeLayout {
  runs: TypeRun[]
  relations: Relation[]
  width: number
  height: number
  /** The relations' signature, so two picks differ in structure, not only in size. */
  sig: string
  score: number
  /** A layout sized by a type ladder: each levelled run with the ink height (px) its level asks for. */
  levels?: { run: number; level: number; ink: number }[]
}

export interface Box {
  l: number
  r: number
  t: number
  b: number
}

export function abs(run: TypeRun): Box {
  const k = inkOf(run)
  return { l: run.x + k.l, r: run.x + k.r, t: run.y + k.t, b: run.y + k.b }
}

export function union(boxes: Box[]): Box {
  return boxes.reduce((u, b) => ({ l: Math.min(u.l, b.l), r: Math.max(u.r, b.r), t: Math.min(u.t, b.t), b: Math.max(u.b, b.b) }), { l: Infinity, r: -Infinity, t: Infinity, b: -Infinity })
}

/** Where a set of runs ends for the eye: Latin lines on their baseline, the rest on their ink bottom. */
export function opticalBottom(runs: TypeRun[]) {
  return Math.max(...runs.map((run) => (run.role === 'latin' && !run.vertical ? run.y + baselineInk(run) : abs(run).b)))
}

/** How far a Latin line's descenders hang under its baseline. */
export function descent(run: TypeRun) {
  return inkOf(run).b - baselineInk(run)
}

/** The smallest step from a Latin baseline that leaves its descenders a tight step clear of what follows. */
export function baselineStep(run: TypeRun, step: number) {
  return [STEP.item, STEP.group, STEP.section].find((s) => s >= step && s - descent(run) >= STEP.tight - 2) ?? STEP.section
}

/** The value of an ink line, from the runs as they stand. */
export function refValue(runs: TypeRun[], ref: Ref): number {
  if ('c' in ref) return ref.c
  const first = runs[ref.runs[0]]
  if (ref.k !== undefined) {
    const ink = charInk(first, ref.k)
    return first.x + (ref.edge === 'r' ? ink.r : ink.l)
  }
  if (ref.edge === 'base') return first.y + baselineInk(first)
  if (ref.edge === 'ob') return opticalBottom(ref.runs.map((i) => runs[i]))
  const u = union(ref.runs.map((i) => abs(runs[i])))
  return ref.edge === 'cx' ? (u.l + u.r) / 2 : u[ref.edge]
}

/** The largest miss of any relation, measured on the glyph outlines. */
export function relationError(runs: TypeRun[], relations: Relation[]) {
  let worst = 0
  for (const rel of relations) {
    const a = refValue(runs, rel.a)
    const b = refValue(runs, rel.b)
    worst = Math.max(worst, rel.kind === 'align' ? Math.abs(a - b) : Math.abs(b - a - rel.step))
  }
  return worst
}

/** Every two runs of different blocks keep at least a tight step between their ink boxes. */
export function clear(runs: TypeRun[]) {
  const boxes = runs.map(abs)
  for (let a = 0; a < runs.length; a += 1) {
    for (let b = a + 1; b < runs.length; b += 1) {
      if (runs[a].group && runs[a].group === runs[b].group) continue
      const x = boxes[a]
      const y = boxes[b]
      const sep = Math.max(y.l - x.r, x.l - y.r, y.t - x.b, x.t - y.b)
      if (sep < STEP.tight - TOL) return false
    }
  }
  return true
}

/**
 * The gaps the eye reads: between ink that faces each other with nothing between, up to a section step. A
 * Latin line ends on its baseline. Returns the ones that land on no step of the ladder.
 */
export function offLadder(runs: TypeRun[]) {
  const boxes = runs.map((run) => ({ ...abs(run), ob: opticalBottom([run]) }))
  const steps = [STEP.tight, STEP.item, STEP.group, STEP.section]
  const off: number[] = []
  const check = (gap: number) => { if (gap <= STEP.section + TOL && !steps.some((step) => Math.abs(gap - step) <= TOL)) off.push(gap) }
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = 0; j < boxes.length; j += 1) {
      if (i === j || (runs[i].group && runs[i].group === runs[j].group)) continue
      const [a, b] = [boxes[i], boxes[j]]
      if (Math.min(a.r, b.r) - Math.max(a.l, b.l) > 0 && b.t >= a.ob - TOL) {
        const x = (Math.max(a.l, b.l) + Math.min(a.r, b.r)) / 2
        if (!boxes.some((c, k) => k !== i && k !== j && c.l < x && c.r > x && c.t >= a.ob - TOL && c.b <= b.t + TOL)) check(b.t - a.ob)
      }
      if (Math.min(a.b, b.b) - Math.max(a.t, b.t) > 0 && b.l >= a.r - TOL) check(b.l - a.r)
    }
  }
  return off
}

/**
 * Moves the runs so their optical centre sits on the page's vertical axis at 45% of its height. The optical
 * centre is half the ink box's centre and half the ink's centre of mass. Returns false when the ink then
 * leaves the margin.
 */
export function centre(runs: TypeRun[], width: number, height: number, margin: number) {
  let [mx, my, n] = [0, 0, 0]
  for (const run of runs) {
    const k = inkOf(run)
    mx += (run.x + k.cx) * k.n
    my += (run.y + k.cy) * k.n
    n += k.n
  }
  const u = union(runs.map(abs))
  const ox = ((u.l + u.r) / 2 + mx / n) / 2
  const oy = ((u.t + u.b) / 2 + my / n) / 2
  const dx = Math.round(width / 2 - ox)
  const dy = Math.round(0.45 * height - oy)
  for (const run of runs) {
    run.x += dx
    run.y += dy
  }
  const v = union(runs.map(abs))
  return v.l >= margin && v.r <= width - margin && v.t >= margin && v.b <= height - margin
}

/** xorshift32 from a seed. */
export function rng(seed: number) {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return ((s >>> 0) % 1e6) / 1e6
  }
}

export function hash(text: string) {
  let h = 2166136261
  for (const ch of text) h = Math.imul(h ^ (ch.codePointAt(0) ?? 0), 16777619)
  return h >>> 0
}

/** The best layouts, best first, no two alike: never the same signature, and `alike` (when given) false for every pair. */
export function rank(layouts: TypeLayout[], keep = 8, alike?: (a: TypeLayout, b: TypeLayout) => boolean) {
  const out: TypeLayout[] = []
  for (const layout of [...layouts].sort((a, b) => b.score - a.score)) {
    if (out.some((o) => o.sig === layout.sig || alike?.(o, layout))) continue
    out.push(layout)
    if (out.length >= keep) break
  }
  return out
}
