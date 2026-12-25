// Type over type (docs/LAYOUT_OPTICAL.md, "Type over type"), measured on pixels for every kind, text and page
// format: all ink is inside the margins; no run carries tracking; the title is one size; the text in front lies on
// the one behind, and only where the kind says so (the crossing: one title column, on one Latin row or plainly on two); every line
// behind keeps at least a third of its ink in view and the small text keeps clear of all large type but in the
// press, where it is what is pressed. `--out <dir>` writes poster + overlay pairs.
import { chromium } from 'playwright'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadFaces } from '../src/tools/layout/face'
import { loadPhrases } from '../src/tools/layout/phrases'
import { PAGE } from '../src/tools/layout/type/common'
import { LAYERED, LAYERED_FACES, layeredLayouts, type LayeredKind } from '../src/tools/layout/type/layered'
import { missingIn, TypeDrawer } from '../src/tools/layout/type/setter'
import { typeText } from '../src/tools/layout/type/text'
import { RATIO_SIZES, type RatioId } from '../src/tools/ratios'
import { readToolAsset } from './toolAssets'

const outArg = process.argv.indexOf('--out')
const outDir = outArg > 0 ? process.argv[outArg + 1] : undefined
const MARGIN = 48
const RATIOS: RatioId[] = ['4:5', '3:4', '1:1', '9:16']
interface CopySet { id: string; title: string; latin: string; kind: string; dates: string; place: string }
const { sets } = JSON.parse(readFileSync(new URL('../.claude/skills/poster-layout/copy.json', import.meta.url), 'utf8')) as { sets: CopySet[] }

await loadPhrases(readToolAsset)
await loadFaces([...LAYERED_FACES.titles, LAYERED_FACES.latin, LAYERED_FACES.info], readToolAsset, JSON.stringify(sets))

