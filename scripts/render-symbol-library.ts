/**
 * Renders the Micrographics supporting-graphics library to one PNG, for review: every symbol
 * with its code and family, the monogram frames, arrangements and seals, and the signboards in
 * the label and HUD flavours.
 * Usage: tsx scripts/render-symbol-library.ts <out.png>
 */
import { writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createRng } from '../src/engine/rng'
import { getFace, loadFaces } from '../src/tools/layout/face'
import type { Block, ModuleContext } from '../src/tools/micrographics/modules'
import { monogram, MONOGRAM_ARRANGEMENTS, MONOGRAM_FRAMES, SEAL_KINDS } from '../src/tools/micrographics/monogram'
import { sign, SIGN_STYLES } from '../src/tools/micrographics/sign'
import { drawSymbol, SYMBOL_FAMILIES, SYMBOLS, symbolDeck } from '../src/tools/micrographics/symbols'
import { TextKit } from '../src/tools/micrographics/text'
import { readToolAsset } from './toolAssets'

const out = process.argv[2]
if (!out) throw new Error('usage: render-symbol-library <out.png>')
await loadFaces(['mono', 'monoBold', 'monoLight', 'hanSans', 'hanSong', 'hanText', 'hanTextBold', 'hanTextLight'], readToolAsset)
// Label sheets set display Han in 黑体, HUD sheets in Song (as the tool does).
const kit = (display: 'hanSans' | 'hanSong') => new TextKit({ regular: getFace('mono')!, bold: getFace('monoBold')!, light: getFace('monoLight')!, hanDisplay: getFace(display)!, hanText: getFace('hanText'), hanTextBold: getFace('hanTextBold'), hanTextLight: getFace('hanTextLight'), displayFrom: 16 * 1.4 })
const sans = kit('hanSans')
const song = kit('hanSong')
let text = sans
const ink = '#151515'
const ground = '#F4F2EC'
const dark = '#0D1110'
const phosphor = '#D5E4D8'
const width = 1600
const cell = 120
const cols = 12
const s = 44
let y = 90
let body = text.draw('AXIS STUDIO · MICROGRAPHICS SUPPORTING GRAPHICS', 60, 60, 22, { bold: true })

for (const family of SYMBOL_FAMILIES) {
  const marks = SYMBOLS.filter((symbol) => symbol.family === family)
  body += text.draw(family.toUpperCase(), 60, y + 24, 12, { bold: true })
  y += 40
  marks.forEach((symbol, i) => {
    const x = 60 + (i % cols) * cell
    const top = y + Math.floor(i / cols) * cell
    body += drawSymbol(symbol, x + (cell - s) / 2 - 10, top + 14, s, 1.4, ground)
    body += text.draw(`S-${String(SYMBOLS.indexOf(symbol) + 1).padStart(2, '0')}`, x + cell / 2 - 10, top + 80, 10, { bold: true, anchor: 'middle' })
    body += text.draw(symbol.id, x + cell / 2 - 10, top + 96, 9, { anchor: 'middle' })
  })
  y += Math.ceil(marks.length / cols) * cell + 10
}

const names = [
  ['台灯', 'TABLE LAMP'],
  ['灯笼', 'LANTERN'],
  ['相机', 'CAMERA'],
  ['甜甜圈', 'DONUT'],
  ['椅子', 'CHAIR'],
  ['运动鞋', 'SNEAKER'],
  ['饭团', 'ONIGIRI'],
  ['吊灯', 'PENDANT'],
] as const
const context = (seed: number, flavor: 'label' | 'hud', script: 'en' | 'zh' | 'mix', background: string) => {
  text = flavor === 'hud' ? song : sans
  const [zh, en] = names[(seed - 1) % names.length]
  const rng = createRng(seed * 977)
  return {
    text,
    u: 1.4,
    ink: flavor === 'hud' ? phosphor : ink,
    accent: flavor === 'hud' ? '#9BFF5C' : '#E0451F',
    background,
    rng,
    flavor,
    script,
    symbols: symbolDeck(rng.next),
    info: { nameZh: zh, nameEn: en, seed, edition: 'No.0001', engine: 'micrographics@1', canvas: { width: 1600, height: 2000 } },
  } as unknown as ModuleContext
}

/** Lays blocks out in rows across the sheet, under a heading. */
function row(title: string, blocks: Block[], fill: string) {
  body += text.draw(title, 60, y + 24, 12, { bold: true, fill })
  y += 50
  let x = 60
  let rowH = 0
  for (const block of blocks) {
    if (x + block.w > width - 60) {
      x = 60
      y += rowH + 36
      rowH = 0
    }
    body += `<g transform="translate(${x} ${y})" fill="${fill}">${block.draw(1).replaceAll('currentColor', fill)}</g>`
    x += block.w + 36
    rowH = Math.max(rowH, block.h)
  }
  y += rowH + 40
}

const frameFor = ['circle', 'rounded', 'hexagon', 'octagon', 'notched', 'bracket', 'shield', 'capsule'] as const
row(`MONOGRAM FRAMES (${MONOGRAM_FRAMES.length})`, MONOGRAM_FRAMES.map((frame, i) => monogram(context(i + 1, 'label', 'en', ground), { frame, arrangement: MONOGRAM_ARRANGEMENTS[i % MONOGRAM_ARRANGEMENTS.length] })), ink)
row(`MONOGRAM ARRANGEMENTS (${MONOGRAM_ARRANGEMENTS.length})`, MONOGRAM_ARRANGEMENTS.map((arrangement, i) => monogram(context(i + 3, 'label', 'en', ground), { frame: frameFor[i], arrangement })), ink)
row(`SEALS (${SEAL_KINDS.length})`, SEAL_KINDS.flatMap((seal, i) => [monogram(context(i + 1, 'label', 'zh', ground), { seal }), monogram(context(i + 4, 'label', 'zh', ground), { seal })]), ink)
row('SIGNS · LABEL', SIGN_STYLES.flatMap((style, i) => [sign(context(i + 1, 'label', 'zh', ground), style), sign(context(i + 9, 'label', 'mix', ground), style)]), ink)

// The HUD signs on a dark band.
y = Math.ceil(y)
const top = y
body += '<!--dark-->'
row('SIGNS · HUD NEON', SIGN_STYLES.flatMap((style, i) => [sign(context(i + 2, 'hud', 'zh', dark), style), sign(context(i + 12, 'hud', 'mix', dark), style)]), phosphor)
body = body.replace('<!--dark-->', `<rect x="0" y="${top}" width="${width}" height="${y - top}" fill="${dark}" />`)

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${y}" viewBox="0 0 ${width} ${y}"><defs>${sans.defs()}${song.defs()}</defs><rect width="100%" height="100%" fill="${ground}" /><g fill="${ink}">${body.replaceAll('currentColor', ink)}</g></svg>`
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})
const page = await browser.newPage({ viewport: { width, height: Math.ceil(y) } })
await page.setContent(`<body style="margin:0">${svg}</body>`)
await writeFile(out, await page.screenshot({ fullPage: true }))
await browser.close()
console.log(`${SYMBOLS.length} symbols, ${MONOGRAM_FRAMES.length} frames × ${MONOGRAM_ARRANGEMENTS.length} arrangements, ${SEAL_KINDS.length} seals, ${SIGN_STYLES.length} signs → ${out}`)
