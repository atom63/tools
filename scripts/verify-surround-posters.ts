// Surround (docs/LAYOUT_OPTICAL.md, "Surround"), measured on pixels: the title's ink is on the top and left
// margins; the foot line's on the bottom and right margins; the vertical small line's on the left margin and the
// turned Latin line's on the right margin, both starting at the picture's top and no longer than the picture;
// the blocks of short lines are on the top and right margins (flush right) and on the bottom and left margins
// (flush left), their lines a tight step apart; the picture is a section step or more from every run, on the
// axis of the room between the side lines by its optical centre, and keeps PICTURE_MIN of the page's height; no
// run carries tracking; no pixel of type and picture overlaps. `--out <dir>` writes poster + overlay pairs.
// Half surround ("Half surround"): the picture's ink is on the top and right margins; the title's on the bottom and left margins with the Latin name above it on the left margin; the notes
// are on the top and left margins; the foot is on the bottom and right margins with the credits a group step
// above it, flush right; the picture is a section step or more from every run.
// On the edge ("On the edge"): the picture's ink is on the bottom and right margins and at least EDGE_PICTURE_MIN of the page's height; the title's is on the top and left margins with the Latin name an item
// step under it; the foot line's on the top and right margins; the notes' on the bottom and left margins; no type
// enters the middle cell. Diagonal ("Diagonal"): the picture's ink is on the top and left margins; the title's on the bottom and right margins with the Latin name above it, flush right;
// the foot line's on the top and right margins; the notes' on the bottom and left margins. Curve ("Curve"): the
// title's ink is on the top and left margins with the Latin name an item step under it; the picture's is on the
// right margin; the notes
// are on the left margin a section step over the foot line, which is on the bottom and right margins.
// In all of them the section step is measured from the picture's ink, and the picture looks no larger than `OPTICAL`.
// `--cases <file>` reads other cases; with `--out`, `<id>-blocks.jpg` shows the page with
// the picture as a grey block.
import { chromium } from 'playwright'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { findTool } from '../src/tools'
import { loadAllSampleImages } from '../src/tools/image/store'
import { layoutQa } from '../src/tools/layout/layer'
import type { ArtInk, PictureType } from '../src/tools/layout/type'
import { STEP, TOL } from '../src/tools/layout/type/common'
import { EDGE_CELL, EDGE_PICTURE_MIN, OPTICAL, PICTURE_MIN } from '../src/tools/layout/type/picture'
import { TypeDrawer } from '../src/tools/layout/type/setter'
import { buildToolRequest } from '../src/tools/request'
import type { RatioId } from '../src/tools/ratios'
import { readToolAsset } from './toolAssets'

const outArg = process.argv.indexOf('--out')
const outDir = outArg > 0 ? process.argv[outArg + 1] : undefined
const casesArg = process.argv.indexOf('--cases')
const OWN = [
  { sample: 'table-lamp', palette: 'ref-black-white', title: '山城有光', subtitle: 'Light in the Hill City', meta: '个展 · 03.08—04.12 · 南岸旧仓库', body: '七盏灯 · 一间暗房 · 每晚六点亮 · 策展 周一 · 灯光 何以安' },
  { sample: 'chair', palette: 'studio-white', title: '坐下', subtitle: 'Sit Down', meta: '家具展 · 12.20—01.18 · 南岸美术馆', body: '四十把椅子 · 都可以坐' },
  { sample: 'monstera', palette: 'paper-moss', title: '热带植物志', subtitle: 'Herbarium', meta: '第二卷 · 03.08 · 温室二层', body: '' },
  { sample: 'moka-pot', palette: 'night-brass', title: '早晨', subtitle: 'Morning Brew', meta: '器物 03 · 2026.12.20 · 北仓 3 号库', body: '一壶两杯 · 水开就关火 · 不加糖 · 摄影 林又 · 文字 陈拾 · 设计 何以安' },
]
const CASES: typeof OWN = casesArg > 0 ? JSON.parse(readFileSync(process.argv[casesArg + 1], 'utf8')) : OWN
const RATIOS: RatioId[] = ['4:5', '3:4', '1:1', '9:16']
const PLACES = { on: 'within', half: 'corner', edge: 'edge', diagonal: 'diagonal', curve: 'curve' } as const
const NAMES = { on: 'surround', half: 'half', edge: 'edge', diagonal: 'diagonal', curve: 'curve' } as const