interface Case { id: string; kind: LayeredKind; width: number; height: number; runs: { svg: string; role: string; text: string; back: boolean; small: boolean }[] }
const cases: Case[] = []
let ok = true
const fail = (message: string) => { console.log(`FAIL ${message}`); ok = false }
const made = new Map<string, number>()
for (const kind of LAYERED) for (const ratio of RATIOS) for (const set of sets) {
  const { width: w, height: h } = RATIO_SIZES[ratio]
  const page = { width: Math.round((w * PAGE) / Math.min(w, h)), height: Math.round((h * PAGE) / Math.min(w, h)) }
  const text = typeText({ title: set.title, subtitle: set.latin, body: '', meta: `${set.kind} · ${set.dates.split(' / ')[0].replaceAll(' – ', '—')} · ${set.place.split('，')[0]}` })
  const [layout] = layeredLayouts(kind, text, page, MARGIN, LAYERED_FACES, 1)
  if (!layout) continue
  made.set(`${kind} ${ratio}`, (made.get(`${kind} ${ratio}`) ?? 0) + 1)
  const id = `${kind}-${set.id}-${ratio.replace(':', 'x')}`
  const titles = layout.runs.filter((run) => run.role === 'title')
  if (new Set(titles.map((run) => run.size)).size !== 1) fail(`${id}: the title is not one size`)
  if (titles.map((run) => run.text).join('') !== set.title.replace(/\s/g, '')) fail(`${id}: the title reads ${titles.map((run) => run.text).join('')}`)
  if (layout.runs.some((run) => run.tracking)) fail(`${id}: a run carries tracking`)
  const missing = layout.runs.flatMap(missingIn)
  if (missing.length) fail(`${id}: no glyph for ${missing.join('')}`)
  cases.push({
    id, kind, ...page,
    runs: layout.runs.map((run) => {
      const drawer = new TypeDrawer()
      const drawn = drawer.draw(run, '#000')
      return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${page.width}" height="${page.height}"><defs>${drawer.defsSvg()}</defs>${drawn}</svg>`, role: run.role, text: run.text, back: !!run.back, small: run.role !== 'title' && !(run.role === 'latin' && kind !== 'press') }
    }),
  })
}
// A square leaves the ground's rows no room between them, so that pair may have none.
for (const kind of LAYERED) for (const ratio of RATIOS) if (!made.get(`${kind} ${ratio}`) && !(kind === 'ground' && ratio === '1:1')) fail(`${kind} at ${ratio}: no text has a poster`)

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})
const tab = await browser.newPage()
await tab.addInitScript('globalThis.__name = (f) => f')
await tab.goto('about:blank')
const results = await tab.evaluate(async ({ cases, margin, wantImages }) => {
  const load = (svg: string) => new Promise<HTMLImageElement>((done, failed) => { const im = new Image(); im.onload = () => done(im); im.onerror = failed; im.src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}` })
  const out = []
  for (const c of cases) {
    const [W, H] = [c.width, c.height]
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H
    const cx = cv.getContext('2d', { willReadFrequently: true })!
    const inks = []
    for (const run of c.runs) {
      cx.clearRect(0, 0, W, H); cx.drawImage(await load(run.svg), 0, 0)
      const d = cx.getImageData(0, 0, W, H).data
      const on = new Uint8Array(W * H)
      let [l, r, t, b, n] = [W, 0, H, 0, 0]
      for (let i = 0; i < W * H; i++) if (d[i * 4 + 3] >= 128) { const x = i % W; const y = (i - x) / W; on[i] = 1; n++; l = Math.min(l, x); r = Math.max(r, x + 1); t = Math.min(t, y); b = Math.max(b, y + 1) }
      inks.push({ on, l, r, t, b, n })
    }
    // Ink each pair shares.
    const shared = inks.map((a, i) => inks.map((b, j) => { if (j <= i || a.l >= b.r || b.l >= a.r || a.t >= b.b || b.t >= a.b) return 0; let n = 0; for (let k = 0; k < W * H; k++) n += a.on[k] & b.on[k]; return n }))
    let image = ''
    if (wantImages) {
      const pair = document.createElement('canvas'); pair.width = 2 * W + 16; pair.height = H
      const px = pair.getContext('2d')!
      px.fillStyle = '#f4f3ef'; px.fillRect(0, 0, pair.width, H)
      for (const run of c.runs) for (const dx of [0, W + 16]) { px.globalAlpha = (run.back ? 0.35 : 1) * (dx ? 0.45 : 1); px.drawImage(await load(run.svg), dx, 0) }
      px.globalAlpha = 1; px.translate(W + 16, 0); px.strokeStyle = '#0a84ff'; px.strokeRect(margin + 0.5, margin + 0.5, W - 2 * margin - 1, H - 2 * margin - 1)
      px.strokeStyle = '#e62878'; for (const k of inks) px.strokeRect(k.l + 0.5, k.t + 0.5, k.r - k.l - 1, k.b - k.t - 1)
      image = pair.toDataURL('image/jpeg', 0.88)
    }
    out.push({ inks: inks.map(({ l, r, t, b, n }) => ({ l, r, t, b, n })), shared, image })
  }
  return out
}, { cases, margin: MARGIN, wantImages: Boolean(outDir) })
await browser.close()
if (outDir) mkdirSync(outDir, { recursive: true })

const least: Record<string, number> = {}
for (const [n, { inks, shared, image }] of results.entries()) {
  const { id, kind, width, height, runs } = cases[n]
  // A descender may hang under the bottom margin.
  for (const [i, k] of inks.entries()) if (k.l < MARGIN - 2 || k.r > width - MARGIN + 2 || k.t < MARGIN - 2 || k.b > height - MARGIN + (runs[i].role === 'latin' ? 32 : 6)) fail(`${id}: "${runs[i].text}" leaves the margins (${k.l} ${k.t} ${k.r} ${k.b})`)
  const pairs = shared.flatMap((row, i) => row.flatMap((px, j) => (px > 0 ? [{ i, j, px }] : [])))
  const large = pairs.filter(({ i, j }) => !runs[i].small && !runs[j].small)
  const layers = (a: string, b: string) => new Set([a, b]).size === 2
  if (kind === 'press') {
    if (!pairs.length) fail(`${id}: nothing is pressed into the title`)
    if (pairs.some(({ i, j }) => runs[i].role !== 'title' || !runs[j].small)) fail(`${id}: text lies on what is not the title`)
  } else {
    if (!large.length) fail(`${id}: the two texts do not meet`)
    if (pairs.length !== large.length) fail(`${id}: small text lies on other type`)
    if (large.some(({ i, j }) => !layers(runs[i].role, runs[j].role))) fail(`${id}: lines of one text run into each other`)
    if (kind === 'cross' && (large.length > 2 || new Set(large.map(({ i, j }) => (runs[i].role === 'title' ? i : j))).size !== 1)) fail(`${id}: the two texts meet ${large.length} times`)
    if (kind === 'cross' && large.some(({ px }) => px < 300)) fail(`${id}: a row only grazes the title`)
  }
  for (const [i, run] of runs.entries()) {
    const hidden = shared[i].reduce((sum, px) => sum + px, 0) / inks[i].n
    if (kind === 'cross' || (!run.back && kind !== 'press') || run.small) continue
    least[kind] = Math.min(least[kind] ?? 1, 1 - hidden)
    if (1 - hidden < 1 / 3) fail(`${id}: only ${Math.round((1 - hidden) * 100)}% of "${run.text}" is in view`)
  }
  if (outDir) writeFileSync(join(outDir, `${id}.jpg`), Buffer.from(image.split(',')[1], 'base64'))
}
console.log([...made].map(([key, count]) => `${key}: ${count}`).join(', '))
console.log(`least of a line behind that stays in view: ${Object.entries(least).map(([kind, share]) => `${kind} ${Math.round(share * 100)}%`).join(', ')}`)
if (!ok) process.exit(1)
console.log(`PASS ${cases.length} type-over-type posters on ink`)
