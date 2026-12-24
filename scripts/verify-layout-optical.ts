// Optical verification of the type-only poster generator (docs/LAYOUT_OPTICAL.md).
// Generates posters from the interlock profile, places every element by its measured ink, then re-measures the
// rendered pixels: alignment, ink-to-ink gaps and the optical centre must land within 2px, and no two
// elements may come closer than one tight step. A box-only layout of the same plans is the negative
// control: the verifier must catch it. `--out <dir>` writes poster + overlay pairs for review.
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const outArg = process.argv.indexOf('--out')
const outDir = outArg > 0 ? resolve(process.argv[outArg + 1]) : null
const COPY = [
  { id: 'short', words: ['夜', '读'], latin: 'Reading After Dark', meta: ['书店二楼', '每周五 20:00'], date: '2026.12.04 — 12.25' },
  { id: 'mid', words: ['城', '市', '更新', '计划'], latin: 'Light & Matter', meta: ['ATOM63', '城市系列'], date: '2026.12.16 — 01.20' },
  { id: 'long', words: ['一把', '椅子', '在', '时间里', '慢慢', '变长'], latin: 'A Chair, Pulled Through Time', meta: ['ATOM63', '图像拉伸'], date: '2026.03.08 — 03.25' },
]
const PER_COPY = 6
type Copy = (typeof COPY)[number]
interface Verdict { pass: boolean; alignErr: number; gapErr: number; centreErr: number; minClear: number; overlapPx: number }
interface OpticalApi {
  ready: Promise<void>
  plan(copy: Copy, seed: number, face: 'serif' | 'sans'): object
  solve(plan: object, copy: Copy, mode: 'ink' | 'box', width: number): object | null
  verify(solution: object): Verdict
  pair(solution: object, verdict: Verdict, palette: object): string
}
type OpticalWindow = Window & { API: OpticalApi }

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})
const page = await browser.newPage()
await page.goto(pathToFileURL(join(here, 'layout-optical', 'generator.html')).href)
await page.evaluate(() => (window as unknown as OpticalWindow).API.ready)
const result = await page.evaluate(({ COPY, PER_COPY, wantImages }) => {
  const A = (window as unknown as OpticalWindow).API, pal = { bg: '#F2F0EA', ink: '#141414', ac: '#E0402A' }
  return COPY.map((copy, ci) => {
    let solved = 0, passed = 0, boxCaught = 0, boxSolved = 0
    const fails: string[] = [], images: { name: string; data: string }[] = []
    for (let k = 0; k < 600 && passed < PER_COPY; k++) {
      const face = k % 2 ? 'sans' : 'serif'
      const p = A.plan(copy, 4000 + ci * 1000 + k, face)
      const ink = A.solve(p, copy, 'ink', 0.58 * 800); if (!ink) continue
      solved++
      const v = A.verify(ink)
      if (!v.pass) { fails.push(`${copy.id}#${k} align ${v.alignErr.toFixed(1)} gap ${v.gapErr.toFixed(1)} centre ${v.centreErr.toFixed(1)} clear ${v.minClear.toFixed(1)} overlap ${v.overlapPx}`); continue }
      passed++
      const box = A.solve(JSON.parse(JSON.stringify(p)), copy, 'box', 0.58 * 800)
      if (box) { boxSolved++; const vb = A.verify(box); if (!vb.pass) boxCaught++; if (wantImages && passed <= 2) images.push({ name: `${copy.id}-${passed}-box`, data: A.pair(box, vb, pal) }) }
      if (wantImages) images.push({ name: `${copy.id}-${passed}-ink`, data: A.pair(ink, v, pal) })
    }
    return { id: copy.id, solved, passed, fails, boxSolved, boxCaught, images }
  })
}, { COPY, PER_COPY, wantImages: !!outDir })
await browser.close()

let ok = true
for (const r of result) {
  console.log(`${r.id}: ${r.passed}/${r.solved} solved posters pass optical verification; box-only control caught ${r.boxCaught}/${r.boxSolved}`)
  if (r.fails.length) { ok = false; for (const f of r.fails) console.log(`  FAIL ${f}`) }
  if (r.passed < PER_COPY) { ok = false; console.log(`  FAIL only ${r.passed} passing posters, need ${PER_COPY}`) }
  if (r.boxSolved && r.boxCaught === 0) { ok = false; console.log('  FAIL the verifier caught no box-only layout: it is not measuring ink') }
  if (outDir) { mkdirSync(outDir, { recursive: true }); for (const im of r.images) writeFileSync(join(outDir, `${im.name}.jpg`), Buffer.from(im.data.split(',')[1], 'base64')) }
}
if (outDir) console.log(`pairs written to ${outDir}`)
if (!ok) process.exit(1)
console.log('verify:layout-optical ok')
