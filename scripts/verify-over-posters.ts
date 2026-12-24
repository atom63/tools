// Pixel verification of the engine's posters on a picture that fills the page (src/tools/layout/type/over.ts,
// docs/LAYOUT_OPTICAL.md "Type on a full-bleed picture"). The picture, the type and the poster are rendered in
// Chromium at poster px and measured in two layers:
//
// 1. The type and the picture. No pixel of the picture stands closer to a glyph's ink than the halo (a tight
//    step, within 2px): there the poster shows the ground. Further than the halo plus 2px from every glyph and
//    outside the cleared boxes of the small lines, the poster is the picture, pixel for pixel.
// 2. The two on the paper. The picture is drawn at the page's size. The lockup's ink stays inside the type area
//    and hangs on it: the page's axis, the left margin or the right margin, and the top or the bottom margin,
//    within 2px. It is the type-only poster's lockup, no wider than 62% of the short side. The picture's body stands at the other end: no more than 12% of the page's height lies between
//    it and the far margin.
//
// A wall of signs gives no line field: it keeps to a band of the page and the lockup stands on paper (BAND_CASES).
// The contour map's filled styles are a sheet in the band's box. `--out <dir>`
// writes poster + overlay pairs.
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { findTool } from '../src/tools'
import { loadAllSampleImages } from '../src/tools/image/store'
import { layoutQa } from '../src/tools/layout/layer'
import { HALO, type OverType } from '../src/tools/layout/type'
import { abs, TOL } from '../src/tools/layout/type/common'
import { HALO_GLYPH } from '../src/tools/layout/type/over'
import { TypeDrawer } from '../src/tools/layout/type/setter'
import { buildToolRequest } from '../src/tools/request'
import type { Occupancy } from '../src/tools/occupancy'
import type { RatioId } from '../src/tools/ratios'
import { readToolAsset } from './toolAssets'

const outArg = process.argv.indexOf('--out')
const outDir = outArg > 0 ? process.argv[outArg + 1] : undefined
const CASES = [
  { sample: 'chair', palette: 'studio-white', title: '城市更新计划', subtitle: 'Urban Renewal', meta: '旧城改造提案展 · 12.20—01.18 · 南岸美术馆' },
  { sample: 'monstera', palette: 'paper-moss', title: '植物志', subtitle: 'Herbarium', meta: '第二卷 · 热带' },
  { sample: 'table-lamp', palette: 'night-brass', title: '夜读', subtitle: 'Night Reading', meta: '每周五 · 21:00' },
  { sample: 'sneaker', palette: 'ref-royal-white', title: '睡不着的城市', subtitle: 'Sleepless Cities', meta: '读书会 · 第三期 · 03.08' },
]
const RATIOS: RatioId[] = ['4:5', '1:1']
const CODE = 16
/** The end of the page opposite the lockup may stand empty for this share of the page's height. */
const END_MAX = 0.12
/** The lockup's ink may be this share of the page's short side wide: the type-only poster's widest. */
const WIDE_MAX = 0.62
const SECTION = 48

/** A wall of signs keeps to its band: the lockup on paper, the wall (or the photo before it) a section step from the lockup's ink. */
const BAND_CASES = [
  { sample: 'chair', palette: 'studio-white', title: '城市更新计划', subtitle: 'Urban Renewal', meta: '旧城改造提案展 · 12.20—01.18 · 南岸美术馆' },
  { sample: 'table-lamp', palette: 'night-brass', title: '夜读', subtitle: 'Night Reading', meta: '每周五 · 21:00' },
  { sample: 'monstera', palette: 'paper-moss', title: '植物志', subtitle: 'Herbarium', meta: '第二卷 · 热带' },
  { sample: 'sneaker', palette: 'ref-royal-white', title: '睡不着的城市', subtitle: 'Sleepless Cities', meta: '读书会 · 第三期 · 03.08' },
]
const SIGN_LAYOUTS = ['split', 'front', 'fill']

