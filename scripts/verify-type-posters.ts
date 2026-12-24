// Pixel verification of the engine's type-only posters (src/tools/layout/type, docs/LAYOUT_OPTICAL.md).
// The engine solves on ink measured from glyph outlines. This renders every run of every poster alone in
// Chromium and measures its pixels: each run's ink box must match the outline ink within 2px, no two runs'
// pixels may touch, ink-to-ink gaps between different groups stay at least one tight step, and the optical
// centre (half ink box, half ink mass) lands within 2px of the page's axis at 45% height, and every run on a
// type ladder has the ink height its level asks for within 4px (a height is two edges of 2px each). The relations the
// solver wrote down are measured again on the outlines. `--out <dir>` writes poster + overlay pairs.
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadFaces } from '../src/tools/layout/face'
import { loadPhrases } from '../src/tools/layout/phrases'
import { INTERLOCK_STYLES, interlockFaces, type InterlockStyle } from '../src/tools/layout/type/interlock'
import { TYPE_FACES, TYPE_POSTERS, typeLayouts } from '../src/tools/layout/type'
import { offLadder, PAGE, relationError, STEP, TOL } from '../src/tools/layout/type/common'
import { LADDERS, ladderInk, type LadderName } from '../src/tools/layout/type/ladder'
import { PAIRINGS, type PairingName } from '../src/tools/layout/type/vertical'
import { TypeDrawer, drawnBox, missingIn } from '../src/tools/layout/type/setter'
import { readToolAsset } from './toolAssets'

// What a run's pixels are held to: its drawn shape. A symbol's layout box is optical (its text's lines, its optical edges); its pixels are not.
const drawn = (run: Parameters<typeof drawnBox>[0]) => { const b = drawnBox(run); return { l: run.x + b.l, r: run.x + b.r, t: run.y + b.t, b: run.y + b.b } }

const outArg = process.argv.indexOf('--out')
const outDir = outArg > 0 ? process.argv[outArg + 1] : undefined
const COPIES = [
  { title: '城市更新计划', subtitle: 'Urban Renewal', meta: '南岸码头 · 2026.12.20', body: '' },
  { title: '夜读', subtitle: 'Night Reading', meta: '每周五 · 21:00', body: '' },
  { title: '睡不着的城市与它的居民', subtitle: 'Sleepless Cities', meta: '北京 · 2027.03.08 · 第三期', body: '' },
  { title: '春日市集', subtitle: 'Spring Market', meta: '南岸江边 · 04.12—04.14', body: '' },
]
/** Layouts placed on the page grid, not centred: the optical centre does not apply to them. */
const CENTRED = new Set(['interlock', 'stepped'])
const RATIOS = [0.8, 1]
const PICKS = 4

/** A Traditional title: the characters the Simplified faces lack come from the Traditional ones, loaded for this text. */
const TRADITIONAL = { title: '夜裡給我留燈', subtitle: 'Night Light', meta: '臺北 · 2027.01.09', body: '' }
const STYLES = (Object.keys(INTERLOCK_STYLES) as InterlockStyle[]).filter((style) => style !== 'auto')
await Promise.all(TYPE_POSTERS.map((kind) => loadFaces(TYPE_FACES[kind], readToolAsset)))
await loadFaces([...new Set(STYLES.flatMap(interlockFaces))], readToolAsset, Object.values(TRADITIONAL).join(''))
await loadPhrases(readToolAsset)

