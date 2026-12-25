// Four corners (docs/LAYOUT_OPTICAL.md, "Four corners"), measured on pixels: each of the four title characters has
// its two outer ink edges on the margin lines of its corner; the four are one size; the picture's own ink, not
// its box, is a section step or more from every run; it stands inside the type area, looks no larger than
// OPTICAL.corners, has its optical centre within a tenth of the type area of the page's middle, and keeps
// PICTURE_MIN of the page's height; the small lines stand on the top and bottom
// margins, on the axis, a section step from the characters; no pixel of type and picture overlaps.
// `--out <dir>` writes poster + overlay pairs.
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { findTool } from '../src/tools'
import { loadAllSampleImages } from '../src/tools/image/store'
import { layoutQa } from '../src/tools/layout/layer'
import type { ArtInk, PictureType } from '../src/tools/layout/type'
import { STEP, TOL } from '../src/tools/layout/type/common'
import { OPTICAL, PICTURE_MIN } from '../src/tools/layout/type/picture'
import { TypeDrawer } from '../src/tools/layout/type/setter'
import { buildToolRequest } from '../src/tools/request'
import type { RatioId } from '../src/tools/ratios'
import { readToolAsset } from './toolAssets'

const outArg = process.argv.indexOf('--out')
const outDir = outArg > 0 ? process.argv[outArg + 1] : undefined
const CASES = [
  { sample: 'table-lamp', palette: 'ref-black-white', title: '山城有光', subtitle: 'Light in the Hill City', meta: '个展 · 03.08—04.12' },
  { sample: 'chair', palette: 'studio-white', title: '城市更新', subtitle: 'Urban Renewal', meta: '南岸美术馆 · 12.20—01.18' },
  { sample: 'monstera', palette: 'paper-moss', title: '热带植物', subtitle: 'Herbarium', meta: '第二卷 · 03.08' },
  { sample: 'moka-pot', palette: 'night-brass', title: '早晨咖啡', subtitle: 'Morning Brew', meta: '器物 03 · 2026.12.20' },
]
const RATIOS: RatioId[] = ['4:5', '1:1']

const tool = findTool('subject-mask')
if (!tool) throw new Error('no subject-mask tool')
await tool.prepare?.(readToolAsset)
await loadAllSampleImages(readToolAsset)
const preset = tool.presets.find((p) => p.id === 'cutout')

