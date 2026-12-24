// A turned line (docs/LAYOUT_OPTICAL.md, "Rotation"), measured on pixels: the line's outer ink edge stands on the
// side margin and its ink top on the top margin; it is a quarter turn (taller than wide, as wide as small
// text is high); it keeps a section step from the lockup's ink; and the lockup is the type-only poster's own for
// the text it keeps, not moved. `--out <dir>` writes poster + overlay pairs.
import { chromium } from 'playwright'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { findTool } from '../src/tools'
import { layoutQa } from '../src/tools/layout/layer'
import { TURNS, TURN_TEXTS, turnedParts, typeLayouts, type TypePoster } from '../src/tools/layout/type'
import { TOL } from '../src/tools/layout/type/common'
import { TypeDrawer, type TypeRun } from '../src/tools/layout/type/setter'
import { typeText } from '../src/tools/layout/type/text'
import { buildToolRequest } from '../src/tools/request'
import type { RatioId } from '../src/tools/ratios'
import { readToolAsset } from './toolAssets'

const outArg = process.argv.indexOf('--out')
const outDir = outArg > 0 ? process.argv[outArg + 1] : undefined
// `--cases <file.json>` sets other copy (review sheets); the checks are the same.
const casesArg = process.argv.indexOf('--cases')
const OWN_CASES = [
  { id: 'city', palette: 'studio-white', title: '城市更新计划', subtitle: 'Urban Renewal', meta: '旧城改造提案展 · 12.20—01.18 · 南岸美术馆' },
  { id: 'herbarium', palette: 'paper-moss', title: '植物志', subtitle: 'Herbarium', meta: '第二卷 · 热带 · 03.08' },
  { id: 'night', palette: 'night-brass', title: '夜读', subtitle: 'Night Reading', meta: '每周五 · 21:00 · 第三夜' },
  { id: 'unseen', palette: 'ref-royal-white', title: '睡不着的城市', subtitle: 'Sleepless Cities', meta: '读书会 · 第三期 · 03.08' },
]
const CASES: typeof OWN_CASES = casesArg > 0 ? JSON.parse(readFileSync(process.argv[casesArg + 1], 'utf8')) : OWN_CASES
const RATIOS: RatioId[] = ['4:5', '1:1']
const M = 48
const SECTION = 48

const tool = findTool('contour')
if (!tool) throw new Error('no contour tool')
await tool.prepare?.(readToolAsset)