const contour = findTool('contour')
const signs = findTool('sign-wall')
if (!contour || !signs) throw new Error('no contour or sign-wall tool')
await contour.prepare?.(readToolAsset)
await signs.prepare?.(readToolAsset)
await loadAllSampleImages(readToolAsset)
const RUNS = [
  ...CASES.flatMap((item) => RATIOS.flatMap((ratio) => [1, 2].map((pick) => ({ tool: contour, item, ratio, pick, extra: {} as Record<string, string>, tag: 'over' })))),
  ...BAND_CASES.flatMap((item) => SIGN_LAYOUTS.flatMap((layout) => RATIOS.map((ratio) => ({ tool: signs, item, ratio, pick: 1, extra: { 'sign.layout': layout } as Record<string, string>, tag: `wall-${layout}` })))),
  // The contour map's filled styles are a sheet of the map: it takes the band's box in the type area.
  ...BAND_CASES.flatMap((item) => ['bands', 'paper'].flatMap((style) => RATIOS.map((ratio) => ({ tool: contour, item, ratio, pick: 1, extra: { 'contour.style': style } as Record<string, string>, tag: `sheet-${style}` })))),
]

interface Case { id: string; band: boolean; bleeds: boolean; under: boolean; empty: number; width: number; height: number; margin: number; ground: string; poster: string; art: string; type: string; boxes: { l: number; r: number; t: number; b: number }[]; place: string; covered: number }
const cases: Case[] = []
let ok = true
const fail = (message: string) => { console.log(`FAIL ${message}`); ok = false }
for (const { tool, item, ratio, pick, extra, tag } of RUNS) {
  {
    {
      const parameters = { 'layout.mode': 'avoid', 'layout.solver': 'picture', 'layout.pick': pick, 'palette.preset': item.palette, ...extra }
      const inputs = { subject: `sample:${item.sample}`, 'layout.title': item.title, 'layout.subtitle': item.subtitle, 'layout.body': '', 'layout.meta': item.meta }
      await tool.prepareFor?.(parameters, readToolAsset, inputs)
      let seen: { k: number; over: OverType; artSvg: string; field?: Occupancy } | undefined
      layoutQa.over = (qa) => { seen = qa }
      const request = buildToolRequest(tool, { seed: 1, ratio, inputs, parameters })
      const output = tool.run(request)
      layoutQa.over = undefined
      const id = `${tag}-${item.sample}-${ratio.replace(':', 'x')}-${pick}`
      if (!seen) { fail(`${id}: the layer set no lockup on the picture`); continue }
      if (output.stats.layoutSolver !== CODE) fail(`${id}: layoutSolver ${output.stats.layoutSolver}`)
      if (output.stats.layoutMissingGlyphs) fail(`${id}: ${output.stats.layoutMissingGlyphs} characters have no glyph`)
      const { poster } = seen.over
      const [width, height] = [Math.round(output.width / seen.k), Math.round(output.height / seen.k)]
      const sized = (svg: string) => svg.replace(/^\s*<svg ([^>]*?)width="\d+" height="\d+"/, `<svg $1width="${width}" height="${height}"`)
      // The far end of the page from the lockup: how far the picture's body (cells at half the densest or more)
      // stands from that margin, as a share of the page's height.
      const { field } = seen
      let [first, last] = [Infinity, -Infinity]
      if (field) for (let r = 0; r < field.rows; r += 1) for (let col = 0; col < field.cols; col += 1) if (field.data[r * field.cols + col] >= 0.45) { first = Math.min(first, r); last = Math.max(last, r + 1) }
      const empty = !field ? 0 : poster.place.y === 'bottom' ? ((first * field.cell) / seen.k - poster.margin) / height : (height - poster.margin - (last * field.cell) / seen.k) / height
      if (field && !(empty <= END_MAX)) fail(`${id}: the ${poster.place.y === 'bottom' ? 'head' : 'foot'} of the page stands empty for ${(empty * 100).toFixed(0)}% of its height`)
      cases.push({
        id,
        band: !field,
        bleeds: !field && tool === signs && extra['sign.layout'] !== 'fill',
        under: poster.place.y === 'top',
        empty,
        width,
        height,
        margin: poster.margin,
        ground: request.palette.background,
        poster: sized(output.svg),
        art: sized(seen.artSvg.replace(' x="0" y="0"', '')),
        // The type's ink; an outlined glyph counts whole, as its inside is cleared with it.
        type: (() => { const one = new TypeDrawer(); const body = poster.runs.map((run) => one.draw(run, '#000') + (run.outline ? one.draw({ ...run, outline: false }, '#000') : '')).join(''); return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs>${one.defsSvg()}</defs>${body}</svg>` })(),
        // The cleared boxes: lines of small or spread type.
        boxes: poster.runs.map(abs).filter((b, i) => b.b - b.t < HALO_GLYPH || (poster.runs[i].tracking ?? 0) > 2 * HALO),
        place: `${poster.place.x} ${poster.place.y}`,
        covered: poster.covered,
      })
    }
  }
}

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})
const tab = await browser.newPage()
await tab.addInitScript('globalThis.__name = (f) => f')
await tab.goto('about:blank')
const results = await tab.evaluate(async ({ cases, wantImages, HALO, TOL }) => {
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
    const pixels = async (svg: string) => { cx.clearRect(0, 0, W, H); cx.drawImage(await load(svg), 0, 0, W, H); return cx.getImageData(0, 0, W, H).data }
    const type = await pixels(c.type)
    const art = await pixels(c.art)
    const poster = await pixels(c.poster)
    const on = new Uint8Array(W * H)
    let [l, r, t, b] = [1e9, -1, 1e9, -1]
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (type[(y * W + x) * 4 + 3] < 128) continue; on[y * W + x] = 1; if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y }
    r += 1; b += 1
    const far = edt(on, W, H)
    const g = [parseInt(c.ground.slice(1, 3), 16), parseInt(c.ground.slice(3, 5), 16), parseInt(c.ground.slice(5, 7), 16)]
    const differs = (a: Uint8ClampedArray, i: number, rgb: number[] | Uint8ClampedArray, j: number) => Math.abs(a[i] - rgb[j]) + Math.abs(a[i + 1] - rgb[j + 1]) + Math.abs(a[i + 2] - rgb[j + 2]) > 48
    const boxed = (x: number, y: number) => c.boxes.some((q) => x >= q.l - HALO - TOL && x < q.r + HALO + TOL && y >= q.t - HALO - TOL && y < q.b + HALO + TOL)
    let [inRing, changed, lines] = [0, 0, 0]
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4
      const d2 = far[y * W + x]
      // An antialiased rim of a glyph is neither ink nor ground: leave the first two px and a half out.
      if (d2 > 6.25 && d2 <= (HALO - TOL) * (HALO - TOL)) { if (differs(poster, i, g, 0)) inRing += 1 }
      else if (d2 > (HALO + TOL) * (HALO + TOL) && !boxed(x, y)) { if (differs(poster, i, art, i)) changed += 1 }
      if (differs(art, i, g, 0) && d2 <= (HALO + TOL) * (HALO + TOL)) lines += 1
    }
    // A picture in a band: its ink's box (px that differ from the ground at all: a pale board is still the wall), the step from the lockup's ink to it, and its far end.
    let [al, ar, at, ab] = [1e9, -1, 1e9, -1]
    if (c.band) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (Math.abs(art[i] - g[0]) + Math.abs(art[i + 1] - g[1]) + Math.abs(art[i + 2] - g[2]) <= 16) continue; if (x < al) al = x; if (x > ar) ar = x; if (y < at) at = y; if (y > ab) ab = y }
    ar += 1; ab += 1
    const gap = c.under ? at - b : t - ab
    const end = c.under ? H - ab : at
    const sides = Math.max(al, W - ar)
    const across = Math.min(Math.abs(l - M), Math.abs(W - M - r), Math.abs((l + r) / 2 - W / 2))
    const down = Math.min(Math.abs(t - M), Math.abs(H - M - b))
    let image = ''
    if (wantImages) {
      const pair = document.createElement('canvas'); pair.width = 2 * W + 16; pair.height = H
      const px = pair.getContext('2d')!
      px.fillStyle = '#888'; px.fillRect(0, 0, pair.width, H)
      px.drawImage(await load(c.poster), 0, 0, W, H)
      px.globalAlpha = 0.35; px.drawImage(await load(c.poster), W + 16, 0, W, H); px.globalAlpha = 1
      px.save(); px.translate(W + 16, 0)
      // The halo's reach around the glyphs, the type area, and the lockup's ink box.
      const ring = px.createImageData(W, H)
      for (let k = 0; k < W * H; k++) { const d2 = far[k]; if (d2 > 0 && d2 <= HALO * HALO) { ring.data[k * 4] = 230; ring.data[k * 4 + 1] = 40; ring.data[k * 4 + 2] = 120; ring.data[k * 4 + 3] = 110 } }
      const tmp = document.createElement('canvas'); tmp.width = W; tmp.height = H; tmp.getContext('2d')!.putImageData(ring, 0, 0); px.drawImage(tmp, 0, 0)
      px.strokeStyle = '#0a84ff'; px.lineWidth = 1; px.setLineDash([6, 4]); px.strokeRect(M + 0.5, M + 0.5, W - 2 * M - 1, H - 2 * M - 1); px.setLineDash([])
      px.strokeStyle = '#e62878'; px.strokeRect(l + 0.5, t + 0.5, r - l - 1, b - t - 1)
      px.fillStyle = '#111'; px.font = '13px monospace'
      if (c.band) { px.strokeStyle = '#0a84ff'; px.strokeRect(al + 0.5, at + 0.5, ar - al - 1, ab - at - 1); px.fillStyle = 'rgba(230,40,120,0.35)'; px.fillRect(l, c.under ? b : ab, r - l, Math.abs(gap)); px.fillStyle = '#111'; px.font = '13px monospace'; px.fillText(`lockup to picture ${gap}  picture to the far edge ${end}  to the sides ${sides}`, M, c.under ? b + 16 : t - 8) }
      px.fillText(`halo ${HALO}  picture px inside it: ${inRing}  picture changed outside: ${changed}`, M, H - 26)
      px.fillText(`margins L ${l} R ${W - r} T ${t} B ${H - b}  off the type area: across ${across.toFixed(1)} down ${down.toFixed(1)}`, M, H - 10)
      px.restore()
      image = pair.toDataURL('image/jpeg', 0.88)
    }
    out.push({ id: c.id, gap, end, sides, inRing, changed, lines, l, r, t, b, W, H, M, across, down, image })
  }
  return out
}, { cases, wantImages: Boolean(outDir), HALO, TOL })
await browser.close()

if (outDir) mkdirSync(outDir, { recursive: true })
for (const r of results) {
  const c = cases.find((x) => x.id === r.id)!
  if (r.inRing > 0) fail(`${r.id}: ${r.inRing} px of the picture stand inside the halo`)
  if (r.changed > 0) fail(`${r.id}: ${r.changed} px of the picture changed outside the halo`)
  if (r.l < r.M - TOL || r.r > r.W - r.M + TOL || r.t < r.M - TOL || r.b > r.H - r.M + TOL) fail(`${r.id}: the lockup leaves the type area (L ${r.l} R ${r.W - r.r} T ${r.t} B ${r.H - r.b})`)
  // The lockup is the type-only poster's: its ink no wider than 62% of the short side.
  if (r.r - r.l > WIDE_MAX * Math.min(r.W, r.H) + TOL) fail(`${r.id}: the lockup's ink is ${r.r - r.l} px wide, over ${WIDE_MAX * 100}% of the short side`)
  if (c.band) {
    // Type and picture a section step apart, ink to ink; a wall runs off the three page edges away from the lockup,
    // a silhouette stands in the type area with its far end no further than END_MAX from the margin.
    if (Math.abs(r.gap - SECTION) > TOL) fail(`${r.id}: the picture stands ${r.gap} px from the lockup's ink, not ${SECTION}`)
    if (c.bleeds ? r.end > 0 || r.sides > 0 : (r.end - r.M) / r.H > END_MAX || r.end < r.M - TOL) fail(`${r.id}: the picture ends ${r.end} px from the far edge and ${r.sides} px from a side`)
  }
  if (r.across > TOL) fail(`${r.id}: the lockup hangs on no line across (${r.across.toFixed(1)} px off)`)
  if (r.down > TOL) fail(`${r.id}: the lockup hangs on no line down (${r.down.toFixed(1)} px off)`)
  console.log(c.band ? `${r.id}: ${c.place}, lockup to picture ${r.gap}, far end ${r.end}, sides ${r.sides}, lockup ${Math.round(((r.r - r.l) / r.W) * 100)}% x ${Math.round(((r.b - r.t) / r.H) * 100)}% of the page` : `${r.id}: ${c.place}, covers ${(c.covered * 100).toFixed(1)}% of the lines' field, cleared ${r.lines} px of lines, far end empty ${(c.empty * 100).toFixed(0)}%, lockup ${Math.round(((r.r - r.l) / r.W) * 100)}% × ${Math.round(((r.b - r.t) / r.H) * 100)}% of the page, margins L ${r.l} R ${r.W - r.r} T ${r.t} B ${r.H - r.b}`)
  if (outDir && r.image) writeFileSync(join(outDir, `${r.id}.jpg`), Buffer.from(r.image.split(',')[1], 'base64'))
}
if (!ok || !results.length) { console.log('verify:over-posters FAILED'); process.exit(1) }
console.log('verify:over-posters ok')
