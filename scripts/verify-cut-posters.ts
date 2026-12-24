// Pixel verification of the engine's cut posters (src/tools/layout/type/cut.ts, docs/LAYOUT_OPTICAL.md): `behind`
// (a short title behind the picture) and `crop` (a lockup top left, the picture bled off the right and bottom
// edges). The art and every run are rendered alone in Chromium and measured in two layers, in this order:
//
// 1. The type and the picture. behind: the picture hides 10 to 30% of the title's ink and no character more
//    than 40%, the small text stays a step clear of it. crop: the nearest ink of the two stands a section step
//    apart within 2px, nothing overlaps, and the picture's top stands on a line of the lockup.
// 2. The two on the paper. behind: the title is as wide as the type area and hangs from its top left corner
//    (or drops onto a flat picture), the picture stands on the bottom margin, no empty band taller than a tenth
//    of the page, the optical centre no more than a tenth low. crop: the lockup hangs from the type area's
//    top left corner, the picture leaves the page at the right and the bottom and keeps two thirds of its ink.
//
// A title longer than three characters is never set behind the picture. `--out <dir>` writes poster + overlay pairs.
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { findTool } from '../src/tools'
import { loadAllSampleImages } from '../src/tools/image/store'
import { layoutQa } from '../src/tools/layout/layer'
import type { ArtInk, CutType } from '../src/tools/layout/type'
import { PAGE, STEP, TOL } from '../src/tools/layout/type/common'
import { BAND_MAX, BEHIND_CHARS, DROP_MAX, HIDDEN_MAX, KEPT_MIN, OCCLUSION } from '../src/tools/layout/type/cut'
import { baselineInk, charInk, TypeDrawer } from '../src/tools/layout/type/setter'
import { buildToolRequest } from '../src/tools/request'
import type { RatioId } from '../src/tools/ratios'
import { readToolAsset } from './toolAssets'

const outArg = process.argv.indexOf('--out')
const outDir = outArg > 0 ? process.argv[outArg + 1] : undefined
const CASES = [
  { sample: 'chair', palette: 'studio-white', title: '城市更新计划', subtitle: 'Urban Renewal', meta: '南岸码头 · 2026.12.20' },
  { sample: 'moka-pot', palette: 'night-brass', title: '早晨的咖啡', subtitle: 'Morning Brew', meta: '器物 03 · 2026.12.20' },
  { sample: 'monstera', palette: 'paper-moss', title: '植物志', subtitle: 'Herbarium', meta: '第二卷 · 热带' },
  { sample: 'table-lamp', palette: 'paper-moss', title: '夜读', subtitle: 'Night Reading', meta: '每周五 · 21:00' },
  { sample: 'camera', palette: 'studio-white', title: '取景器', subtitle: 'Through the Finder', meta: '摄影展 · 2027.03.08' },
  { sample: 'sneaker', palette: 'signal-blue', title: '城市跑者', subtitle: 'City Runner', meta: '南岸江边 · 04.12' },
  { sample: 'table-lamp', palette: 'paper-moss', title: '夜读', subtitle: 'Night Reading', meta: '每周五 · 21:00', face: 'heiPoppins' },
  { sample: 'monstera', palette: 'paper-moss', title: '植物志', subtitle: 'Herbarium', meta: '第二卷 · 热带', face: 'narrowSong' },
]
const RATIOS: RatioId[] = ['4:5', '1:1']
const KINDS = ['behind', 'crop'] as const
const CODES = { behind: 14, crop: 15 }

const tool = findTool('subject-mask')
if (!tool) throw new Error('no subject-mask tool')
await tool.prepare?.(readToolAsset)
await loadAllSampleImages(readToolAsset)
const preset = tool.presets.find((p) => p.id === 'cutout')

