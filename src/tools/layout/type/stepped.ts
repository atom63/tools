import { abs, centre, rng, STEP, union, type Relation, type TypeLayout } from './common'
import { charInk, inkOf, type TypeRun } from './setter'
import { steppedRows, type TypeText } from './text'

/**
 * The stepped poster (编辑式 profile): one size. Each row's ink left hangs on the
 * ink of a character in one of the three rows above it, never where the row above starts, and overlaps that
 * row by at least 30%. Rows sit one tight step apart, ink to ink, and the block is centred optically.
 */
function lay(rows: string[], seed: number, S: number): { runs: TypeRun[]; relations: Relation[] } | undefined {
  const r = rng(seed)
  const runs: TypeRun[] = []
  const relations: Relation[] = []
  let bottom = 0
  for (const [ri, text] of rows.entries()) {
    const run: TypeRun = { role: 'row', text, face: 'grotesk', size: S, x: 0, y: 0 }
    runs.push(run)
    const k = inkOf(run)
    if (ri === 0) {
      run.x = -k.l
      run.y = -k.t
    } else {
      run.y = bottom + STEP.tight - k.t
      relations.push({ kind: 'gap', axis: 'y', a: { runs: [ri - 1], edge: 'b' }, b: { runs: [ri], edge: 't' }, step: STEP.tight })
      const prev = abs(runs[ri - 1])
      const width = k.r - k.l
      const cands: { j: number; c: number; x: number }[] = []
      for (let j = Math.max(0, ri - 3); j < ri; j += 1) {
        const chars = Array.from(runs[j].text)
        chars.forEach((ch, c) => {
          if (/\s/u.test(ch)) return
          const x = runs[j].x + charInk(runs[j], c).l
          const overlap = Math.min(prev.r, x + width) - Math.max(prev.l, x)
          if (overlap < 0.3 * Math.min(width, prev.r - prev.l)) return
          if (Math.abs(x - prev.l) < S * 0.6) return
          cands.push({ j, c, x })
        })
      }
      if (!cands.length) return undefined
      const hang = cands[Math.floor(r() * cands.length)]
      run.x = hang.x - k.l
      relations.push({ kind: 'align', axis: 'x', a: { runs: [ri], edge: 'l' }, b: { runs: [hang.j], edge: 'l', k: hang.c } })
    }
    bottom = abs(run).b
  }
  return { runs, relations }
}

export function steppedLayouts(text: TypeText, page: { width: number; height: number }, seed: number, tries = 160): TypeLayout[] {
  const rows = steppedRows(text)
  if (rows.length < 2) return []
  const out: TypeLayout[] = []
  const short = Math.min(page.width, page.height)
  for (const share of [0.64, 0.72]) {
    for (let k = 0; k < tries; k += 1) {
      const s = seed * 7919 + k * 7 + share * 100
      let S = 30
      let laid = lay(rows, s, S)
      for (let it = 0; it < 4 && laid; it += 1) {
        const u = union(laid.runs.map(abs))
        S = Math.max(14, Math.round((S * Math.min(share * short, page.width - 96)) / (u.r - u.l)))
        laid = lay(rows, s, S)
      }
      if (!laid || !centre(laid.runs, page.width, page.height, 48)) continue
      const u = union(laid.runs.map(abs))
      const stops = new Set(laid.runs.map((run) => Math.round(abs(run).l / 6))).size
      const sig = laid.runs.map((run) => Math.round((abs(run).l - u.l) / S)).join(',')
      // The references' block is a little taller than wide (0.92) and hangs on 5–9 ink stops.
      const score = -Math.abs(Math.log((u.b - u.t) / (u.r - u.l) / 0.92)) - Math.max(0, 5 - stops) * 0.3
      out.push({ ...laid, width: page.width, height: page.height, sig, score })
    }
  }
  return out
}
