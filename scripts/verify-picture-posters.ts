// Pixel verification of the engine's picture posters (src/tools/layout/type/picture.ts, docs/LAYOUT_OPTICAL.md).
// The layer places the tool's art and a lockup against the paper. This renders the art and every run alone in
// Chromium and measures their pixels: the nearest facing ink of the art and the type stands a section step
// apart within 2px, no pixel of the two overlaps, the pair stays inside the type area and reaches from its top
// to its bottom (or from side to side), and the art keeps at least 28% of the page's height. A title is never
// outlined whole. `--out <dir>` writes poster + overlay pairs.
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { findTool } from '../src/tools'
import { loadAllSampleImages } from '../src/tools/image/store'
import { layoutQa } from '../src/tools/layout/layer'
import type { ArtInk, PictureType } from '../src/tools/layout/type'
import { PAGE, STEP, TOL } from '../src/tools/layout/type/common'
import { PICTURE_MIN } from '../src/tools/layout/type/picture'
import { baselineInk, TypeDrawer } from '../src/tools/layout/type/setter'
import { buildToolRequest } from '../src/tools/request'
import type { RatioId } from '../src/tools/ratios'
import { readToolAsset } from './toolAssets'

const outArg = process.argv.indexOf('--out')
const outDir = outArg > 0 ? process.argv[outArg + 1] : undefined
const CASES = [
  { sample: 'table-lamp', palette: 'paper-moss', title: '夜读', subtitle: 'Night Reading', meta: '每周五 · 21:00' },
  { sample: 'chair', palette: 'studio-white', title: '城市更新计划', subtitle: 'Urban Renewal', meta: '南岸码头 · 2026.12.20' },
  { sample: 'moka-pot', palette: 'night-brass', title: '早晨的咖啡', subtitle: 'Morning Brew', meta: '器物 03 · 2026.12.20' },
  { sample: 'monstera', palette: 'paper-moss', title: '植物志', subtitle: 'Herbarium', meta: '第二卷 · 热带' },
  // Face sets (layout.face), one of them on a Traditional title: its glyphs load with the request's text.
  { sample: 'table-lamp', palette: 'paper-moss', title: '夜读', subtitle: 'Night Reading', meta: '每周五 · 21:00', face: 'narrowSong' },
  { sample: 'chair', palette: 'studio-white', title: '夜裡給我留燈', subtitle: 'Night Light', meta: '臺北 · 2027.01.09', face: 'songLightGrotesk' },
  { sample: 'moka-pot', palette: 'night-brass', title: '夜裡給我留燈', subtitle: 'Night Light', meta: '臺北 · 2027.01.09', face: 'heiMontserrat' },
]
const RATIOS: RatioId[] = ['4:5', '1:1']
const PICKS = [1, 2, 3, 4]

const tool = findTool('subject-mask')
if (!tool) throw new Error('no subject-mask tool')
await tool.prepare?.(readToolAsset)
await loadAllSampleImages(readToolAsset)
const preset = tool.presets.find((p) => p.id === 'cutout')