interface Case { id: string; centred: boolean; width: number; height: number; runs: { svg: string; box: { l: number; r: number; t: number; b: number }; group: string; want?: number }[]; poster: string; relErr: number; ladderErr: number }
const cases: Case[] = []
// The six-column grid runs once per type ladder.
// The vertical poster runs once per face pairing.
const VARIANTS = TYPE_POSTERS.flatMap((kind) => {
  const base = { kind, ladder: 'golden' as LadderName, pairing: 'songItalic' as PairingName, style: 'auto' as InterlockStyle, name: kind as string, copies: COPIES }
  if (kind === 'columns') return (Object.keys(LADDERS) as LadderName[]).map((ladder) => ({ ...base, ladder, name: `${kind}-${ladder}` }))
  if (kind === 'vertical') return (Object.keys(PAIRINGS) as PairingName[]).map((pairing) => ({ ...base, pairing, name: `${kind}-${pairing}` }))
  // The interlocked lockup runs once more per face set, on a Simplified and a Traditional title.
  if (kind === 'interlock') return [base, ...STYLES.map((style) => ({ ...base, style, name: `${kind}-${style}`, copies: [COPIES[0], COPIES[1], TRADITIONAL] }))]
  return [base]
})
for (const { kind, ladder, pairing, style, name, copies } of VARIANTS) {
  for (const [ci, copy] of copies.entries()) {
    for (const ratio of style === 'auto' ? RATIOS : [0.8]) {
      const layouts = typeLayouts(kind, copy, ratio, ladder, pairing, style)
      // The title column needs a title of three or more characters (the layer falls back to justified).
      if (!layouts.length && kind === 'column' && [...copy.title].length < 3) continue
      if (!layouts.length) { console.log(`FAIL ${name} copy ${ci} ${ratio}: no layout`); process.exitCode = 1 }
      for (const [pi, layout] of layouts.slice(0, kind === 'foot' ? layouts.length : style === 'auto' ? PICKS : 2).entries()) {
        const { width, height } = layout
        // No character falls out of its face: a Traditional title finds its glyphs in the faces loaded for it.
        const lost = layout.runs.flatMap((run) => missingIn(run))
        if (lost.length) { console.log(`FAIL ${name} copy ${ci} pick ${pi}: no glyph for ${[...new Set(lost)].join('')}`); process.exitCode = 1 }
        // Interlocked lockups: every gap the eye reads lands on a step of the ladder (a Latin line counts from its baseline).
        const off = offLadder(layout.runs)
        if (process.env.AUDIT && off.length) console.log(`audit ${name} copy ${ci} pick ${pi}: ${off.map((g) => g.toFixed(0)).join(' ')}`)
        if (kind === 'interlock' && off.length) { console.log(`FAIL ${name} copy ${ci} pick ${pi}: facing ink ${off.map((g) => g.toFixed(1)).join(', ')} px apart, on no step`); process.exitCode = 1 }
        const page = (body: string, defs: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs>${defs}</defs>${body}</svg>`
        const all = new TypeDrawer()
        const body = layout.runs.map((run) => all.draw(run, run.accent ? '#a0702a' : '#1d3326')).join('')
        cases.push({
          id: `${name}-${ci + 1}-${ratio === 1 ? '1x1' : '4x5'}-${pi + 1}`,
          centred: CENTRED.has(kind),
          width,
          height,
          poster: page(`<rect width="100%" height="100%" fill="#efe6d8"/>${body}`, all.defsSvg()),
          relErr: relationError(layout.runs, layout.relations),
          // Latin levels are measured on the outline (ascender to baseline); Han and digits on pixels below.
          ladderErr: Math.max(0, ...(layout.levels ?? []).filter((l) => layout.runs[l.run].role === 'latin').map((l) => Math.abs(ladderInk(layout.runs[l.run]) - l.ink))),
          runs: layout.runs.map((run, ri) => {
            const one = new TypeDrawer()
            const g = one.draw(run, '#000')
            const level = layout.levels?.find((l) => l.run === ri)
            return { svg: page(g, one.defsSvg()), box: drawn(run), group: run.group ?? `r${ri}`, want: level && level.level > 0 && run.role !== 'latin' ? level.ink : undefined }
          }),
        })
      }
    }
  }
}

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})
const tab = await browser.newPage()
// tsx keeps function names with a `__name` helper that the page does not have.
await tab.addInitScript('globalThis.__name = (f) => f')
await tab.goto('about:blank')
const results = await tab.evaluate(async ({ cases, wantImages, STEP_TIGHT }) => {
  const load = (svg: string) => new Promise<HTMLImageElement>((done, fail) => { const im = new Image(); im.onload = () => done(im); im.onerror = fail; im.src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}` })
  const out = []
  for (const c of cases) {
    const cv = document.createElement('canvas'); cv.width = c.width; cv.height = c.height
    const cx = cv.getContext('2d', { willReadFrequently: true })!
    const owner = new Int16Array(c.width * c.height).fill(-1)
    const groups = [...new Set(c.runs.map((r) => r.group))]
    let boxErr = 0, overlap = 0, mass = 0, mx = 0, my = 0, ladderErr = c.ladderErr
    const pix: { l: number; r: number; t: number; b: number }[] = []
    for (const run of c.runs) {
      cx.clearRect(0, 0, c.width, c.height)
      cx.drawImage(await load(run.svg), 0, 0)
      const d = cx.getImageData(0, 0, c.width, c.height).data
      let [l, r, t, b] = [1e9, -1, 1e9, -1]
      const g = groups.indexOf(run.group)
      for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
        const a = d[(y * c.width + x) * 4 + 3]
        if (a < 128) continue
        if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y
        mass++; mx += x; my += y
        const i = y * c.width + x
        if (owner[i] >= 0 && owner[i] !== g) overlap++
        owner[i] = g
      }
      const p = { l, r: r + 1, t, b: b + 1 }
      pix.push(p)
      if (run.want !== undefined) ladderErr = Math.max(ladderErr, Math.abs(p.b - p.t - run.want))
      boxErr = Math.max(boxErr, Math.abs(p.l - run.box.l), Math.abs(p.r - run.box.r), Math.abs(p.t - run.box.t), Math.abs(p.b - run.box.b))
    }
    // Smallest pixel distance between ink boxes of different groups that face each other.
    let minGap = 1e9
    for (let a = 0; a < pix.length; a++) for (let b = a + 1; b < pix.length; b++) {
      if (c.runs[a].group === c.runs[b].group) continue
      const [A, B] = [pix[a], pix[b]]
      const dx = Math.max(B.l - A.r, A.l - B.r), dy = Math.max(B.t - A.b, A.t - B.b)
      if (dx < 0 && dy < 0) { continue } // boxes interleave (an L shape); pixel overlap catches touching
      minGap = Math.min(minGap, Math.max(dx, dy))
    }
    const u = { l: Math.min(...pix.map((p) => p.l)), r: Math.max(...pix.map((p) => p.r)), t: Math.min(...pix.map((p) => p.t)), b: Math.max(...pix.map((p) => p.b)) }
    const ox = ((u.l + u.r) / 2 + mx / mass) / 2, oy = ((u.t + u.b) / 2 + my / mass) / 2
    const centreErr = Math.max(Math.abs(ox - c.width / 2), Math.abs(oy - 0.45 * c.height))
    let image: string | undefined
    if (wantImages) {
      const W = c.width
      const sheet = document.createElement('canvas'); sheet.width = 2 * W + 16; sheet.height = c.height
      const s = sheet.getContext('2d')!
      s.fillStyle = '#777'; s.fillRect(0, 0, sheet.width, sheet.height)
      const poster = await load(c.poster)
      s.drawImage(poster, 0, 0); s.drawImage(poster, W + 16, 0)
      s.fillStyle = 'rgba(239,230,216,0.55)'; s.fillRect(W + 16, 0, W, c.height)
      s.lineWidth = 1
      for (const p of pix) { s.strokeStyle = '#e0245e'; s.strokeRect(W + 16 + p.l + 0.5, p.t + 0.5, p.r - p.l - 1, p.b - p.t - 1) }
      s.strokeStyle = '#1e6bd6'
      for (const x of new Set(pix.flatMap((p) => [p.l, p.r]))) { if (pix.filter((p) => p.l === x || p.r === x).length < 2) continue; s.beginPath(); s.moveTo(W + 16 + x + 0.5, 0); s.lineTo(W + 16 + x + 0.5, c.height); s.stroke() }
      s.strokeStyle = '#0a8a4a'; s.beginPath(); s.moveTo(W + 16 + ox - 12, oy); s.lineTo(W + 16 + ox + 12, oy); s.moveTo(W + 16 + ox, oy - 12); s.lineTo(W + 16 + ox, oy + 12); s.stroke()
      s.fillStyle = '#111'; s.font = '13px monospace'
      s.fillText(`ink box ${boxErr.toFixed(1)}px · overlap ${overlap} · min gap ${minGap === 1e9 ? '-' : minGap} · centre ${centreErr.toFixed(1)}px`, W + 28, c.height - 14)
      image = sheet.toDataURL('image/jpeg', 0.88)
    }
    out.push({ id: c.id, centred: c.centred, ladderErr, boxErr, overlap, minGap, centreErr, relErr: c.relErr, image, clearOk: minGap >= STEP_TIGHT - 2 })
  }
  return out
}, { cases, wantImages: !!outDir, STEP_TIGHT: STEP.tight })
await browser.close()