interface Box { l: number; r: number; t: number; b: number }
interface Case { id: string; q: number; kind: 'behind' | 'crop'; width: number; height: number; margin: number; line?: number; dropped: boolean; poster: string; art: string; wideArt: string; runs: { svg: string; role: string; base?: number }[]; chars: Box[] }
const cases: Case[] = []
let ok = true
let behindSet = 0
const fail = (message: string) => { console.log(`FAIL ${message}`); ok = false }
for (const item of CASES) {
  const face = 'face' in item ? item.face : undefined
  const chars = [...item.title.replace(/\s/g, '')].length
  for (const kind of KINDS) {
    for (const ratio of face ? RATIOS.slice(0, 1) : RATIOS) {
      let count = 1
      for (let pick = 1; pick <= Math.min(2, count); pick += 1) {
        const parameters = { ...preset?.parameters, 'layout.mode': 'avoid', 'layout.solver': kind, 'layout.pick': pick, 'layout.face': face ?? 'auto', 'palette.preset': item.palette }
        const inputs = { ...preset?.inputs, subject: `sample:${item.sample}`, 'layout.title': item.title, 'layout.subtitle': item.subtitle, 'layout.body': '', 'layout.meta': item.meta }
        await tool.prepareFor?.(parameters, readToolAsset, inputs)
        let seen: { k: number; cut: CutType; ink: ArtInk; fine: boolean; artSvg: string } | undefined
        layoutQa.cut = (qa) => { seen = qa }
        const request = buildToolRequest(tool, { seed: 1, ratio, inputs, parameters })
        const started = performance.now()
        const output = tool.run(request)
        layoutQa.cut = undefined
        if (process.env.AUDIT) console.log(`run ${kind} ${item.sample} ${ratio} ${pick}: ${(performance.now() - started).toFixed(0)} ms`)
        const id = `${kind}-${item.sample}${face ? `-${face}` : ''}-${ratio.replace(':', 'x')}-${pick}`
        if (output.stats.layoutMissingGlyphs) fail(`${id}: ${output.stats.layoutMissingGlyphs} characters have no glyph`)
        if (!seen) {
          // No cut for this page: the pair (or a poster structure) sets it, and says so.
          if (output.stats.layoutSolver === CODES[kind]) fail(`${id}: the stats say ${kind}, the layer set none`)
          continue
        }
        if (output.stats.layoutSolver !== CODES[kind]) fail(`${id}: layoutSolver ${output.stats.layoutSolver}`)
        if (!seen.fine) fail(`${id}: the subject mask reported no fine coverage`)
        count = seen.cut.count
        const { poster } = seen.cut
        const title = poster.runs.filter((run) => run.role === 'title')
        if (title.length && title.every((run) => run.outline)) fail(`${id}: the whole title is outlined`)
        if (new Set(title.map((run) => run.size)).size > 1) fail(`${id}: the title uses ${new Set(title.map((run) => run.size)).size} sizes`)
        if (kind === 'behind') {
          behindSet += 1
          if (chars > BEHIND_CHARS) fail(`${id}: a title of ${chars} characters is set behind the picture`)
        }
        const [width, height] = [Math.round(output.width / seen.k), Math.round(output.height / seen.k)]
        const page = (body: string, defs: string, view = `0 0 ${width} ${height}`) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${view}"><defs>${defs}</defs>${body}</svg>`
        const artBody = `<g transform="scale(${(1 / seen.k).toFixed(6)})">${seen.artSvg}</g>`
        cases.push({
          id,
          kind,
          width,
          height,
          margin: poster.margin,
          line: poster.line,
          q: poster.art.q,
          dropped: kind === 'behind' && Math.min(...title.map((run) => run.y + charInk(run, 0).t)) > poster.margin + STEP.section - 1,
          poster: output.svg.replace(/^<svg ([^>]*?)width="\d+" height="\d+"/, `<svg $1width="${width}" height="${height}"`),
          art: page(artBody, ''),
          // The picture with a page of room on every side, at a third of the scale: how much of it leaves the page.
          wideArt: page(artBody, '', `${-width} ${-height} ${3 * width} ${3 * height}`),
          runs: poster.runs.map((run) => { const one = new TypeDrawer(); return { svg: page(one.draw(run, '#000'), one.defsSvg()), role: run.role, base: run.role === 'latin' && !run.vertical ? run.y + baselineInk(run) : undefined } }),
          chars: title.flatMap((run) => [...run.text].map((_, k) => { const c = charInk(run, k); return { l: run.x + c.l, r: run.x + c.r, t: run.y + c.t, b: run.y + c.b } })),
        })
      }
    }
  }
}

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})
const tab = await browser.newPage()
await tab.addInitScript('globalThis.__name = (f) => f')
await tab.goto('about:blank')
const results = await tab.evaluate(async ({ cases, wantImages, SECTION, LIMITS }) => {
  const load = (svg: string) => new Promise<HTMLImageElement>((done, failed) => { const im = new Image(); im.onload = () => done(im); im.onerror = failed; im.src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}` })
  // Squared distance to the nearest set pixel (two passes of the 1D lower envelope).
  const edt = (on: Uint8Array, W: number, H: number) => {
    const INF = 1e12, n = Math.max(W, H)
    const out = new Float32Array(W * H), f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1)
    const pass = (len: number) => {
      let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF
      for (let q = 1; q < len; q++) {
        let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
        while (s <= z[k]) { k--; s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]) }
        k++; v[k] = q; z[k] = s; z[k + 1] = INF
      }
      k = 0
      for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) * (q - v[k]) + f[v[k]] }
    }
    for (let x = 0; x < W; x++) { for (let y = 0; y < H; y++) f[y] = on[y * W + x] ? 0 : INF; pass(H); for (let y = 0; y < H; y++) out[y * W + x] = d[y] }
    for (let y = 0; y < H; y++) { for (let x = 0; x < W; x++) f[x] = out[y * W + x]; pass(W); for (let x = 0; x < W; x++) out[y * W + x] = d[x] }
    return out
  }
  const out = []
  for (const c of cases) {
    const [W, H, M] = [c.width, c.height, c.margin]
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H
    const cx = cv.getContext('2d', { willReadFrequently: true })!
    const scan = async (svg: string) => {
      cx.clearRect(0, 0, W, H); cx.drawImage(await load(svg), 0, 0, W, H)
      const d = cx.getImageData(0, 0, W, H).data
      const on = new Uint8Array(W * H)
      let [l, r, t, b, n, sx, sy] = [1e9, -1, 1e9, -1, 0, 0, 0]
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (d[(y * W + x) * 4 + 3] < 128) continue; on[y * W + x] = 1; if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y; n++; sx += x; sy += y }
      return { l, r: r + 1, t, b: b + 1, n, sx, sy, on }
    }
    const A = await scan(c.art)
    const wide = await scan(c.wideArt)
    const kept = wide.n ? A.n / (9 * wide.n) : 0
    const runs = []
    for (const run of c.runs) runs.push({ ...(await scan(run.svg)), role: run.role, base: run.base })
    const type = new Uint8Array(W * H), title = new Uint8Array(W * H), small = new Uint8Array(W * H)
    for (const r of runs) for (let i = 0; i < W * H; i++) if (r.on[i]) { type[i] = 1; if (r.role === 'title') title[i] = 1; else small[i] = 1 }
    const U = { l: Math.min(...runs.map((r) => r.l)), r: Math.max(...runs.map((r) => r.r)), t: Math.min(...runs.map((r) => r.t)), b: Math.max(...runs.map((r) => r.b)) }
    const T = runs.filter((r) => r.role === 'title')
    const TB = { l: Math.min(...T.map((r) => r.l)), r: Math.max(...T.map((r) => r.r)), t: Math.min(...T.map((r) => r.t)), b: Math.max(...T.map((r) => r.b)) }
    // Layer 1: the type and the picture.
    let [tn, hidden, overlapSmall, an, vis, ax, ay, tx, ty] = [0, 0, 0, 0, 0, 0, 0, 0, 0]
    for (let i = 0; i < W * H; i++) {
      const [x, y] = [i % W, Math.floor(i / W)]
      if (A.on[i]) { an++; ax += x; ay += y }
      if (title[i]) { tn++; if (A.on[i]) hidden++ }
      if (small[i] && A.on[i]) overlapSmall++
      if (type[i] && !(c.kind === 'behind' && A.on[i])) { vis++; tx += x; ty += y }
    }
    const each = c.chars.map((b) => {
      let [n, h] = [0, 0]
      for (let y = Math.max(0, Math.floor(b.t)); y < Math.min(H, Math.ceil(b.b)); y++) for (let x = Math.max(0, Math.floor(b.l)); x < Math.min(W, Math.ceil(b.r)); x++) { if (!title[y * W + x]) continue; n++; if (A.on[y * W + x]) h++ }
      return n ? h / n : 0
    })
    const field = edt(c.kind === 'behind' ? small : type, W, H)
    let gap = 1e9, gi = -1
    for (let i = 0; i < W * H; i++) if (A.on[i] && field[i] < gap) { gap = field[i]; gi = i }
    gap = gap < 1e9 ? Math.sqrt(gap) : 1e9
    let overlap = 0
    if (c.kind === 'crop') for (let i = 0; i < W * H; i++) if (type[i] && A.on[i]) overlap++
    // Layer 2: the two on the paper.
    const P = { l: Math.min(A.l, U.l), r: Math.max(A.r, U.r), t: Math.min(A.t, U.t), b: Math.max(A.b, U.b) }
    let [band, run] = [0, 0]
    for (let y = M; y < H - M; y++) {
      let any = false
      for (let x = 0; x < W && !any; x++) if (type[y * W + x] || A.on[y * W + x]) any = true
      run = any ? 0 : run + 1
      band = Math.max(band, run)
    }
    const n = an + vis
    const [mx, my] = [(ax + tx) / n, (ay + ty) / n]
    const [ox, oy] = [((P.l + P.r) / 2 + mx) / 2, ((P.t + P.b) / 2 + my) / 2]
    const m = { occ: tn ? hidden / tn : 0, worst: Math.max(0, ...each), gap, overlap, overlapSmall, ratio: vis ? an / vis : 0, kept, band: band / H, offX: (ox - W / 2) / W, offY: (oy - 0.45 * H) / H, A: { l: A.l, r: A.r, t: A.t, b: A.b }, U, TB, P }
    let image: string | undefined
    if (wantImages) {
      const X = W + 16
      const sheet = document.createElement('canvas'); sheet.width = 2 * W + 16; sheet.height = H
      const s = sheet.getContext('2d')!
      s.fillStyle = '#777'; s.fillRect(0, 0, sheet.width, H)
      const poster = await load(c.poster)
      s.drawImage(poster, 0, 0, W, H); s.drawImage(poster, X, 0, W, H)
      s.fillStyle = 'rgba(239,230,216,0.8)'; s.fillRect(X, 0, W, H)
      const good = '#0a8a4a', bad = '#e0245e'
      s.strokeStyle = 'rgba(17,17,17,0.55)'; s.lineWidth = 1; s.setLineDash([4, 5]); s.strokeRect(X + M, M, W - 2 * M, H - 2 * M); s.setLineDash([])
      s.lineWidth = 1.5; s.strokeStyle = bad; s.strokeRect(X + A.l, A.t, A.r - A.l, A.b - A.t)
      s.strokeStyle = 'rgba(30,107,214,0.85)'; s.strokeRect(X + U.l, U.t, U.r - U.l, U.b - U.t)
      s.font = 'bold 17px monospace'
      if (c.kind === 'behind') {
        c.chars.forEach((b, k) => { const seenShare = 1 - each[k]; s.fillStyle = seenShare >= 1 - LIMITS.hidden ? good : bad; s.fillText(`${Math.round(seenShare * 100)}%`, X + b.l + 4, b.t + 20) })
      } else {
        if (c.line !== undefined) { s.strokeStyle = Math.abs(A.t - c.line) <= 2 ? '#1e6bd6' : bad; s.lineWidth = 2; s.setLineDash([8, 6]); s.beginPath(); s.moveTo(X, c.line); s.lineTo(X + W, c.line); s.stroke(); s.setLineDash([]) }
        if (gi >= 0) { s.fillStyle = Math.abs(gap - SECTION) <= 2 ? good : bad; s.beginPath(); s.arc(X + (gi % W), Math.floor(gi / W), 5, 0, 7); s.fill(); s.fillText(String(Math.round(gap)), X + (gi % W) - 34, Math.floor(gi / W) - 8) }
      }
      // The pair's optical centre against (W/2, 0.45 H).
      s.strokeStyle = '#111'; s.lineWidth = 1.5; s.beginPath(); s.arc(X + W / 2, 0.45 * H, 14, 0, 7); s.stroke()
      s.strokeStyle = bad; s.lineWidth = 2.5; s.beginPath(); s.moveTo(X + ox - 12, oy); s.lineTo(X + ox + 12, oy); s.moveTo(X + ox, oy - 12); s.lineTo(X + ox, oy + 12); s.stroke()
      const lines = c.kind === 'behind'
        ? [`字和图  墨迹 字 1 : 图 ${m.ratio.toFixed(1)} · 图压字 ${(m.occ * 100).toFixed(0)}% · 最少露出 ${((1 - m.worst) * 100).toFixed(0)}%`, `纸面  空带 ${(m.band * 100).toFixed(0)}% · 视觉中心 横 ${(m.offX * 100).toFixed(0)}% 纵 ${(m.offY * 100).toFixed(0)}%`]
        : [`字和图  墨迹 字 1 : 图 ${m.ratio.toFixed(1)} · 图到字 ${Math.round(gap)} · 图顶对齐字组 ${c.line !== undefined ? Math.abs(A.t - c.line) : '-'}px`, `纸面  图留在纸内 ${(kept * 100).toFixed(0)}% · 空带 ${(m.band * 100).toFixed(0)}% · 视觉中心 横 ${(m.offX * 100).toFixed(0)}% 纵 ${(m.offY * 100).toFixed(0)}%`]
      s.fillStyle = 'rgba(255,255,255,0.93)'; s.fillRect(X + 24, H - 92, W - 48, 68)
      s.fillStyle = '#111'; s.font = '16px monospace'
      lines.forEach((t, k) => s.fillText(t, X + 36, H - 66 + k * 27))
      image = sheet.toDataURL('image/jpeg', 0.88)
    }
    out.push({ id: c.id, kind: c.kind, q: c.q, W, H, margin: M, line: c.line, dropped: c.dropped, m, image })
  }
  return out
}, { cases, wantImages: !!outDir, SECTION: STEP.section, LIMITS: { hidden: HIDDEN_MAX } })
await browser.close()

const pct = (v: number) => `${(v * 100).toFixed(0)}%`
let [worstGap, worstLine] = [0, 0]
for (const r of results) {
  const { m, W, H, margin: M } = r
  if (r.kind === 'behind') {
    // 1. The type and the picture.
    if (m.occ < OCCLUSION[0] - 0.03 || m.occ > OCCLUSION[1] + 0.03) fail(`${r.id}: the picture hides ${pct(m.occ)} of the title's ink (${pct(OCCLUSION[0])} to ${pct(OCCLUSION[1])})`)
    if (m.worst > HIDDEN_MAX + 0.04) fail(`${r.id}: a character is ${pct(m.worst)} hidden (at most ${pct(HIDDEN_MAX)})`)
    if (m.overlapSmall) fail(`${r.id}: ${m.overlapSmall} pixels of the small text stand under the picture`)
    if (m.gap < STEP.item - TOL) fail(`${r.id}: the small text stands ${m.gap.toFixed(0)}px from the picture (at least ${STEP.item})`)
    // 2. The two on the paper.
    if (Math.abs(m.TB.l - M) > TOL || Math.abs(W - M - m.TB.r) > TOL) fail(`${r.id}: the title runs ${m.TB.l} to ${m.TB.r}, the type area ${M} to ${W - M}`)
    if (!r.dropped && Math.abs(m.TB.t - M) > TOL) fail(`${r.id}: the title's top stands at ${m.TB.t}, the margin is ${M}`)
    if (Math.abs(H - M - m.A.b) > TOL + 1) fail(`${r.id}: the picture stands at ${m.A.b}, the bottom margin at ${H - M}`)
    if (m.U.t < M - TOL || m.U.b > H - M + TOL || m.U.l < M - TOL || m.U.r > W - M + TOL) fail(`${r.id}: the type leaves the type area`)
    if (m.band > BAND_MAX + 0.01) fail(`${r.id}: an empty band of ${pct(m.band)} of the page (at most ${pct(BAND_MAX)})`)
    if (Math.abs(m.offY) > DROP_MAX + 0.015) fail(`${r.id}: the optical centre stands ${pct(m.offY)} off (at most ${pct(DROP_MAX)})`)
  } else {
    worstGap = Math.max(worstGap, Math.abs(m.gap - STEP.section))
    if (Math.abs(m.gap - STEP.section) > TOL + 0.5) fail(`${r.id}: the picture stands ${m.gap.toFixed(1)}px from the type's ink, the step is ${STEP.section}`)
    if (m.overlap) fail(`${r.id}: ${m.overlap} pixels of the picture and the type overlap`)
    if (r.line === undefined) fail(`${r.id}: no shared line`)
    else {
      worstLine = Math.max(worstLine, Math.abs(m.A.t - r.line))
      if (Math.abs(m.A.t - r.line) > TOL) fail(`${r.id}: the picture's top stands at ${m.A.t}, the lockup's line at ${r.line}`)
    }
    if (Math.abs(m.U.l - M) > TOL || Math.abs(m.U.t - M) > TOL) fail(`${r.id}: the lockup hangs from ${m.U.l}, ${m.U.t}, the type area's corner is ${M}, ${M}`)
    if (m.A.r < W || m.A.b < H) fail(`${r.id}: the picture does not leave the page at the right and the bottom (${m.A.r}, ${m.A.b})`)
    if (m.kept < KEPT_MIN - 0.03) fail(`${r.id}: ${pct(m.kept)} of the picture stays on the page (at least ${pct(KEPT_MIN)})`)
  }
  if (outDir && r.image) { mkdirSync(outDir, { recursive: true }); writeFileSync(join(outDir, `${r.id}.jpg`), Buffer.from(r.image.split(',')[1], 'base64')) }
  if (process.env.AUDIT) console.log(r.id, `q ${r.q.toFixed(2)} ratio 1:${m.ratio.toFixed(1)} occ ${pct(m.occ)} worst ${pct(m.worst)} gap ${m.gap.toFixed(1)} kept ${pct(m.kept)} band ${pct(m.band)} off ${pct(m.offX)}/${pct(m.offY)}`)
}
if (outDir) writeFileSync(join(outDir, 'results.json'), JSON.stringify(results.map((r) => ({ ...r, image: undefined }))))
const behind = results.filter((r) => r.kind === 'behind')
const crop = results.filter((r) => r.kind === 'crop')
if (!behind.length || !crop.length || !behindSet) fail(`${behind.length} behind and ${crop.length} crop posters`)
console.log(`${behind.length} behind + ${crop.length} crop posters (page ${PAGE}px short side): crop worst gap miss ${worstGap.toFixed(1)}px, worst line miss ${worstLine}px`)
if (!ok) { console.log('verify:cut-posters FAILED'); process.exit(1) }
console.log('verify:cut-posters ok')