interface Case { id: string; width: number; height: number; margin: number; place: { art: string; align: string }; poster: string; art: string; runs: { svg: string; base?: number }[] }
const cases: Case[] = []
let ok = true
const fail = (message: string) => { console.log(`FAIL ${message}`); ok = false }
for (const [ci, item] of CASES.entries()) {
  const face = 'face' in item ? item.face : undefined
  for (const ratio of face ? RATIOS.slice(0, 1) : RATIOS) {
    for (const pick of face ? PICKS.slice(0, 2) : PICKS) {
      const parameters = { ...preset?.parameters, 'layout.mode': 'avoid', 'layout.solver': 'picture', 'layout.pick': pick, 'layout.face': face ?? 'auto', 'palette.preset': item.palette }
      const inputs = { ...preset?.inputs, subject: `sample:${item.sample}`, 'layout.title': item.title, 'layout.subtitle': item.subtitle, 'layout.body': '', 'layout.meta': item.meta }
      await tool.prepareFor?.(parameters, readToolAsset, inputs)
      let seen: { k: number; picture: PictureType; ink: ArtInk; fine: boolean; artSvg: string } | undefined
      layoutQa.picture = (qa) => { seen = qa }
      const request = buildToolRequest(tool, { seed: 1, ratio, inputs, parameters })
      const output = tool.run(request)
      layoutQa.picture = undefined
      const id = `${item.sample}${face ? `-${face}` : ''}-${ratio.replace(':', 'x')}-${pick}`
      if (!seen) { fail(`${id}: no picture poster (layoutSolver ${output.stats.layoutSolver})`); continue }
      if (output.stats.layoutMissingGlyphs) fail(`${id}: ${output.stats.layoutMissingGlyphs} characters have no glyph`)
      if (!seen.fine) fail(`${id}: the subject mask reported no fine coverage`)
      const { poster } = seen.picture
      const title = poster.runs.filter((run) => run.role === 'title')
      if (title.length && title.every((run) => run.outline)) fail(`${id}: the whole title is outlined`)
      const [width, height] = [Math.round(output.width / seen.k), Math.round(output.height / seen.k)]
      const page = (body: string, defs: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs>${defs}</defs>${body}</svg>`
      cases.push({
        id,
        width,
        height,
        margin: poster.margin,
        place: poster.place,
        poster: output.svg.replace(/^<svg ([^>]*?)width="\d+" height="\d+"/, `<svg $1width="${width}" height="${height}"`),
        art: page(`<g transform="scale(${(1 / seen.k).toFixed(6)})">${seen.artSvg}</g>`, ''),
        runs: poster.runs.map((run) => { const one = new TypeDrawer(); return { svg: page(one.draw(run, '#000'), one.defsSvg()), base: run.role === 'latin' && !run.vertical ? run.y + baselineInk(run) : undefined } }),
      })
      void ci
    }
  }
}

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})
const tab = await browser.newPage()
await tab.addInitScript('globalThis.__name = (f) => f')
await tab.goto('about:blank')
const results = await tab.evaluate(async ({ cases, wantImages, SECTION }) => {
  const load = (svg: string) => new Promise<HTMLImageElement>((done, failed) => { const im = new Image(); im.onload = () => done(im); im.onerror = failed; im.src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}` })
  const out = []
  for (const c of cases) {
    const [W, H] = [c.width, c.height]
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H
    const cx = cv.getContext('2d', { willReadFrequently: true })!
    const scan = async (svg: string) => {
      cx.clearRect(0, 0, W, H); cx.drawImage(await load(svg), 0, 0, W, H)
      const d = cx.getImageData(0, 0, W, H).data
      const top = new Array(W).fill(-1), bottom = new Array(W).fill(-1), on = new Uint8Array(W * H)
      let [l, r, t, b, n] = [1e9, -1, 1e9, -1, 0]
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (d[(y * W + x) * 4 + 3] < 128) continue; on[y * W + x] = 1; if (top[x] < 0) top[x] = y; bottom[x] = y + 1; if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y; n++ }
      return { l, r: r + 1, t, b: b + 1, n, top, bottom, on }
    }
    const A = await scan(c.art)
    const runs = []
    for (const run of c.runs) { const s = await scan(run.svg); runs.push({ ...s, ob: run.base !== undefined ? Math.round(run.base) : s.b }) }
    let overlap = 0
    for (const r of runs) for (let i = 0; i < W * H; i++) if (r.on[i] && A.on[i]) overlap++
    const U = { l: Math.min(...runs.map((r) => r.l)), r: Math.max(...runs.map((r) => r.r)), t: Math.min(...runs.map((r) => r.t)), b: Math.max(...runs.map((r) => r.b)) }
    let gap = 1e9, gx = 0, gy = 0
    for (let x = 0; x < W; x++) {
      if (A.top[x] < 0) continue
      const over = runs.filter((r) => r.l <= x && r.r > x)
      if (!over.length) continue
      const g = c.place.art === 'above' ? Math.min(...over.map((r) => r.t)) - A.bottom[x] : A.top[x] - Math.max(...over.map((r) => r.ob))
      if (g < gap) { gap = g; gx = x; gy = c.place.art === 'above' ? A.bottom[x] : A.top[x] - g }
    }
    const P = { l: Math.min(A.l, U.l), r: Math.max(A.r, U.r), t: Math.min(A.t, U.t), b: Math.max(A.b, U.b) }
    const margins = { l: P.l, r: W - P.r, t: P.t, b: H - P.b }
    const fill = ((P.r - P.l) * (P.b - P.t)) / ((W - 2 * c.margin) * (H - 2 * c.margin))
    let image: string | undefined
    if (wantImages) {
      const X = W + 16
      const sheet = document.createElement('canvas'); sheet.width = 2 * W + 16; sheet.height = H
      const s = sheet.getContext('2d')!
      s.fillStyle = '#777'; s.fillRect(0, 0, sheet.width, H)
      const poster = await load(c.poster)
      s.drawImage(poster, 0, 0, W, H); s.drawImage(poster, X, 0, W, H)
      s.fillStyle = 'rgba(239,230,216,0.78)'; s.fillRect(X, 0, W, H)
      s.strokeStyle = 'rgba(17,17,17,0.55)'; s.lineWidth = 1; s.setLineDash([4, 5]); s.strokeRect(X + c.margin, c.margin, W - 2 * c.margin, H - 2 * c.margin); s.setLineDash([])
      s.lineWidth = 1.5; s.strokeStyle = '#e0245e'; s.strokeRect(X + A.l, A.t, A.r - A.l, A.b - A.t)
      s.strokeStyle = 'rgba(30,107,214,0.8)'; s.strokeRect(X + U.l, U.t, U.r - U.l, U.b - U.t)
      s.strokeStyle = s.fillStyle = Math.abs(gap - SECTION) <= 2 ? '#0a8a4a' : '#e0245e'; s.lineWidth = 3; s.font = 'bold 20px monospace'
      s.beginPath(); s.moveTo(X + gx, gy); s.lineTo(X + gx, gy + gap); s.stroke(); s.fillText(String(Math.round(gap)), X + gx + 8, gy + gap / 2 + 7)
      s.fillStyle = '#1e6bd6'; s.font = 'bold 18px monospace'
      s.fillText(String(margins.t), X + W / 2 + 20, Math.max(18, margins.t / 2 + 6)); s.fillText(String(margins.b), X + W / 2 + 20, H - Math.max(6, margins.b / 2 - 6))
      s.fillText(String(margins.l), X + 4, (P.t + P.b) / 2); s.fillText(String(margins.r), X + W - 44, (P.t + P.b) / 2)
      const lines = [`留白 上 ${margins.t} 下 ${margins.b} 左 ${margins.l} 右 ${margins.r}`, `整体占版心 ${(fill * 100).toFixed(0)}% · 图到字 ${Math.round(gap)} · 重叠 ${overlap}`]
      s.fillStyle = 'rgba(255,255,255,0.92)'; s.fillRect(X + W / 2 - 190, H / 2 - 34, 380, 68)
      s.fillStyle = '#111'; s.font = '17px monospace'
      lines.forEach((t, k) => s.fillText(t, X + W / 2 - 180, H / 2 - 8 + k * 27))
      image = sheet.toDataURL('image/jpeg', 0.88)
    }
    out.push({ id: c.id, gap, overlap, margins, fill, artShare: (A.b - A.t) / H, margin: c.margin, image })
  }
  return out
}, { cases, wantImages: !!outDir, SECTION: STEP.section })
await browser.close()

