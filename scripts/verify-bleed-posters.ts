// The title frame (docs/LAYOUT_OPTICAL.md, "Bleed"), measured on pixels: the title's first row starts on the
// margin line, on the paper's edge or one margin off the paper (the head of the page cuts it, never more than half of the row); every other line
// stands inside the type area; a long title's ink stands on both side margins, a stacked short title's column on
// the page's axis; the foot line stands on the bottom margin under the lockup's left ink edge.
// `--out <dir>` writes poster + overlay pairs.
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { findTool } from '../src/tools'
import { layoutQa } from '../src/tools/layout/layer'
import { CUT_MOST, TITLE_FRAMES, type TitleFrame, type TypePoster } from '../src/tools/layout/type'
import { abs, TOL, union } from '../src/tools/layout/type/common'
import { TypeDrawer, type TypeRun } from '../src/tools/layout/type/setter'
import { buildToolRequest } from '../src/tools/request'
import type { RatioId } from '../src/tools/ratios'
import { readToolAsset } from './toolAssets'

const outArg = process.argv.indexOf('--out')
const outDir = outArg > 0 ? process.argv[outArg + 1] : undefined
const CASES = [
  { id: 'city', palette: 'studio-white', title: '城市更新计划', subtitle: 'Urban Renewal', meta: '旧城改造提案展 · 12.20—01.18 · 南岸美术馆' },
  { id: 'herbarium', palette: 'paper-moss', title: '植物志', subtitle: 'Herbarium', meta: '第二卷 · 热带 · 03.08' },
  { id: 'night', palette: 'night-brass', title: '夜读', subtitle: 'Night Reading', meta: '每周五 · 21:00 · 第三夜' },
  { id: 'unseen', palette: 'ref-royal-white', title: '睡不着的城市', subtitle: 'Sleepless Cities', meta: '读书会 · 第三期 · 03.08' },
]
const RATIOS: RatioId[] = ['4:5', '1:1']
const M = 48
/** Room above the page on the measuring canvas, for the ink the head of the page cuts. */
const OVER = 240

const tool = findTool('contour')
if (!tool) throw new Error('no contour tool')
await tool.prepare?.(readToolAsset)

const svgOf = (runs: TypeRun[], W: number, H: number, dy = 0) => { const d = new TypeDrawer(); const body = runs.map((run) => d.draw({ ...run, outline: false }, '#000')).join(''); return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>${d.defsSvg()}</defs><g transform="translate(0 ${dy})">${body}</g></svg>` }
interface Case { id: string; top: number; stack: boolean; W: number; H: number; poster: string; head: string; title: string; rest: string; foot: string; lock: string }
const cases: Case[] = []
let ok = true
const fail = (message: string) => { console.log(`FAIL ${message}`); ok = false }
for (const item of CASES) for (const ratio of RATIOS) for (const frame of Object.keys(TITLE_FRAMES) as TitleFrame[]) {
  const parameters = { 'layout.mode': 'avoid', 'layout.solver': 'interlock', 'layout.titleFrame': frame, 'palette.preset': item.palette }
  const inputs = { 'layout.title': item.title, 'layout.subtitle': item.subtitle, 'layout.body': '', 'layout.meta': item.meta }
  await tool.prepareFor?.(parameters, readToolAsset, inputs)
  let seen: { k: number; poster: TypePoster } | undefined
  layoutQa.type = (qa) => { seen = qa }
  const output = tool.run(buildToolRequest(tool, { seed: 1, ratio, inputs, parameters }))
  layoutQa.type = undefined
  const id = `frame-${item.id}-${ratio.replace(':', 'x')}-${frame}`
  if (!seen) { fail(`${id}: no type poster`); continue }
  const runs = seen.poster.layout.runs
  if (!seen.poster.layout.sig.includes('|frame')) { fail(`${id}: the poster is not a title frame (${seen.poster.layout.sig})`); continue }
  if (seen.poster.error > TOL / 2) fail(`${id}: a relation misses by ${seen.poster.error.toFixed(1)} px`)
  if (output.stats.layoutMissingGlyphs) fail(`${id}: ${output.stats.layoutMissingGlyphs} characters have no glyph`)
  const [W, H] = [Math.round(output.width / seen.k), Math.round(output.height / seen.k)]
  const lock = runs.filter((run) => run.group !== 'foot')
  const top = union(lock.map(abs)).t
  const head = lock.filter((run) => abs(run).t <= top + TOL)
  cases.push({
    id, top: TITLE_FRAMES[frame] * M, stack: seen.poster.layout.sig.includes('|stack'), W, H,
    poster: output.svg.replace(/^\s*<svg ([^>]*?)width="\d+" height="\d+"/, `<svg $1width="${W}" height="${H}"`),
    head: svgOf(head, W, H + OVER, OVER),
    title: svgOf(lock.filter((run) => run.role === 'title'), W, H + OVER, OVER),
    rest: svgOf(runs.filter((run) => run.role !== 'title'), W, H + OVER, OVER),
    foot: svgOf(runs.filter((run) => run.group === 'foot'), W, H + OVER, OVER),
    lock: svgOf(lock, W, H + OVER, OVER),
  })
}

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})
const tab = await browser.newPage()
await tab.addInitScript('globalThis.__name = (f) => f')
await tab.goto('about:blank')
const results = await tab.evaluate(async ({ cases, wantImages, OVER, M }) => {
  const load = (svg: string) => new Promise<HTMLImageElement>((done, failed) => { const im = new Image(); im.onload = () => done(im); im.onerror = failed; im.src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}` })
  const out = []
  for (const c of cases) {
    const [W, H] = [c.W, c.H + OVER]
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H
    const cx = cv.getContext('2d', { willReadFrequently: true })!
    // The ink box of a layer, in page px (y 0 is the head of the page); undefined for an empty layer.
    const box = async (svg: string) => {
      cx.clearRect(0, 0, W, H); cx.drawImage(await load(svg), 0, 0, W, H)
      const d = cx.getImageData(0, 0, W, H).data
      let [l, r, t, b] = [1e9, -1, 1e9, -1]
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (d[(y * W + x) * 4 + 3] < 128) continue; if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y }
      return r < 0 ? undefined : { l, r: r + 1, t: t - OVER, b: b + 1 - OVER }
    }
    const [head, title, rest, foot, lock] = [await box(c.head), await box(c.title), await box(c.rest), await box(c.foot), await box(c.lock)]
    let image = ''
    if (wantImages && lock) {
      const pair = document.createElement('canvas'); pair.width = 2 * W + 16; pair.height = c.H
      const px = pair.getContext('2d')!
      px.fillStyle = '#888'; px.fillRect(0, 0, pair.width, c.H)
      px.drawImage(await load(c.poster), 0, 0, W, c.H)
      px.globalAlpha = 0.35; px.drawImage(await load(c.poster), W + 16, 0, W, c.H); px.globalAlpha = 1
      px.save(); px.translate(W + 16, 0)
      px.strokeStyle = '#0a84ff'; px.lineWidth = 1; px.setLineDash([6, 4]); px.strokeRect(M + 0.5, M + 0.5, W - 2 * M - 1, c.H - 2 * M - 1); px.setLineDash([])
      if (head && head.t < 0) { px.fillStyle = 'rgba(230,40,120,0.5)'; px.fillRect(head.l, 0, head.r - head.l, 6) }
      px.strokeStyle = '#e62878'; px.strokeRect(lock.l + 0.5, Math.max(0, lock.t) + 0.5, lock.r - lock.l - 1, lock.b - Math.max(0, lock.t) - 1)
      const gap = foot ? foot.t - lock.b : c.H - M - lock.b
      px.fillStyle = 'rgba(10,132,255,0.12)'; px.fillRect(lock.l, lock.b, lock.r - lock.l, gap)
      px.fillStyle = '#e62878'; px.font = '13px monospace'
      const lines = [`first row ${head ? head.b - head.t : 0} px high, the head cuts ${head ? Math.max(0, -head.t) : 0} px (${head ? Math.round((Math.max(0, -head.t) / (head.b - head.t)) * 100) : 0}%)`, `lockup L ${lock.l} R ${W - lock.r}, ends at ${Math.round((lock.b / c.H) * 100)}% of the page`, `empty between the lockup and the foot line: ${gap} px (${Math.round((gap / c.H) * 100)}% of the page)`]
      lines.forEach((line, i) => px.fillText(line, M, lock.b + 24 + i * 18))
      px.restore()
      image = pair.toDataURL('image/jpeg', 0.88)
    }
    out.push({ id: c.id, head, title, rest, foot, lock, image })
  }
  return out
}, { cases, wantImages: Boolean(outDir), OVER, M })
await browser.close()

