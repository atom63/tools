#!/usr/bin/env node
// Checks the type of a page that has flat shapes: small text that a shape's edge cuts or crowds, type that vanishes into
// a shape of its own colour, texts that overlap, and how empty the page is. It reads the page; `axis render` draws it.
//
//   node .claude/skills/poster-layout/check-type.mjs --lines                     the 4:5 grid's columns and rows in px
//   node .claude/skills/poster-layout/check-type.mjs a.axis.json… [--boxes]      --boxes: where each text's ink stands
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const files = args.filter((arg) => !arg.startsWith('--'))

if (args.includes('--lines')) {
  const step = (n, span) => (i) => { const cell = (span - (n - 1) * 32) / n; const from = 96 + i * (cell + 32); return `${i + 1}: ${Math.round(from)}-${Math.round(from + cell)}` }
  console.log(`1600 x 2000, 12 columns, 15 rows, margin 96, gutter 32
columns  ${Array.from({ length: 12 }, (_, i) => step(12, 1408)(i)).join('  ')}
rows     ${Array.from({ length: 15 }, (_, i) => step(15, 1808)(i)).join('  ')}`)
  process.exit(0)
}
if (!files.length) throw new Error('Give one or more page files, or --lines.')

/** Runs in the browser. Four drawings of the page: the ground, the shapes on it, the type without the shapes, and all of it. */
async function look({ drawings, sizes, width, height }) {
  const [wide, high] = [width / 2, height / 2]
  const pixels = async (source, w = wide, h = high) => {
    const image = new Image()
    image.src = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml' }))
    await image.decode()
    const context = new OffscreenCanvas(w, h).getContext('2d')
    context.drawImage(image, 0, 0, w, h)
    return context.getImageData(0, 0, w, h).data
  }
  document.body.innerHTML = drawings.type
  const boxes = [...document.querySelectorAll('[data-element]')].map((g) => { const b = g.getBoundingClientRect(); return { id: g.dataset.element, x: b.x, y: b.y, r: b.right, b: b.bottom } })
  const [ground, shapes, type, all] = await Promise.all([drawings.ground, drawings.shapes, drawings.type, drawings.all].map((source) => pixels(source)))
  const apart = (a, i, b, j) => Math.abs(a[i] - b[j]) + Math.abs(a[i + 1] - b[j + 1]) + Math.abs(a[i + 2] - b[j + 2]) > 90
  const trouble = []
  for (const { id, x, y, r, b } of boxes) {
    const over = (pad, visit) => {
      for (let v = Math.max(0, Math.floor((y - pad) / 2)); v < Math.min(high, (b + pad) / 2); v++) for (let h = Math.max(0, Math.floor((x - pad) / 2)); h < Math.min(wide, (r + pad) / 2); h++) visit((v * wide + h) * 4)
    }
    let [ink, seen] = [0, 0]
    over(0, (i) => { if (apart(type, i, ground, i)) { ink++; if (apart(all, i, shapes, i)) seen++ } })
    // Thin strokes lose up to a sixth of their pixels to soft edges.
    if (seen < ink * 0.7) trouble.push(`${id}: ${Math.round((1 - seen / ink) * 100)}% of it has the colour of what is behind it`)
    if (sizes[id] > 120) continue
    const cut = (pad) => { let [first, found] = [-1, false]; over(pad, (i) => { if (first < 0) first = i; else if (apart(shapes, i, shapes, first)) found = true }); return found }
    if (cut(0)) trouble.push(`${id}: an edge of a shape runs through it`)
    else if (cut(16)) trouble.push(`${id}: an edge of a shape is less than 16 px away`)
  }
  for (const [i, p] of boxes.entries()) for (const q of boxes.slice(i + 1)) {
    if (Math.min(p.r, q.r) - Math.max(p.x, q.x) > 1 && Math.min(p.b, q.b) - Math.max(p.y, q.y) > 1) trouble.push(`${p.id} and ${q.id} overlap`)
  }
  const small = await pixels(drawings.all, 400, 560)
  let flat = 0
  for (let row = 0; row < 28; row++) for (let column = 0; column < 20; column++) {
    let [low, top] = [255, 0]
    for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) { const i = ((row * 20 + y) * 400 + column * 20 + x) * 4; const l = small[i] * 0.3 + small[i + 1] * 0.59 + small[i + 2] * 0.11; low = Math.min(low, l); top = Math.max(top, l) }
    if (top - low < 26) flat++
  }
  return { boxes, trouble, empty: flat / 560 }
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const folder = mkdtempSync(join(tmpdir(), 'check-type-'))
const pages = files.map((file) => JSON.parse(readFileSync(file, 'utf8')))
const keep = { ground: () => false, shapes: ({ shape }) => shape, type: ({ text }) => text, all: () => true }
const parts = pages.flatMap((page, n) => Object.entries(keep).map(([name, test]) => {
  const { paper: _paper, effects: _effects, timeline: _timeline, ...still } = page
  const elements = page.elements.filter(test)
  // A page has to hold something: a text without ink draws the ground alone.
  const path = join(folder, `${n}-${name}.axis.json`)
  writeFileSync(path, JSON.stringify({ ...still, elements: elements.length ? elements : [{ id: 'nothing', text: '.', size: 16, frame: { x: -500, y: -500, w: 50, h: 50 } }], output: { svg: true, png: false } }))
  return path
}))
let failed = false
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || process.env.PW_CHROMIUM || undefined })
try {
  execFileSync('node', [join(root, 'bin/axis.mjs'), 'render', ...parts, '--out', folder], { stdio: ['ignore', 'ignore', 'inherit'] })
  for (const [n, page] of pages.entries()) {
    const drawings = Object.fromEntries(Object.keys(keep).map((name) => [name, readFileSync(join(folder, `${n}-${name}.svg`), 'utf8')]))
    const [width, height] = ['width', 'height'].map((side) => Number(drawings.all.match(new RegExp(`<svg[^>]* ${side}="(\\d+)"`))[1]))
    const tab = await browser.newPage({ viewport: { width, height } })
    await tab.setContent('<style>body{margin:0}svg{display:block}</style>')
    const texts = page.elements.filter(({ text }) => text)
    const { boxes, trouble, empty } = await tab.evaluate(look, { drawings, width, height, sizes: Object.fromEntries(texts.map(({ id, size }) => [id, size ?? 160])) })
    await tab.close()
    failed ||= trouble.length > 0
    const sizes = [...new Set(texts.map(({ size }) => size ?? 160))].sort((a, b) => b - a)
    console.log(`${basename(files[n])}
  sizes  ${sizes.map((size) => `${size} (${((size / width) * 100).toFixed(1)}%)`).join('  ')}   texts ${texts.length}   empty ${Math.round(empty * 100)}%
  type   ${trouble.join('\n         ') || 'clear of every edge, readable, no overlap'}`)
    if (args.includes('--boxes')) for (const { id, x, y, r, b } of boxes) console.log(`  ${id.padEnd(12)} ink x ${Math.round(x)}-${Math.round(r)}  y ${Math.round(y)}-${Math.round(b)}`)
  }
} finally {
  await browser.close()
  rmSync(folder, { recursive: true, force: true })
}
if (failed) process.exitCode = 1