interface Case { id: string; width: number; height: number; margin: number; poster: string; art: string; runs: { svg: string; role: string; group: string }[] }
const cases: Case[] = []
let ok = true
const fail = (message: string) => { console.log(`FAIL ${message}`); ok = false }
for (const item of CASES) for (const ratio of RATIOS) {
  const parameters = { ...preset?.parameters, 'layout.mode': 'avoid', 'layout.solver': 'picture', 'layout.corners': 'on', 'palette.preset': item.palette }
  const inputs = { ...preset?.inputs, subject: `sample:${item.sample}`, 'layout.title': item.title, 'layout.subtitle': item.subtitle, 'layout.body': '', 'layout.meta': item.meta }
  await tool.prepareFor?.(parameters, readToolAsset, inputs)
  let seen: { k: number; picture: PictureType; ink: ArtInk; fine: boolean; artSvg: string } | undefined
  layoutQa.picture = (qa) => { seen = qa }
  const output = tool.run(buildToolRequest(tool, { seed: 1, ratio, inputs, parameters }))
  layoutQa.picture = undefined
  const id = `corners-${item.sample}-${ratio.replace(':', 'x')}`
  if (!seen || seen.picture.poster.place.art !== 'between') { fail(`${id}: no four-corner poster (layoutSolver ${output.stats.layoutSolver})`); continue }
  if (output.stats.layoutMissingGlyphs) fail(`${id}: ${output.stats.layoutMissingGlyphs} characters have no glyph`)
  const { poster } = seen.picture
  const title = poster.runs.filter((run) => run.role === 'title')
  if (title.length !== 4 || title.map((run) => run.text).join('') !== item.title) fail(`${id}: the title reads ${JSON.stringify(title.map((run) => run.text))}`)
  if (new Set(title.map((run) => run.size)).size !== 1) fail(`${id}: the title has ${new Set(title.map((run) => run.size)).size} sizes`)
  const [width, height] = [Math.round(output.width / seen.k), Math.round(output.height / seen.k)]
  const page = (body: string, defs: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs>${defs}</defs>${body}</svg>`
  cases.push({
    id, width, height, margin: poster.margin,
    poster: output.svg.replace(/^<svg ([^>]*?)width="\d+" height="\d+"/, `<svg $1width="${width}" height="${height}"`),
    art: page(`<g transform="scale(${(1 / seen.k).toFixed(6)})">${seen.artSvg}</g>`, ''),
    runs: poster.runs.map((run) => { const one = new TypeDrawer(); return { svg: page(one.draw(run, '#000'), one.defsSvg()), role: run.role, group: run.group ?? '' } }),
  })
}

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})
const tab = await browser.newPage()
await tab.addInitScript('globalThis.__name = (f) => f')
await tab.goto('about:blank')
const results = await tab.evaluate(async ({ cases, wantImages }) => {
  const load = (svg: string) => new Promise<HTMLImageElement>((done, failed) => { const im = new Image(); im.onload = () => done(im); im.onerror = failed; im.src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}` })
  const out = []
  for (const c of cases) {
    const [W, H, M] = [c.width, c.height, c.margin]
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H
    const cx = cv.getContext('2d', { willReadFrequently: true })!
    const scan = async (svg: string) => {
      cx.clearRect(0, 0, W, H); cx.drawImage(await load(svg), 0, 0, W, H)
      const d = cx.getImageData(0, 0, W, H).data
      const on = new Uint8Array(W * H)
      let [l, r, t, b, mx, my, n] = [1e9, -1, 1e9, -1, 0, 0, 0]
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (d[(y * W + x) * 4 + 3] < 128) continue; on[y * W + x] = 1; if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y; mx += x + 0.5; my += y + 0.5; n += 1 }
      return { l, r: r + 1, t, b: b + 1, cx: n ? mx / n : 0, cy: n ? my / n : 0, n, on }
    }
    const art = await scan(c.art)
    const runs = []
    let overlap = 0
    for (const run of c.runs) { const k = await scan(run.svg); for (let i = 0; i < k.on.length; i++) if (k.on[i] && art.on[i]) overlap += 1; 
      let near = 1e9
      for (let y = art.t; y < art.b; y++) { const dy = Math.max(k.t - y - 1, y - k.b, 0); if (dy >= near) continue; for (let x = art.l; x < art.r; x++) if (art.on[y * W + x]) near = Math.min(near, Math.max(dy, k.l - x - 1, x - k.r)) }
      runs.push({ l: k.l, r: k.r, t: k.t, b: k.b, near, role: run.role, group: run.group })
    }
    const A = { l: art.l, r: art.r, t: art.t, b: art.b, cx: art.cx, cy: art.cy, n: art.n }
    let image = ''
    if (wantImages) {
      const pair = document.createElement('canvas'); pair.width = 2 * W + 16; pair.height = H
      const px = pair.getContext('2d')!
      px.fillStyle = '#888'; px.fillRect(0, 0, pair.width, H)
      px.drawImage(await load(c.poster), 0, 0, W, H)
      px.globalAlpha = 0.35; px.drawImage(await load(c.poster), W + 16, 0, W, H); px.globalAlpha = 1
      px.save(); px.translate(W + 16, 0)
      px.strokeStyle = '#0a84ff'; px.lineWidth = 1; px.setLineDash([6, 4]); px.strokeRect(M + 0.5, M + 0.5, W - 2 * M - 1, H - 2 * M - 1)
      px.beginPath(); px.moveTo(W / 2 + 0.5, 0); px.lineTo(W / 2 + 0.5, H); px.stroke(); px.setLineDash([])
      px.strokeStyle = '#e62878'
      for (const r of runs) px.strokeRect(r.l + 0.5, r.t + 0.5, r.r - r.l - 1, r.b - r.t - 1)
      px.strokeRect(A.l + 0.5, A.t + 0.5, A.r - A.l - 1, A.b - A.t - 1)
      const title = runs.filter((r) => r.role === 'title')
      px.fillStyle = '#e62878'; px.beginPath(); px.arc(((A.l + A.r) / 2 + A.cx) / 2, (A.t + A.b) / 2, 5, 0, 7); px.fill()
      px.font = '13px monospace'
      const lines = [`characters ${title[0].r - title[0].l} x ${title[0].b - title[0].t} px; picture ${A.r - A.l} x ${A.b - A.t} px (${((A.b - A.t) / H * 100).toFixed(0)}% of the height)`, `picture's ink to the nearest type ${Math.min(...runs.map((k) => k.near))} px; optical centre ${(((A.l + A.r) / 2 + A.cx) / 2 - W / 2).toFixed(1)} px off the axis`]
      const mid = (title[0].b + title[2].t) / 2
      lines.forEach((text, i) => { px.fillStyle = 'rgba(136,136,136,0.8)'; px.fillRect(M + 4, mid - 30 + i * 18 + 16, 0, 0); px.fillStyle = '#e62878'; px.fillText(text, M + 8, H - M - 60 + i * 18 - (title[2].b - title[2].t)) })
      px.restore()
      image = pair.toDataURL('image/jpeg', 0.88)
    }
    out.push({ id: c.id, art: A, runs, overlap, image })
  }
  return out
}, { cases, wantImages: Boolean(outDir) })
await browser.close()