const tool = findTool('subject-mask')
if (!tool) throw new Error('no subject-mask tool')
await tool.prepare?.(readToolAsset)
await loadAllSampleImages(readToolAsset)
const preset = tool.presets.find((p) => p.id === 'cutout')

interface Case { mode: 'on' | 'half' | 'edge' | 'diagonal' | 'curve'; id: string; width: number; height: number; margin: number; poster: string; art: string; runs: { svg: string; role: string; group: string }[] }
const cases: Case[] = []
let ok = true
const fail = (message: string) => { console.log(`FAIL ${message}`); ok = false }
for (const mode of ['on', 'half', 'edge', 'diagonal', 'curve'] as const) for (const item of CASES) for (const ratio of RATIOS) {
  const parameters = { ...preset?.parameters, 'layout.mode': 'avoid', 'layout.solver': 'picture', 'layout.surround': mode, 'palette.preset': item.palette }
  const inputs = { ...preset?.inputs, subject: `sample:${item.sample}`, 'layout.title': item.title, 'layout.subtitle': item.subtitle, 'layout.body': item.body, 'layout.meta': item.meta }
  await tool.prepareFor?.(parameters, readToolAsset, inputs)
  let seen: { k: number; picture: PictureType; ink: ArtInk; fine: boolean; artSvg: string } | undefined
  layoutQa.picture = (qa) => { seen = qa }
  const output = tool.run(buildToolRequest(tool, { seed: 1, ratio, inputs, parameters }))
  layoutQa.picture = undefined
  const id = `${NAMES[mode]}-${item.sample}-${ratio.replace(':', 'x')}`
  if (!seen || seen.picture.poster.place.art !== PLACES[mode]) { fail(`${id}: no surround poster (layoutSolver ${output.stats.layoutSolver})`); continue }
  if (output.stats.layoutMissingGlyphs) fail(`${id}: ${output.stats.layoutMissingGlyphs} characters have no glyph`)
  const { poster } = seen.picture
  const tracked = poster.runs.filter((run) => run.tracking)
  if (tracked.length) fail(`${id}: ${tracked.length} runs carry tracking`)
  const [width, height] = [Math.round(output.width / seen.k), Math.round(output.height / seen.k)]
  const page = (body: string, defs: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs>${defs}</defs>${body}</svg>`
  cases.push({
    mode, id, width, height, margin: poster.margin,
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
      // From the picture's own ink, not its box: type may stand in the empty room of the silhouette.
      let near = 1e9
      for (let y = art.t; y < art.b; y++) { const dy = Math.max(k.t - y - 1, y - k.b, 0); if (dy >= near) continue; for (let x = art.l; x < art.r; x++) if (art.on[y * W + x]) near = Math.min(near, Math.max(dy, k.l - x - 1, x - k.r)) }
      runs.push({ l: k.l, r: k.r, t: k.t, b: k.b, near, role: run.role, group: run.group })
    }
    const A = { l: art.l, r: art.r, t: art.t, b: art.b, cx: art.cx, cy: art.cy, n: art.n }
    let image = ''
    let blocks = ''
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
      px.fillStyle = '#e62878'; px.beginPath(); px.arc(((A.l + A.r) / 2 + A.cx) / 2, (A.t + A.b) / 2, 5, 0, 7); px.fill()
      px.font = '13px monospace'
      const near = Math.min(...runs.map((r) => Math.max(A.t - r.b, r.t - A.b, A.l - r.r, r.l - A.r)))
      px.fillText(`picture ${A.r - A.l} x ${A.b - A.t} px (${((A.b - A.t) / H * 100).toFixed(0)}% of the height), nearest type ${near} px`, A.l, A.b + 18)
      px.restore()
      image = pair.toDataURL('image/jpeg', 0.88)
      const flat = document.createElement('canvas'); flat.width = W; flat.height = H
      const fx = flat.getContext('2d')!
      fx.fillStyle = '#f4f3ef'; fx.fillRect(0, 0, W, H)
      fx.fillStyle = '#bcbab4'; fx.fillRect(A.l, A.t, A.r - A.l, A.b - A.t)
      for (const run of c.runs) fx.drawImage(await load(run.svg), 0, 0, W, H)
      blocks = flat.toDataURL('image/jpeg', 0.9)
    }
    out.push({ id: c.id, art: A, runs, overlap, image, blocks })
  }
  return out
}, { cases, wantImages: Boolean(outDir) })
await browser.close()

if (outDir) mkdirSync(outDir, { recursive: true })
for (const r of results) {
  const c = cases.find((x) => x.id === r.id)!
  const [W, H, M] = [c.width, c.height, c.margin]
  const A = r.art
  // How large the picture looks (`opticalSize`), as a share of the type area.
  const looks = Math.sqrt(Math.sqrt((A.r - A.l) * (A.b - A.t) * A.n)) / Math.sqrt((W - 2 * M) * (H - 2 * M))
  if (looks > OPTICAL[c.mode] + 0.015) fail(`${r.id}: the picture looks ${looks.toFixed(2)} of the type area large, over ${OPTICAL[c.mode]}`)
  const of = (group: string) => r.runs.filter((run) => run.group === group)
  const on = (what: string, got: number, want: number) => { if (Math.abs(got - want) > TOL) fail(`${r.id}: ${what} is ${got - want} px off its line`) }
  /** The picture's optical centre is within a tenth of the room of its middle, or the picture is against its end. */
  const middle = (what: string, from: number, to: number, start: number, end: number, mass: number) => {
    const off = ((start + end) / 2 + mass) / 2 - (from + to) / 2
    if (Math.abs(off) > 0.1 * (to - from) + TOL && start > from + TOL && end < to - TOL) fail(`${r.id}: the picture's optical centre is ${off.toFixed(0)} px off the middle, ${what}`)
  }
  if (outDir && r.blocks) writeFileSync(join(outDir, `${r.id}-blocks.jpg`), Buffer.from(r.blocks.split(',')[1], 'base64'))
  if (c.mode === 'curve') {
    const [title, latin, foot, notes] = [of('title')[0], of('latin')[0], of('foot')[0], of('notes')]
    if (!title || !latin || !foot || !notes.length) { fail(`${r.id}: a block is empty`); continue }
    on('the title\'s top', title.t, M); on('the title\'s left', title.l, M)
    on('the Latin name\'s left', latin.l, M); on('the Latin name under the title', latin.t - title.b, STEP.item)
    on('the foot line\'s bottom', foot.b, H - M); on('the foot line\'s right', foot.r, W - M)
    for (const k of notes) on('a note\'s left', k.l, M)
    const rows = [...notes].sort((p, q) => p.t - q.t)
    for (let i = 1; i < rows.length; i += 1) on('the gap between notes', rows[i].t - rows[i - 1].b, STEP.tight)
    on('the notes over the foot line', foot.t - rows[rows.length - 1].b, STEP.section)
    on('the picture\'s right', A.r, W - M)
    middle('up or down', M, H - M, A.t, A.b, A.cy)
    const near = Math.min(...r.runs.map((k) => k.near))
    if (near < STEP.section - TOL) fail(`${r.id}: the picture is ${near} px from the type`)
    if (A.b - A.t < PICTURE_MIN * H - TOL) fail(`${r.id}: the picture is ${(((A.b - A.t) / H) * 100).toFixed(0)}% of the height`)
    if (r.overlap) fail(`${r.id}: ${r.overlap} px of type and picture overlap`)
    console.log(`${r.id}: title ${title.r - title.l} x ${title.b - title.t} px, picture ${A.r - A.l} x ${A.b - A.t} px (${(((A.b - A.t) / H) * 100).toFixed(0)}% of the height), ${A.t - Math.max(title.b, latin.b)} px under the title block, ${rows[0].t - A.b} px over the notes, ${notes.length} notes`)
    if (outDir && r.image) writeFileSync(join(outDir, `${r.id}.jpg`), Buffer.from(r.image.split(',')[1], 'base64'))
    continue
  }
  if (c.mode === 'diagonal') {
    const [title, latin, foot, notes] = [of('title')[0], of('latin')[0], of('foot')[0], of('notes')]
    if (!title || !latin || !foot || !notes.length) { fail(`${r.id}: a corner is empty`); continue }
    on('the title\'s bottom', title.b, H - M); on('the title\'s right', title.r, W - M)
    on('the Latin name\'s right', latin.r, W - M)
    if (title.t - latin.b < 0 || title.t - latin.b > STEP.item + TOL) fail(`${r.id}: the Latin name is ${title.t - latin.b} px above the title`)
    on('the foot line\'s top', foot.t, M); on('the foot line\'s right', foot.r, W - M)
    on('the notes\' bottom', Math.max(...notes.map((k) => k.b)), H - M)
    for (const k of notes) on('a note\'s left', k.l, M)
    const rows = [...notes].sort((p, q) => p.t - q.t)
    for (let i = 1; i < rows.length; i += 1) on('the gap between notes', rows[i].t - rows[i - 1].b, STEP.tight)
    if (Math.min(title.l, latin.l) - Math.max(...notes.map((k) => k.r)) < STEP.section - TOL) fail(`${r.id}: the notes touch the title`)
    on('the picture\'s top', A.t, M); on('the picture\'s left', A.l, M)
    if (A.b - A.t < PICTURE_MIN * H - TOL) fail(`${r.id}: the picture is ${(((A.b - A.t) / H) * 100).toFixed(0)}% of the height`)
    const near = Math.min(...r.runs.map((k) => k.near))
    if (near < STEP.section - TOL) fail(`${r.id}: the picture is ${near} px from the type`)
    if (r.overlap) fail(`${r.id}: ${r.overlap} px of type and picture overlap`)
    console.log(`${r.id}: title ${title.r - title.l} x ${title.b - title.t} px, picture ${A.r - A.l} x ${A.b - A.t} px (${(((A.b - A.t) / H) * 100).toFixed(0)}% of the height), nearest type ${near} px, ${notes.length} notes`)
    if (outDir && r.image) writeFileSync(join(outDir, `${r.id}.jpg`), Buffer.from(r.image.split(',')[1], 'base64'))
    continue
  }
  if (c.mode === 'edge') {
    const [title, latin, foot, notes] = [of('title')[0], of('latin')[0], of('foot')[0], of('notes')]
    if (!title || !latin || !foot || !notes.length) { fail(`${r.id}: a corner is empty`); continue }
    on('the title\'s top', title.t, M); on('the title\'s left', title.l, M)
    on('the Latin name\'s left', latin.l, M); on('the Latin name under the title', latin.t - title.b, STEP.item)
    on('the foot line\'s top', foot.t, M); on('the foot line\'s right', foot.r, W - M)
    if (foot.l - Math.max(title.r, latin.r) < STEP.section - TOL) fail(`${r.id}: the foot line is ${foot.l - Math.max(title.r, latin.r)} px from the title`)
    on('the notes\' bottom', Math.max(...notes.map((k) => k.b)), H - M)
    for (const k of notes) on('a note\'s left', k.l, M)
    const rows = [...notes].sort((p, q) => p.t - q.t)
    for (let i = 1; i < rows.length; i += 1) on('the gap between notes', rows[i].t - rows[i - 1].b, STEP.tight)
    on('the picture\'s bottom', A.b, H - M); on('the picture\'s right', A.r, W - M)
    const cell = { w: EDGE_CELL * (W - 2 * M), h: EDGE_CELL * (H - 2 * M) }
    if (A.b - A.t < EDGE_PICTURE_MIN * H - TOL) fail(`${r.id}: the picture is ${(((A.b - A.t) / H) * 100).toFixed(0)}% of the height, not the main visual`)
    const mid = { l: M + cell.w, r: W - M - cell.w, t: M + cell.h, b: H - M - cell.h }
    for (const k of r.runs) if (k.l < mid.r - TOL && k.r > mid.l + TOL && k.t < mid.b - TOL && k.b > mid.t + TOL) fail(`${r.id}: type in the middle cell`)
    const near = Math.min(...r.runs.map((k) => k.near))
    if (near < STEP.section - TOL) fail(`${r.id}: the picture is ${near} px from the type`)
    if (r.overlap) fail(`${r.id}: ${r.overlap} px of type and picture overlap`)
    console.log(`${r.id}: title ${title.r - title.l} x ${title.b - title.t} px, picture ${A.r - A.l} x ${A.b - A.t} px (${(((A.b - A.t) / H) * 100).toFixed(0)}% of the height), nearest type ${near} px, ${notes.length} notes`)
    if (outDir && r.image) writeFileSync(join(outDir, `${r.id}.jpg`), Buffer.from(r.image.split(',')[1], 'base64'))
    continue
  }
  if (c.mode === 'half') {
    const [title, latin, foot, notes, credits] = [of('title')[0], of('latin')[0], of('foot')[0], of('notes'), of('credits')]
    if (!title || !latin || !foot || !notes.length) { fail(`${r.id}: a part of the L is empty`); continue }
    on('the title\'s bottom', title.b, H - M); on('the title\'s left', title.l, M)
    on('the Latin name\'s left', latin.l, M)
    if (title.t - latin.b < 0 || title.t - latin.b > STEP.item + TOL) fail(`${r.id}: the Latin name is ${title.t - latin.b} px above the title`)
    on('the foot\'s bottom', foot.b, H - M); on('the foot\'s right', foot.r, W - M)
    on('the notes\' top', Math.min(...notes.map((k) => k.t)), M)
    for (const k of notes) on('a note\'s left', k.l, M)
    for (const k of credits) on('a credit\'s right', k.r, W - M)
    for (const set of [notes, credits]) {
      const rows = [...set].sort((p, q) => p.t - q.t)
      for (let i = 1; i < rows.length; i += 1) on('the gap between short lines', rows[i].t - rows[i - 1].b, STEP.tight)
    }
    if (credits.length) on('the credits above the foot', foot.t - Math.max(...credits.map((k) => k.b)), STEP.group)
    on('the picture\'s top', A.t, M); on('the picture\'s right', A.r, W - M)
    const near = Math.min(...r.runs.map((k) => k.near))
    if (near < STEP.section - TOL) fail(`${r.id}: the picture is ${near} px from the type`)
    if (A.b - A.t < PICTURE_MIN * H - TOL) fail(`${r.id}: the picture is ${(((A.b - A.t) / H) * 100).toFixed(0)}% of the height`)
    if (r.overlap) fail(`${r.id}: ${r.overlap} px of type and picture overlap`)
    console.log(`${r.id}: title ${title.r - title.l} x ${title.b - title.t} px (${(((title.r - title.l) / (W - 2 * M)) * 100).toFixed(0)}% of the type area), Latin ${latin.r - latin.l} px wide, picture ${A.r - A.l} x ${A.b - A.t} px (${(((A.b - A.t) / H) * 100).toFixed(0)}% of the height, ${(((A.r - A.l) / (W - 2 * M)) * 100).toFixed(0)}% of the type area wide), nearest type ${near} px`)
    if (outDir && r.image) writeFileSync(join(outDir, `${r.id}.jpg`), Buffer.from(r.image.split(',')[1], 'base64'))
    continue
  }
  const [title, foot, side, turned] = [of('title')[0], of('foot')[0], of('side')[0], of('turn')[0]]
  if (!title || !foot || !side || !turned) { fail(`${r.id}: a side is empty`); continue }
  on('the title\'s top', title.t, M); on('the title\'s left', title.l, M)
  on('the foot\'s bottom', foot.b, H - M); on('the foot\'s right', foot.r, W - M)
  on('the vertical line\'s left', side.l, M); on('the turned line\'s right', turned.r, W - M)
  on('the vertical line\'s top', side.t, A.t); on('the turned line\'s top', turned.t, A.t)
  if (side.b > A.b + TOL || turned.b > A.b + TOL) fail(`${r.id}: a side line is longer than the picture`)
  for (const [group, head] of [['notes', true], ['credits', false]] as const) {
    const set = of(group)
    if (!set.length) continue
    on(`the ${group} block's ${head ? 'top' : 'bottom'}`, head ? Math.min(...set.map((k) => k.t)) : Math.max(...set.map((k) => k.b)), head ? M : H - M)
    for (const k of set) on(`a ${group} line's edge`, head ? k.r : k.l, head ? W - M : M)
    const rows = [...set].sort((p, q) => p.t - q.t)
    for (let i = 1; i < rows.length; i += 1) on(`the gap between ${group} lines`, rows[i].t - rows[i - 1].b, STEP.tight)
    const box = { l: Math.min(...set.map((k) => k.l)), r: Math.max(...set.map((k) => k.r)) }
    if (head ? box.l - title.r < STEP.section - TOL : foot.l - box.r < STEP.section - TOL) fail(`${r.id}: the ${group} block is ${head ? box.l - title.r : foot.l - box.r} px from the ${head ? 'title' : 'foot'}`)
  }
  const near = Math.min(...r.runs.map((k) => k.near))
  if (near < STEP.section - TOL) fail(`${r.id}: the picture is ${near} px from the type`)
  if (A.b - A.t < PICTURE_MIN * H - TOL) fail(`${r.id}: the picture is ${(((A.b - A.t) / H) * 100).toFixed(0)}% of the height`)
  middle('left or right', M, W - M, A.l, A.r, A.cx)
  const band = { t: Math.max(title.b, ...of('notes').map((k) => k.b)) + STEP.section, b: Math.min(foot.t, ...of('credits').map((k) => k.t)) - STEP.section }
  if (A.t < band.t - TOL || A.b > band.b + TOL) fail(`${r.id}: the picture is not between the title and the foot`)
  middle('up or down', band.t, band.b, A.t, A.b, A.cy)
  if (r.overlap) fail(`${r.id}: ${r.overlap} px of type and picture overlap`)
  console.log(`${r.id}: title ${title.r - title.l} x ${title.b - title.t} px (${(((title.r - title.l) / (W - 2 * M)) * 100).toFixed(0)}% of the type area), picture ${A.r - A.l} x ${A.b - A.t} px (${(((A.b - A.t) / H) * 100).toFixed(0)}% of the height), nearest type ${near} px, turned line ${turned.r - turned.l} x ${turned.b - turned.t} px, notes ${of('notes').length} + credits ${of('credits').length} lines`)
  if (outDir && r.image) writeFileSync(join(outDir, `${r.id}.jpg`), Buffer.from(r.image.split(',')[1], 'base64'))
}
if (!ok || !results.length) { console.log('verify:surround-posters FAILED'); process.exit(1) }
console.log('verify:surround-posters ok')