if (outDir) mkdirSync(outDir, { recursive: true })
for (const r of results) {
  const c = cases.find((x) => x.id === r.id)!
  const { head, title, rest, foot, lock } = r
  if (!head || !title || !lock) { fail(`${r.id}: no title ink`); continue }
  if (Math.abs(head.t - c.top) > TOL) fail(`${r.id}: the first row's ink starts at ${head.t}, not ${c.top}`)
  if (-head.t > CUT_MOST * (head.b - head.t) + TOL) fail(`${r.id}: the head of the page cuts ${-head.t} px of a row ${head.b - head.t} px high`)
  if (title.t < head.t - TOL) fail(`${r.id}: title ink above the first row`)
  if (rest && (rest.t < M - TOL || rest.l < M - TOL || rest.r > c.W - M + TOL || rest.b > c.H - M + TOL)) fail(`${r.id}: a line that is not title leaves the type area (L ${rest.l} R ${c.W - rest.r} T ${rest.t} B ${c.H - rest.b})`)
  if (c.stack ? Math.abs(lock.l - (c.W - lock.r)) > TOL || lock.l < M - TOL : Math.abs(lock.l - M) > TOL || Math.abs(c.W - M - lock.r) > TOL) fail(`${r.id}: the lockup's ink stands L ${lock.l} R ${c.W - lock.r}, not on ${c.stack ? 'the axis' : 'the margins'}`)
  if (foot && (Math.abs(c.H - M - foot.b) > TOL || Math.abs(foot.l - lock.l) > TOL)) fail(`${r.id}: the foot line stands ${c.H - foot.b} from the foot and ${foot.l - lock.l} off the lockup's left edge`)
  if (foot && foot.t - lock.b < 48 - TOL) fail(`${r.id}: the foot line is ${foot.t - lock.b} px under the lockup`)
  const gap = foot ? foot.t - lock.b : c.H - M - lock.b
  console.log(`${r.id}:${c.stack ? ' stacked,' : ''} first row ${head.b - head.t} px, cut ${Math.max(0, -head.t)} px, lockup L ${lock.l} R ${c.W - lock.r}, ends at ${Math.round((lock.b / c.H) * 100)}%, empty to the foot line ${gap} px (${Math.round((gap / c.H) * 100)}%)`)
  if (outDir && r.image) writeFileSync(join(outDir, `${r.id}.jpg`), Buffer.from(r.image.split(',')[1], 'base64'))
}
if (!ok || !results.length) { console.log('verify:bleed-posters FAILED'); process.exit(1) }
console.log('verify:bleed-posters ok')