const svgOf = (runs: TypeRun[], W: number, H: number) => { const d = new TypeDrawer(); const body = runs.map((run) => d.draw({ ...run, outline: false }, '#000')).join(''); return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>${d.defsSvg()}</defs>${body}</svg>` }
interface Case { id: string; side: string; W: number; H: number; poster: string; line: string; lock: string; foot: string }
const cases: Case[] = []
let ok = true
const fail = (message: string) => { console.log(`FAIL ${message}`); ok = false }
for (const item of CASES) for (const ratio of RATIOS) for (const side of TURNS) for (const reads of TURN_TEXTS) {
  const parameters = { 'layout.mode': 'avoid', 'layout.solver': 'interlock', 'layout.turn': side, 'layout.turnText': reads, 'palette.preset': item.palette }
  const inputs = { 'layout.title': item.title, 'layout.subtitle': item.subtitle, 'layout.body': '', 'layout.meta': item.meta }
  await tool.prepareFor?.(parameters, readToolAsset, inputs)
  let seen: { k: number; poster: TypePoster } | undefined
  layoutQa.type = (qa) => { seen = qa }
  const output = tool.run(buildToolRequest(tool, { seed: 1, ratio, inputs, parameters }))
  layoutQa.type = undefined
  const id = `turn-${item.id}-${ratio.replace(':', 'x')}-${side}-${reads}`
  if (!seen) { fail(`${id}: no type poster`); continue }
  const runs = seen.poster.layout.runs
  const line = runs.filter((run) => run.group === 'turn')
  if (line.length !== 1) { fail(`${id}: ${line.length} turned lines (${seen.poster.layout.sig})`); continue }
  if (seen.poster.error > TOL / 2) fail(`${id}: a relation misses by ${seen.poster.error.toFixed(1)} px`)
  if (output.stats.layoutMissingGlyphs) fail(`${id}: ${output.stats.layoutMissingGlyphs} characters have no glyph`)
  // The lockup is one of the type-only poster's own for the kept text, run for run.
  const fields = { title: item.title, subtitle: item.subtitle, body: '', meta: item.meta }
  const { turned, kept, foot } = turnedParts(typeText(fields), reads)
  if (line[0].text !== turned.join('　')) fail(`${id}: the turned line reads "${line[0].text}"`)
  const flat = runs.filter((run) => run.group === 'foot')
  if (flat.length !== (foot.length ? 1 : 0) || (flat[0] && flat[0].text !== foot.join('　'))) fail(`${id}: the foot line reads ${JSON.stringify(flat.map((run) => run.text))}, not "${foot.join('　')}"`)
  const lock = runs.filter((run) => run.group !== 'turn' && run.group !== 'foot')
  const own = typeLayouts('interlock', { ...fields, meta: kept.join(' · ') }, ratio === '1:1' ? 1 : 0.8)
  if (!own.some((layout) => JSON.stringify(layout.runs) === JSON.stringify(lock))) fail(`${id}: the lockup is not one of the type-only poster's`)
  const [W, H] = [Math.round(output.width / seen.k), Math.round(output.height / seen.k)]
  cases.push({ id, side, W, H, poster: output.svg.replace(/^\s*<svg ([^>]*?)width="\d+" height="\d+"/, `<svg $1width="${W}" height="${H}"`), line: svgOf(line, W, H), lock: svgOf(lock, W, H), foot: flat.length ? svgOf(flat, W, H) : '' })
}

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})
const tab = await browser.newPage()
await tab.addInitScript('globalThis.__name = (f) => f')
await tab.goto('about:blank')
const results = await tab.evaluate(async ({ cases, wantImages, M }) => {
  const load = (svg: string) => new Promise<HTMLImageElement>((done, failed) => { const im = new Image(); im.onload = () => done(im); im.onerror = failed; im.src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}` })
  const out = []
  for (const c of cases) {
    const [W, H] = [c.W, c.H]
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H
    const cx = cv.getContext('2d', { willReadFrequently: true })!
    const box = async (svg: string) => {
      cx.clearRect(0, 0, W, H); cx.drawImage(await load(svg), 0, 0, W, H)
      const d = cx.getImageData(0, 0, W, H).data
      let [l, r, t, b] = [1e9, -1, 1e9, -1]
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (d[(y * W + x) * 4 + 3] < 128) continue; if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y }
      return r < 0 ? undefined : { l, r: r + 1, t, b: b + 1 }
    }
    const [line, lock] = [await box(c.line), await box(c.lock)]
    const foot = c.foot ? await box(c.foot) : undefined
    let image = ''
    if (wantImages && line && lock) {
      const pair = document.createElement('canvas'); pair.width = 2 * W + 16; pair.height = H
      const px = pair.getContext('2d')!
      px.fillStyle = '#888'; px.fillRect(0, 0, pair.width, H)
      px.drawImage(await load(c.poster), 0, 0, W, H)
      px.globalAlpha = 0.35; px.drawImage(await load(c.poster), W + 16, 0, W, H); px.globalAlpha = 1
      px.save(); px.translate(W + 16, 0)
      px.strokeStyle = '#0a84ff'; px.lineWidth = 1; px.setLineDash([6, 4]); px.strokeRect(M + 0.5, M + 0.5, W - 2 * M - 1, H - 2 * M - 1); px.setLineDash([])
      px.strokeStyle = '#e62878'; px.strokeRect(lock.l + 0.5, lock.t + 0.5, lock.r - lock.l - 1, lock.b - lock.t - 1); px.strokeRect(line.l + 0.5, line.t + 0.5, line.r - line.l - 1, line.b - line.t - 1)
      if (foot) { px.strokeRect(foot.l + 0.5, foot.t + 0.5, foot.r - foot.l - 1, foot.b - foot.t - 1); px.fillStyle = 'rgba(10,132,255,0.12)'; px.fillRect(foot.l, lock.b, foot.r - foot.l, foot.t - lock.b) }
      const gap = c.side === 'right' ? line.l - lock.r : lock.l - line.r
      px.fillStyle = 'rgba(10,132,255,0.12)'; px.fillRect(c.side === 'right' ? lock.r : line.r, Math.min(lock.t, line.t), gap, Math.max(lock.b, line.b) - Math.min(lock.t, line.t))
      px.fillStyle = '#e62878'; px.font = '13px monospace'
      const lines = [`turned line ${line.r - line.l} x ${line.b - line.t} px, ${c.side === 'right' ? W - line.r : line.l} from the side edge, ${line.t} from the head`, `lockup to the line ${gap} px; lockup L ${lock.l} R ${W - lock.r} T ${lock.t} B ${H - lock.b}`]
      if (foot) lines.push(`foot line ${foot.r - foot.l} x ${foot.b - foot.t} px, ${c.side === 'right' ? foot.l : W - foot.r} from the far side edge, ${H - foot.b} from the foot, ${foot.t - lock.b} under the lockup`)
      else lines.push('no foot line: the copy spares no small text for it')
      lines.forEach((text, i) => px.fillText(text, M + 24, M + 20 + i * 18))
      px.restore()
      image = pair.toDataURL('image/jpeg', 0.88)
    }
    out.push({ id: c.id, line, lock, foot, image })
  }
  return out
}, { cases, wantImages: Boolean(outDir), M })
await browser.close()

if (outDir) mkdirSync(outDir, { recursive: true })
for (const r of results) {
  const c = cases.find((x) => x.id === r.id)!
  const { line, lock } = r
  if (!line || !lock) { fail(`${r.id}: no ink`); continue }
  const side = c.side === 'right' ? c.W - line.r : line.l
  if (Math.abs(side - M) > TOL) fail(`${r.id}: the turned line stands ${side} px from the side edge`)
  if (Math.abs(line.t - M) > TOL) fail(`${r.id}: the turned line starts ${line.t} px from the head`)
  if (line.t < M - TOL) fail(`${r.id}: the turned line leaves the type area at the head`)
  if (line.b - line.t < 2 * (line.r - line.l) || line.r - line.l > 20) fail(`${r.id}: the line is ${line.r - line.l} x ${line.b - line.t} px, not a quarter turn of small text`)
  const gap = c.side === 'right' ? line.l - lock.r : lock.l - line.r
  if (line.t < lock.b && line.b > lock.t && gap < SECTION - TOL) fail(`${r.id}: the turned line is ${gap} px from the lockup`)
  const foot = r.foot
  if (c.foot && !foot) fail(`${r.id}: the foot line has no ink`)
  if (foot) {
    const far = c.side === 'right' ? foot.l : c.W - foot.r
    if (Math.abs(far - M) > TOL) fail(`${r.id}: the foot line stands ${far} px from the far side edge`)
    if (Math.abs(c.H - M - foot.b) > TOL) fail(`${r.id}: the foot line ends ${c.H - foot.b} px from the foot`)
    if (foot.t - lock.b < SECTION - TOL) fail(`${r.id}: the foot line is ${foot.t - lock.b} px under the lockup`)
    if (foot.t - line.b < SECTION - TOL && (c.side === 'right' ? line.l - foot.r : foot.l - line.r) < SECTION - TOL) fail(`${r.id}: the foot line is ${c.side === 'right' ? line.l - foot.r : foot.l - line.r} px from the turned line`)
  }
  console.log(`${r.id}: line ${line.r - line.l} x ${line.b - line.t} px, side ${side}, head ${line.t}, lockup to line ${gap} px, lockup L ${lock.l} R ${c.W - lock.r} T ${lock.t} B ${c.H - lock.b}; foot line ${foot ? `${foot.r - foot.l} px, ${foot.t - lock.b} under the lockup` : 'none'}`)
  if (outDir && r.image) writeFileSync(join(outDir, `${r.id}.jpg`), Buffer.from(r.image.split(',')[1], 'base64'))
}
if (!ok || !results.length) { console.log('verify:turn-posters FAILED'); process.exit(1) }
console.log('verify:turn-posters ok')