if (outDir) mkdirSync(outDir, { recursive: true })
for (const r of results) {
  const c = cases.find((x) => x.id === r.id)!
  const [W, H, M] = [c.width, c.height, c.margin]
  const title = r.runs.filter((run) => run.role === 'title')
  const A = r.art
  if (title.length !== 4) { fail(`${r.id}: ${title.length} title characters`); continue }
  const want = [[M, M], [W - M, M], [M, H - M], [W - M, H - M]]
  for (const [i, k] of title.entries()) {
    const [x, y] = [i % 2 === 0 ? k.l : k.r, i < 2 ? k.t : k.b]
    if (Math.abs(x - want[i][0]) > TOL || Math.abs(y - want[i][1]) > TOL) fail(`${r.id}: character ${i + 1} is ${x - want[i][0]}, ${y - want[i][1]} px off its corner`)
  }
  const near = Math.min(...r.runs.map((k) => k.near))
  if (near < STEP.section - TOL) fail(`${r.id}: the picture is ${near} px from the type`)
  const looks = Math.sqrt(Math.sqrt((A.r - A.l) * (A.b - A.t) * A.n)) / Math.sqrt((W - 2 * M) * (H - 2 * M))
  if (looks > OPTICAL.corners + 0.015) fail(`${r.id}: the picture looks ${looks.toFixed(2)} of the type area large, over ${OPTICAL.corners}`)
  if (A.l < M - TOL || A.r > W - M + TOL || A.t < M - TOL || A.b > H - M + TOL) fail(`${r.id}: the picture leaves the type area`)
  if (A.b - A.t < PICTURE_MIN * H - TOL) fail(`${r.id}: the picture is ${(((A.b - A.t) / H) * 100).toFixed(0)}% of the height`)
  const off = ((A.l + A.r) / 2 + A.cx) / 2 - W / 2
  if (Math.abs(off) > 0.1 * (W - 2 * M) + TOL) fail(`${r.id}: the picture's optical centre is ${off.toFixed(1)} px off the axis`)
  const down = ((A.t + A.b) / 2 + A.cy) / 2 - H / 2
  if (Math.abs(down) > 0.1 * (H - 2 * M) + TOL && A.t > M + TOL && A.b < H - M - TOL) fail(`${r.id}: the picture's optical centre is ${down.toFixed(1)} px off the page's middle`)
  if (r.overlap) fail(`${r.id}: ${r.overlap} px of type and picture overlap`)
  for (const k of r.runs.filter((run) => run.role !== 'title')) {
    const head = k.group === 'head'
    if (Math.abs((head ? k.t : k.b) - (head ? M : H - M)) > TOL) fail(`${r.id}: the ${k.group} line is ${head ? k.t - M : H - M - k.b} px off its margin`)
    if (Math.abs((k.l + k.r) / 2 - W / 2) > TOL) fail(`${r.id}: the ${k.group} line is ${((k.l + k.r) / 2 - W / 2).toFixed(1)} px off the axis`)
    const [left, right] = head ? [title[0], title[1]] : [title[2], title[3]]
    if (k.l - left.r < STEP.section - TOL || right.l - k.r < STEP.section - TOL) fail(`${r.id}: the ${k.group} line is ${k.l - left.r} and ${right.l - k.r} px from the characters`)
  }
  console.log(`${r.id}: characters ${title[0].r - title[0].l} x ${title[0].b - title[0].t} px (${(((title[0].r - title[0].l) / (W - 2 * M)) * 100).toFixed(0)}% of the type area), picture ${A.r - A.l} x ${A.b - A.t} px (${(((A.b - A.t) / H) * 100).toFixed(0)}% of the height), looks ${looks.toFixed(2)}, nearest type ${near} px, axis ${off.toFixed(1)}, small lines ${r.runs.length - 4}`)
  if (outDir && r.image) writeFileSync(join(outDir, `${r.id}.jpg`), Buffer.from(r.image.split(',')[1], 'base64'))
}
if (!ok || !results.length) { console.log('verify:corner-posters FAILED'); process.exit(1) }
console.log('verify:corner-posters ok')