let ok = process.exitCode !== 1
const worst = { box: 0, centre: 0, rel: 0, ladder: 0 }
for (const r of results) {
  worst.box = Math.max(worst.box, r.boxErr); worst.centre = Math.max(worst.centre, r.centred ? r.centreErr : 0); worst.rel = Math.max(worst.rel, r.relErr); worst.ladder = Math.max(worst.ladder, r.ladderErr)
  const fails = [r.boxErr > TOL && `ink box off ${r.boxErr.toFixed(1)}px`, r.overlap > 0 && `${r.overlap} px overlap`, !r.clearOk && `gap ${r.minGap}px < tight`, r.centred && r.centreErr > TOL && `centre off ${r.centreErr.toFixed(1)}px`, r.relErr > TOL && `relation off ${r.relErr.toFixed(1)}px`, r.ladderErr > 2 * TOL && `ladder level off ${r.ladderErr.toFixed(1)}px`].filter(Boolean)
  if (fails.length) { ok = false; console.log(`FAIL ${r.id}: ${fails.join(', ')}`) }
  if (outDir && r.image) { mkdirSync(outDir, { recursive: true }); writeFileSync(join(outDir, `${r.id}.jpg`), Buffer.from(r.image.split(',')[1], 'base64')) }
}
console.log(`${results.length} engine type posters (${TYPE_POSTERS.join(', ')}; page ${PAGE}px short side): worst ink box ${worst.box.toFixed(1)}px, centre ${worst.centre.toFixed(1)}px, relation ${worst.rel.toFixed(2)}px, ladder level ${worst.ladder.toFixed(1)}px`)
if (!ok) process.exit(1)
console.log('verify:type-posters ok')