let [worstGap, worstMargin] = [0, 0]
for (const r of results) {
  const { l, r: right, t, b } = r.margins
  worstGap = Math.max(worstGap, Math.abs(r.gap - STEP.section))
  if (Math.abs(r.gap - STEP.section) > TOL) fail(`${r.id}: the art stands ${r.gap}px from the type, the step is ${STEP.section}`)
  if (r.overlap) fail(`${r.id}: ${r.overlap} pixels of the art and the type overlap`)
  const out = Math.max(r.margin - l, r.margin - right, r.margin - t, r.margin - b)
  worstMargin = Math.max(worstMargin, out)
  if (out > TOL) fail(`${r.id}: the pair leaves the type area by ${out}px (margins ${t}/${right}/${b}/${l})`)
  // The pair reaches the type area's edges: top and bottom, or both sides.
  const tall = t - r.margin <= TOL + 1 && b - r.margin <= TOL + 1
  const wide = l - r.margin <= TOL + 1 && right - r.margin <= TOL + 1
  if (!tall && !wide) fail(`${r.id}: the pair fills neither the height nor the width of the type area (margins ${t}/${right}/${b}/${l})`)
  if (r.artShare < PICTURE_MIN - 0.01) fail(`${r.id}: the art is ${(r.artShare * 100).toFixed(0)}% of the page's height`)
  if (outDir && r.image) { mkdirSync(outDir, { recursive: true }); writeFileSync(join(outDir, `${r.id}.jpg`), Buffer.from(r.image.split(',')[1], 'base64')) }
}
console.log(`${results.length} picture posters (page ${PAGE}px short side): worst gap miss ${worstGap}px, worst margin miss ${worstMargin}px, smallest fill ${(Math.min(...results.map((r) => r.fill)) * 100).toFixed(0)}%`)
if (!ok || !results.length) { console.log('verify:picture-posters FAILED'); process.exit(1) }
console.log('verify:picture-posters ok')
