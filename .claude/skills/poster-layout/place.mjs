#!/usr/bin/env node
// Places text by its ink. A dense page has 20 to 100 texts, too many to line up by frame: write where the ink should stand,
// and this measures it and sets the frames.
//
//   node .claude/skills/poster-layout/place.mjs draft.json… --out <folder>
//
// A draft is a page file (axis/2) whose texts may carry `at` instead of a `frame`, in page px:
//   { "id": "title", "text": "趁热", "face": "hanGlow", "at": { "left": 56, "top": 60, "width": 1080 } }
// `left`, `right` or `centerX`, and `top`, `bottom` or `centerY`, name an edge or the middle of the ink. `width` sets the size
// so that the ink is that wide. `below` (the id of a text) with `gap` stands it under that text's ink instead of `top`.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const args = process.argv.slice(2)
const out = args.indexOf('--out')
if (out < 0 || !args[out + 1]) throw new Error('Give a folder: --out <folder>.')
const folder = resolve(args[out + 1])
const drafts = args.filter((_, i) => i !== out && i !== out + 1)
if (!drafts.length) throw new Error('Give one or more drafts.')

const axis = join(resolve(dirname(fileURLToPath(import.meta.url)), '../../..'), 'bin/axis.mjs')
const sizes = { '4:5': [1600, 2000], '3:4': [1600, 2134], '1:1': [1600, 1600], '16:9': [2844, 1600], '9:16': [1600, 2844] }

/** The ink of every element, as `axis inspect` measures it. It ends with 1 when a page has faults, which a draft does. */
function measure(file, [wide, high]) {
  const { stdout, stderr } = spawnSync('node', [axis, 'inspect', file], { encoding: 'utf8', maxBuffer: 1 << 26 })
  const number = '(-?[\\d.]+)'
  const lines = [...stdout.matchAll(new RegExp(`^  (\\S+): left ${number}, right ${number}, top ${number}, bottom ${number}`, 'gm'))]
  if (!lines.length) throw new Error(`${basename(file)} could not be measured:\n${stdout}${stderr}`)
  return new Map(lines.map(([, id, left, right, top, bottom]) => [id, { left: +left, right: wide - right, top: +top, bottom: high - bottom }]))
}

for (const draft of drafts) {
  const page = JSON.parse(readFileSync(draft, 'utf8'))
  const size = sizes[page.canvas ?? '4:5']
  const file = join(folder, basename(draft).replace(/(\.axis)?\.json$/, '.axis.json'))
  if (file === resolve(draft)) throw new Error('--out must not be the folder of the draft: the draft keeps the `at`s.')
  mkdirSync(folder, { recursive: true })

  const wanted = new Map()
  for (const element of page.elements) {
    // Photos are named from the page file's folder.
    for (const input of Object.values(element.inputs ?? {})) {
      if (input?.file && !input.file.startsWith('data:')) input.file = relative(folder, resolve(dirname(draft), input.file))
    }
    if (!element.at) continue
    const { at } = element
    delete element.at
    wanted.set(element.id, at)
    const turned = page.overrides?.[element.id]?.rotate
    const room = turned && !element.align ? 3000 : 1400
    element.align ??= turned ? 'center' : at.width ? 'start' : at.right !== undefined ? 'end' : at.centerX !== undefined ? 'center' : 'start'
    if (element.vertical) delete element.align
    if (turned) element.anchor = 'center'
    // Room for any line without a break; only the ink counts, and it is moved into place below.
    element.frame ??= turned ? { x: (size[0] - room) / 2, y: (size[1] - room) / 2, w: room, h: room } : { x: 50, y: 50, w: at.width ? 6000 : size[0] - 100, h: size[1] - 100 }
  }
  const save = () => writeFileSync(file, `${JSON.stringify(page, null, 2)}\n`)
  const ink = (boxes, id) => { const box = boxes.get(id); if (!box) throw new Error(`${basename(draft)}: "${id}" has no ink`); return box }

  save()
  // Twice: side bearings do not grow in step with the ink when a size is rounded.
  for (let pass = 0; pass < 2 && [...wanted.values()].some((at) => at.width); pass++) {
    const boxes = measure(file, size)
    for (const element of page.elements) {
      const width = wanted.get(element.id)?.width
      if (!width) continue
      const { left, right } = ink(boxes, element.id)
      element.size = Math.round((element.size ?? 160) * (width / (right - left)) * 10) / 10
    }
    save()
  }

  const boxes = measure(file, size)
  for (const element of page.elements) {
    const at = wanted.get(element.id)
    if (!at) continue
    const box = ink(boxes, element.id)
    const top = at.below ? ink(boxes, at.below).bottom + (at.gap ?? 16) : at.top
    const dx = at.left !== undefined ? at.left - box.left : at.right !== undefined ? at.right - box.right : at.centerX !== undefined ? at.centerX - (box.left + box.right) / 2 : 0
    const dy = top !== undefined ? top - box.top : at.bottom !== undefined ? at.bottom - box.bottom : at.centerY !== undefined ? at.centerY - (box.top + box.bottom) / 2 : 0
    element.frame.x = Math.round(element.frame.x + dx)
    element.frame.y = Math.round(element.frame.y + dy)
    // Later texts may stand below this one.
    boxes.set(element.id, { left: box.left + dx, right: box.right + dx, top: box.top + dy, bottom: box.bottom + dy })
  }
  save()

  const texts = page.elements.filter(({ text }) => text)
  const levels = [...new Set(texts.map(({ size: each }) => Math.round(each ?? 160)))].sort((a, b) => b - a)
  console.log(`${basename(file)}  texts ${texts.length}   sizes ${levels.length} (${levels[0]} to ${levels.at(-1)})   faces ${new Set(texts.map(({ face }) => face ?? 'grotesk')).size}`)
}
