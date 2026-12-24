import { fallbackLayout } from './fallback'
import { gridCandidates } from './grid'
import { splitCandidates } from './split'
import { freeCandidates } from './free'
import { distinct, pickDiverse } from './diverse'
import { scoreLayout } from './score'
import { violations } from './validate'
import type { Layout, LayoutProblem, TextMeasure } from './types'

export type SolverKind = 'grid' | 'split' | 'free'
export const SET_SIZE = 12

const GENERATORS: Record<SolverKind, (p: LayoutProblem) => Layout[]> = {
  grid: gridCandidates,
  split: splitCandidates,
  free: freeCandidates,
}

const CACHE_SIZE = 16
const cache = new Map<string, Layout[]>()

/** Nested maps (text → size → width), so a hit builds no key string: a solve measures tens of thousands of times. */
function memo2<V>(): (text: string, a: number, b: number, make: () => V) => V {
  const byText = new Map<string, Map<number, Map<number, V>>>()
  return (text, a, b, make) => {
    let byA = byText.get(text)
    if (!byA) byText.set(text, (byA = new Map()))
    let byB = byA.get(a)
    if (!byB) byA.set(a, (byB = new Map()))
    let v = byB.get(b)
    if (v === undefined) byB.set(b, (v = make()))
    return v
  }
}

function memoMeasure(m: TextMeasure): TextMeasure {
  const widths = memo2<number>()
  const wraps = memo2<string[]>()
  return {
    width: (text, size, bold) => widths(text, size, bold ? 1 : 0, () => m.width(text, size, bold)),
    wrap: (text, size, width) => wraps(text, size, width, () => m.wrap(text, size, width)),
  }
}

/**
 * Valid candidates scored, best first, kept only when they differ, cut to SET_SIZE with the
 * fallback last. Never empty. The set depends on the problem and the solver, never on the seed.
 */
export function solveLayouts(problem: LayoutProblem, solver: SolverKind): Layout[] {
  const { measure, ...rest } = problem
  const key = `${solver}|${JSON.stringify(rest)}`
  const hit = cache.get(key)
  if (hit) {
    cache.delete(key)
    cache.set(key, hit)
    return hit
  }
  const p = { ...problem, measure: memoMeasure(measure) }
  const fallback = fallbackLayout(p)
  fallback.score = scoreLayout(p, fallback)
  const scored: Layout[] = []
  for (const l of GENERATORS[solver](p)) {
    if (violations(p, l).length) continue
    l.score = scoreLayout(p, l)
    scored.push(l)
  }
  // Stable: equal totals keep the generator's order.
  const ranked = scored
    .map((l, i) => ({ l, i }))
    .sort((a, b) => b.l.score!.total - a.l.score!.total || a.i - b.i)
    .map(({ l }) => l)
    .filter((l) => distinct(l, fallback, p))
  const set = [...pickDiverse(ranked, p, SET_SIZE - 1), fallback]
  cache.set(key, set)
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!)
  return set
}

/** Drops every cached set, so the next solve is a cold one (timing checks). */
export function clearLayoutCache(): void {
  cache.clear()
}

/** Seed 1 is the best layout; seeds wrap the set both ways. */
export function layoutForSeed<T>(set: T[], seed: number): T {
  const n = set.length
  return set[((((Math.trunc(seed) - 1) % n) + n) % n)]
}
