/**
 * The layout editor in Chromium, with the hand on it: frames are drawn, moved, stretched and turned with the
 * mouse and the keyboard, and what was asked for is read back from the page the browser keeps. The exported
 * SVG must be the one the CLI's renderer makes of the exported file.
 */
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, type Download } from 'playwright'
import { createServer } from 'vite'
import { run as runAxis } from '../cli/main'
import { frameRect, pageGrid } from '../src/page/grid'
import { resolvePage } from '../src/page/resolve'
import { describe, readSegments } from '../src/page/segments'
import type { AxisPage, Frame, ShapeElement } from '../src/page/types'
import { tools } from '../src/tools'
import { RATIO_SIZES } from '../src/tools/ratios'
import { typeOnRoles } from './typeRoles'

const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
await server.listen()
const url = server.resolvedUrls!.local[0]
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || process.env.PW_CHROMIUM || undefined })
const page = await (await browser.newContext({ acceptDownloads: true, locale: 'en-US', viewport: { width: 1440, height: 900 } })).newPage()
const errors: string[] = []
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text())
})
page.on('pageerror', (error) => errors.push(error.message))

/** A step is done, and the text on the screen it ends on is on the type scale. */
const ok = async (what: string) => {
  await typeOnRoles(page, what)
  console.log(`ok ${what}`)
}
const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
/** Opens a section of the library. */
const rail = page.locator('.studio-rail')
async function library(name: string) {
  const item = rail.getByRole('button', { name, exact: true })
  // Picked again, an open section closes.
  if ((await item.getAttribute('aria-pressed')) !== 'true') await item.click()
}
const settingsToggle = page.locator('.top-bar').getByRole('button', { name: 'All settings' })
const layerNamed = (name: string) => page.locator('.layout-layer__name').filter({ hasText: name })
const bar = page.getByRole('group', { name: 'Quick settings' })
const details = page.getByRole('region', { name: 'Settings', exact: true })
/** What the browser keeps of the page the address names; an empty page while it keeps nothing. */
const kept = () =>
  page.evaluate(() => {
    const id = new URLSearchParams(location.hash.split('?')[1]).get('page')
    return (JSON.parse(localStorage.getItem(`axis-studio:page:${id}`) ?? 'null') as { page: unknown } | null)?.page ?? { format: 'axis/2', elements: [] }
  }) as Promise<AxisPage>
/** An item of the page's menu, behind its name. */
async function pageMenu(item: string) {
  await page.locator('.top-bar__crumbs').getByRole('button').click()
  await page.getByRole('menuitem', { name: item, exact: true }).click()
}
const element = async (id: string) => (await kept()).elements.find((item) => item.id === id)
const settled = () => page.waitForFunction(() => document.querySelector('.layout-status')?.textContent !== 'Rendering…' && !document.querySelector('.layout-canvas__waiting'), undefined, { timeout: 90_000 })

/** Canvas px to the window, through the SVG's own matrix. */
const onScreen = (x: number, y: number) =>
  page.evaluate(
    ([x, y]) => {
      const svg = document.querySelector<SVGSVGElement>('.layout-canvas__svg')!
      const at = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM()!)
      return { x: at.x, y: at.y }
    },
    [x, y],
  )
async function drag(from: [number, number], to: [number, number], keys: string[] = []) {
  const [a, b] = [await onScreen(...from), await onScreen(...to)]
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  for (const key of keys) await page.keyboard.down(key)
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2)
  await page.mouse.move(b.x, b.y)
  await page.mouse.up()
  for (const key of keys) await page.keyboard.up(key)
}
const luminance = (rgb: number[]) => {
  const [r, g, b] = rgb.map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const grid = pageGrid('4:5')!
const centre = (column: number, row: number): [number, number] => {
  const { x, y, w, h } = frameRect(grid, { columns: [column, column], rows: [row, row] })
  return [x + w / 2, y + h / 2]
}
const edges = (frame: Frame) => {
  const { x, y, w, h } = frameRect(grid, frame)
  return { left: x, top: y, right: x + w, bottom: y + h, middle: x + w / 2, centre: y + h / 2 }
}

try {
  await page.goto(`${url}#/layout`)
  await page.getByText('Choose a graphic or text').waitFor({ timeout: 90_000 })
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    const [text, ground] = await page.getByText('Choose a graphic or text').evaluate((hint) => {
      const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d')!
      // The page under the hint is drawn near white: a hint with no ground of its own stands on that.
      const own = getComputedStyle(hint.parentElement!).backgroundColor
      return [getComputedStyle(hint).color, own === 'rgba(0, 0, 0, 0)' ? '#f7f6f2' : own].map((colour) => {
        pen.fillStyle = colour
        pen.fillRect(0, 0, 1, 1)
        return [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3)
      })
    })
    const [a, b] = [luminance(text), luminance(ground)]
    const contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
    assert.ok(contrast >= 4.5, `${colorScheme}: the hint on an empty page reads at ${contrast.toFixed(2)}:1`)
  }
  await page.emulateMedia({ colorScheme: null })
  await ok('the hint on an empty page is readable in light and dark')

  // Draw text, and add a picture from the library.
  await page.keyboard.press('t')
  await drag(centre(2, 2), centre(7, 4))
  assert.deepEqual((await element('text'))?.frame, { columns: [2, 7], rows: [2, 4] })
  await page.getByLabel('Words', { exact: true }).fill('Echo on Site')
  await page.keyboard.press('Escape')
  await page.locator('.context-bar__typing').waitFor({ state: 'hidden' })
  const shelf = (name: string) => page.getByRole('region', { name, exact: true })
  await shelf('Photo Glyph').locator('.preset-card').first().click()
  // The largest block of the page the text leaves free.
  assert.deepEqual((await element('photo-glyph'))?.frame, { columns: [1, 12], rows: [5, 15] })
  await page.keyboard.press('f')
  // Drawn backwards, from the last corner to the first.
  await drag(centre(10, 12), centre(4, 6))
  assert.deepEqual((await element('photo-glyph'))?.frame, { columns: [4, 10], rows: [6, 12] })
  await settled()
  await ok('text is drawn on the grid, and a picture from the library goes where there is room')

  // Move, stretch, turn, leave the grid.
  await drag(centre(7, 9), centre(5, 10))
  assert.deepEqual((await element('photo-glyph'))?.frame, { columns: [2, 8], rows: [7, 13] })
  const box = edges({ columns: [2, 8], rows: [7, 13] })
  await drag([box.right, box.bottom], centre(12, 15))
  const stretched = (await element('photo-glyph'))?.frame as { columns: number[]; rows: number[] }
  assert.deepEqual([stretched.columns[0], stretched.rows[0]], [2, 7])
  assert.ok(stretched.columns[1] > 10 && stretched.rows[1] > 13, `stretched to ${JSON.stringify(stretched)}`)
  await page.keyboard.press('Control+z')
  assert.deepEqual((await element('photo-glyph'))?.frame, { columns: [2, 8], rows: [7, 13] })
  await page.keyboard.press('Control+Shift+z')
  assert.deepEqual((await element('photo-glyph'))?.frame, stretched)
  await page.keyboard.press('Control+z')
  await ok('a frame moves and stretches by whole columns and rows, and undo takes one drag back')

  const zoom = (await onScreen(1, 0)).x - (await onScreen(0, 0)).x
  await drag([box.middle, box.top - 24 / zoom], [box.right + 200, box.centre])
  assert.equal((await kept()).overrides?.['photo-glyph']?.rotate, 90)
  await page.keyboard.press('Control+z')
  assert.equal((await kept()).overrides, undefined)
  await drag([box.middle, box.centre], [box.middle + 41, box.centre - 30], ['Alt'])
  const free = (await element('photo-glyph'))?.frame as { x: number; y: number }
  const start = frameRect(grid, { columns: [2, 8], rows: [7, 13] })
  // A screen px is a few canvas px.
  assert.ok(Math.abs(free.x - start.x - 41) < 4 && Math.abs(free.y - start.y + 30) < 4, `free frame ${JSON.stringify(free)}`)
  await settingsToggle.click()
  await details.getByRole('button', { name: 'Back to the grid' }).click()
  await details.getByRole('button', { name: 'Close' }).click()
  await details.waitFor({ state: 'detached' })
  assert.deepEqual((await element('photo-glyph'))?.frame, { columns: [2, 8], rows: [7, 13] })
  await ok('the turning handle steps by 15°, and Alt takes a frame off the grid')

  // Keyboard, after a press on the canvas; Escape gives a drag up.
  const [sx, sy] = centre(4, 3)
  await page.mouse.click(...(Object.values(await onScreen(sx - 200, sy - 150)) as [number, number]))
  await library('Layers')
  await layerNamed('Echo on Site').click()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowLeft')
  assert.deepEqual((await element('text'))?.frame, { columns: [1, 6], rows: [3, 5] })
  const [a, b] = [await onScreen(...centre(3, 4)), await onScreen(...centre(9, 9))]
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(b.x, b.y)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  assert.deepEqual((await element('text'))?.frame, { columns: [1, 6], rows: [3, 5] })
  await page.keyboard.press('Control+d')
  assert.deepEqual((await kept()).elements.map(({ id }) => id), ['text', 'text-2', 'photo-glyph'])
  await page.keyboard.press('Delete')
  assert.deepEqual((await kept()).elements.map(({ id }) => id), ['text', 'photo-glyph'])
  await ok('arrows move by a cell, Escape gives a drag up, copy and delete work')

  // Zoomed in under the pointer, the hand still lands where it points.
  const spot = await onScreen(...centre(5, 10))
  await page.mouse.move(spot.x, spot.y)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -60)
  await page.keyboard.up('Control')
  await page.waitForFunction((was) => document.querySelector('.layout-canvas__percent')?.textContent !== was, `${Math.round(zoom * 100)}%`)
  const after = await onScreen(...centre(5, 10))
  assert.ok(Math.hypot(after.x - spot.x, after.y - spot.y) < 1, 'zooming moved the point under the pointer')
  await drag(centre(5, 10), centre(6, 10))
  assert.deepEqual((await element('photo-glyph'))?.frame, { columns: [3, 9], rows: [7, 13] })
  await page.keyboard.press('Control+z')
  await button(/^Zoom/).click()
  await page.getByRole('menuitem', { name: 'Fit to window' }).click()
  await ok('zooming keeps the point under the pointer, and a drag still follows the hand')

  // A frame too low for its text says so.
  await layerNamed('Echo on Site').click()
  // A number typed after Tab takes the old one's place.
  await bar.locator('.color-swatches [aria-pressed="true"]').focus()
  await page.keyboard.press('Tab')
  await page.keyboard.type('900')
  await page.keyboard.press('Tab')
  assert.equal((await element('text') as { size?: number }).size, 900)
  await page.locator('.layout-notices').getByText('taller than its frame').waitFor()
  await page.getByLabel('Size', { exact: true }).fill('120')
  await page.keyboard.press('Tab')
  await page.locator('.layout-notices').waitFor({ state: 'detached' })
  await ok('text that does not fit its frame is reported')

  // The controls. A sum is worked out; pointing at a choice shows it and keeps nothing; one drag is one step back.
  {
    const undoOnce = async () => page.keyboard.press('Control+z')
    const textNow = async () => (await element('text')) as Record<string, unknown>
    const start = await textNow()
    await page.getByLabel('Size', { exact: true }).fill('*1.5')
    await page.keyboard.press('Enter')
    assert.equal((await textNow()).size, 180)
    await page.locator('.layout-canvas__svg').focus()
    await undoOnce()
    assert.equal((await textNow()).size, 120)
    const drawnText = () => page.locator('.layout-canvas__svg [data-element="text"]').innerHTML()
    await button(/^Typeface:/).click()
    const shownBefore = await drawnText()
    await page.locator('.chooser__option[data-value="poppins"]').hover()
    await page.waitForFunction((before) => document.querySelector('.layout-canvas__svg [data-element="text"]')?.innerHTML !== before, shownBefore)
    assert.deepEqual(await textNow(), start, 'pointing at a typeface keeps it')
    await page.keyboard.press('Escape')
    await page.waitForFunction((before) => document.querySelector('.layout-canvas__svg [data-element="text"]')?.innerHTML === before, shownBefore)
    await button(/^Typeface:/).click()
    await page.locator('.chooser__option[data-value="poppins"]').click()
    assert.match(String((await textNow()).face), /^poppins/)
    await page.locator('.layout-canvas__svg').focus()
    await undoOnce()
    assert.deepEqual(await textNow(), start)
    await settingsToggle.click()
    const band = (await details.locator('.span-track').first().boundingBox())!
    const [first, last] = ((await textNow()).frame as { columns: [number, number] }).columns
    const cells = 12
    const at = (cell: number) => band.x + (band.width / cells) * cell
    await page.mouse.move(at(last) - 3, band.y + band.height / 2)
    await page.mouse.down()
    await page.mouse.move(at(last - 1) - 3, band.y + band.height / 2, { steps: 4 })
    assert.deepEqual(((await textNow()).frame as { columns: number[] }).columns, [first, last], 'a drag keeps the span before it is let go')
    await page.mouse.up()
    assert.deepEqual(((await textNow()).frame as { columns: number[] }).columns, [first, last - 1])
    await details.getByRole('radiogroup', { name: 'Align' }).scrollIntoViewIfNeeded()
    const pad = (await details.getByRole('radiogroup', { name: 'Align' }).boundingBox())!
    await page.mouse.click(pad.x + pad.width - 4, pad.y + pad.height - 4)
    assert.deepEqual([(await textNow()).align, (await textNow()).anchor], ['end', 'end'])
    await details.getByRole('slider', { name: 'Opacity' }).scrollIntoViewIfNeeded()
    const opacity = (await details.getByRole('slider', { name: 'Opacity' }).boundingBox())!
    await page.mouse.move(opacity.x + opacity.width * 0.9, opacity.y + opacity.height / 2)
    await page.mouse.down()
    await page.mouse.move(opacity.x + opacity.width * 0.5, opacity.y + opacity.height / 2, { steps: 8 })
    await page.mouse.up()
    assert.ok(Math.abs((await kept()).overrides!.text.opacity! - 0.5) < 0.02)
    await page.locator('.layout-canvas__svg').focus()
    await undoOnce()
    assert.equal((await kept()).overrides?.text?.opacity, undefined, 'one drag is one step back')
    await undoOnce()
    await undoOnce()
    assert.deepEqual(await textNow(), start)
    await settingsToggle.click()
    await ok('number, typeface, span and alignment controls: sums, previews, drags and one step back each')
  }

  // A reload brings the page back; its export is the CLI's picture of the exported file.
  const before = await kept()
  await page.reload()
  await page.locator('[data-element="photo-glyph"] image').waitFor({ timeout: 90_000 })
  await settled()
  assert.deepEqual(await kept(), before)
  const downloads: Download[] = []
  page.on('download', (download) => downloads.push(download))
  await page.locator('.tool-export__trigger').click()
  await page.locator('.tool-export').getByRole('button').filter({ hasText: 'Export PNG' }).click()
  await page.waitForTimeout(100)
  for (let waited = 0; downloads.length < 3 && waited < 100; waited += 1) await page.waitForTimeout(100)
  const files = Object.fromEntries(await Promise.all(downloads.map(async (download) => [download.suggestedFilename().split('.').pop(), await download.path()] as const)))
  assert.deepEqual(Object.keys(files).sort(), ['json', 'png', 'svg'])
  const saved = JSON.parse(readFileSync(files.json, 'utf8')) as AxisPage
  const exported = await page.evaluate(() => location.hash)
  assert.deepEqual(resolvePage(saved, tools).issues, [])
  assert.deepEqual(saved.elements, before.elements)
  const folder = mkdtempSync(join(tmpdir(), 'layout-ui-'))
  try {
    const file = join(folder, 'page.axis.json')
    writeFileSync(file, readFileSync(files.json))
    assert.equal(await runAxis(['render', file, '--svg', '--out', folder], { cwd: folder, stdout: () => undefined, stderr: (text) => console.error(text) }), 0)
    assert.equal(readFileSync(files.svg, 'utf8'), readFileSync(join(folder, 'page.svg'), 'utf8'), 'the CLI draws the exported file differently')
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
  await page.keyboard.press('Escape')
  await pageMenu('New page')
  await page.waitForFunction((was) => location.hash !== was, exported)
  assert.deepEqual((await kept()).elements, [])
  await page.locator('input[type=file][accept*=json]').setInputFiles(files.json)
  await page.locator('[data-element="photo-glyph"] image').waitFor({ timeout: 90_000 })
  assert.deepEqual((await kept()).elements, before.elements)
  await ok('the page survives a reload and exports as PNG, SVG and a file the CLI draws the same')

  // A tool's file with type over its picture opens as a page of its own, named by its whole title, and the last one stays.
  const typed = { format: 'axis/1', tool: 'subject-mask', inputs: { subject: { sample: 'pendant' }, 'layout.title': '一盏吊灯' }, parameters: { 'layout.mode': 'overprint', 'palette.preset': 'signal-blue' } }
  await page.locator('input[type=file][accept*=json]').setInputFiles({ name: 'typed.axis.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(typed)) })
  await page.locator('[data-element="subject-mask"] image').waitFor({ timeout: 90_000 })
  const opened = await kept()
  assert.equal(opened.palette, 'signal-blue')
  assert.equal(opened.layout?.title, '一盏吊灯')
  assert.equal(opened.elements.filter((element) => 'tool' in element).length, 1)
  assert.equal(await page.locator('.layout-layer__wrong').count(), 0, 'the words of an old file do not fit their frames')
  await page.waitForFunction(() => document.title === '一盏吊灯 | ATOM63')
  await page.goBack()
  await page.locator('[data-element="photo-glyph"] image').waitFor({ timeout: 90_000 })
  assert.deepEqual((await kept()).elements, before.elements)
  await ok('an old file with type opens as a picture and text')

  // The engine arranges what is on the page.
  await library('Arrange')
  const generate = page.getByRole('region', { name: 'Arrange' })
  const made = async (part: string) => Object.entries((await kept()).layout?.made ?? {}).flatMap(([id, is]) => (is === part ? [id] : []))
  const at = async (pick: number) => {
    await generate.getByRole('status').filter({ hasText: new RegExp(`^${pick} / \\d+$`) }).waitFor({ timeout: 90_000 })
    return kept()
  }
  assert.equal(await generate.getByLabel('Title', { exact: true }).inputValue(), 'Echo on Site')
  await generate.getByLabel('Subtitle').fill('Field notes')
  await generate.getByLabel('Body').fill('A room keeps what was said in it for a little while, and then it lets it go.')
  await generate.getByRole('button', { name: 'Generate' }).click()
  const one = await at(1)
  assert.deepEqual(resolvePage(one, tools).issues, [])
  await library('Layers')
  assert.equal(await page.locator('.layout-layer__wrong').count(), 0, 'generated text does not fit its frame')
  await library('Arrange')
  assert.ok(!one.elements.some(({ id }) => id === 'text'), 'the text the title was read from is still there')
  for (const part of ['title', 'subtitle', 'body']) assert.ok((await made(part)).length, `no ${part} was made`)
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'generated.png') })
  await generate.getByRole('button', { name: 'Next' }).click()
  const two = await at(2)
  assert.notDeepEqual(two.elements, one.elements)
  await generate.getByRole('button', { name: 'Previous' }).click()
  assert.deepEqual((await at(1)).elements, one.elements)
  await generate.getByRole('button', { name: 'Generate' }).click()
  assert.deepEqual((await at(2)).elements, two.elements)
  await page.getByRole('button', { name: 'Undo' }).click()
  assert.deepEqual((await at(1)).elements, one.elements)
  await ok('the page is arranged, and arranged another way, and undo brings the last one back')

  const layer = (name: string) => page.locator('.layout-layer').filter({ hasText: name })
  await library('Layers')
  await layer('Photo Glyph').getByRole('button', { name: 'Lock' }).click()
  await library('Arrange')
  await generate.getByRole('button', { name: 'Next' }).click()
  await at(2)
  assert.deepEqual(await element('photo-glyph'), one.elements.find(({ id }) => id === 'photo-glyph'))
  await library('Layers')
  await layer('A room keeps').getByRole('button', { name: 'Lock' }).click()
  await library('Arrange')
  const [body] = await made('body')
  const held = await element(body)
  await generate.getByRole('button', { name: 'Next' }).click()
  await at(3)
  assert.deepEqual(await element(body), held)
  assert.deepEqual(await made('body'), [body])
  await ok('locked elements stay where they are')

  const [title] = await made('title')
  await library('Layers')
  await layerNamed(((await element(title)) as { text: string }).text).click()
  await bar.getByRole('button', { name: /^Words/ }).click()
  await page.getByLabel('Words', { exact: true }).fill('Echoes')
  await page.keyboard.press('Escape')
  await page.locator('.context-bar__typing').waitFor({ state: 'hidden' })
  assert.match((await kept()).layout?.title ?? '', /Echoes/)
  const arranged = await kept()
  await page.locator('.layout-layer[data-selected]').getByRole('button', { name: 'Lock' }).click()
  await library('Arrange')
  await generate.getByRole('button', { name: 'Generate' }).click()
  await generate.getByRole('alert').filter({ hasText: 'locked' }).waitFor()
  await ok('a word changed on the page is the one generated next, and a locked title is said')

  // The library: a preset replaces the chosen picture, or joins the page when asked to.
  await library('Layers')
  await layerNamed('Photo Glyph').first().click()
  await library('Graphics')
  const glyphs = shelf('Photo Glyph').locator('.preset-card')
  await page.waitForFunction(() => [...document.querySelectorAll('[aria-label="Photo Glyph"] .preset-card')].every((card) => card.querySelector('img')), undefined, { timeout: 90_000 })
  const place = (await element('photo-glyph'))?.frame
  await glyphs.nth(1).click()
  assert.equal(await glyphs.nth(1).getAttribute('aria-pressed'), 'true')
  const picked = await element('photo-glyph')
  assert.ok(picked && 'tool' in picked && picked.preset === tools.find(({ id }) => id === 'photo-glyph')!.presets[1].id, 'a preset is applied to the picture')
  await bar.locator('.layout-photo').click()
  await page.getByRole('option', { name: 'Sneaker' }).click()
  await page.keyboard.press('Escape')
  await page.locator('.layout-photo__panel').waitFor({ state: 'hidden' })
  assert.match((await bar.locator('.layout-photo').textContent())!, /Sneaker/)
  await shelf('Slice Shift').locator('.preset-card').first().click()
  const swapped = await element('photo-glyph')
  assert.ok(swapped && 'tool' in swapped && swapped.tool === 'photo-slice', 'another tool takes the picture over')
  assert.deepEqual([swapped.frame, swapped.inputs], [place, { subject: { sample: 'sneaker' } }], 'the frame and the photo stay')
  await page.keyboard.press('Control+z')
  const { length } = (await kept()).elements
  await page.locator('.library-aim').getByRole('button', { name: 'Add' }).click()
  await shelf('Slice Shift').locator('.preset-card').first().click()
  assert.equal((await kept()).elements.length, length + 1)
  await button('Delete').click()
  assert.equal((await kept()).elements.length, length)
  await ok('a preset replaces the chosen picture in its frame with its photo, or is added')

  // Photos, text styles, palettes.
  await library('Photos')
  await page.getByRole('button', { name: 'Camera' }).click()
  const photo = await element('subject-mask')
  assert.ok(photo && 'tool' in photo)
  assert.deepEqual([photo.preset, photo.inputs], ['cutout', { subject: { sample: 'camera' } }])
  await page.getByRole('button', { name: 'Chair' }).click()
  assert.deepEqual(((await element('subject-mask')) as typeof photo).inputs, { subject: { sample: 'chair' } })
  await button('Duplicate').click()
  assert.equal((await kept()).elements.length, length + 2)
  await button('Delete').click()
  await library('Text')
  const style = page.getByRole('button', { name: 'Vertical title' })
  await page.waitForFunction(() => document.querySelector('.library-text__sample') && !document.querySelector('.library-text__waiting'), undefined, { timeout: 90_000 })
  const blank = await page.locator('.library-text__sample svg').evaluateAll((samples) => samples.filter((sample) => !sample.querySelector('use, g, path[fill]') || !(sample as SVGSVGElement).viewBox.baseVal.width).length)
  assert.equal(blank, 0, 'a text style shows none of its words')
  await style.dragTo(page.locator('.layout-canvas__svg'), { targetPosition: await page.locator('.layout-canvas__svg').evaluate((svg) => ({ x: svg.clientWidth / 2, y: svg.clientHeight / 2 })) })
  const dropped = (await kept()).elements.at(-1)!
  assert.ok('text' in dropped && dropped.vertical, 'a text style is dropped on the page')
  // A shape goes behind the text, takes the page's colours, and text turns where it lies on it.
  await library('Graphics')
  await button('Shapes: All').click()
  await button('Circle').click()
  const circle = async () => (await element('circle')) as ShapeElement
  const shapeOrder = (await kept()).elements.map(({ id }) => id)
  const firstText = (await kept()).elements.findIndex((item) => 'text' in item)
  assert.equal(shapeOrder.indexOf('circle'), firstText - 1, 'a new shape is not right behind the text')
  assert.equal((await circle()).textOver, 'background')
  await page.locator('.layout-canvas__svg [data-element="circle"] path').waitFor()
  assert.ok((await page.locator('.layout-canvas__svg g[mask]').count()) > 0, 'no text turns on the shape')
  await bar.getByRole('group', { name: 'Colour' }).getByRole('button', { name: 'Accent' }).click()
  assert.deepEqual((await circle()).shape.map(({ fill }) => fill), ['accent'])
  await bar.getByRole('group', { name: 'Text on it' }).getByRole('button', { name: 'Its own colour' }).click()
  assert.equal((await circle()).textOver, undefined)
  assert.equal(await page.locator('.layout-canvas__svg g[mask]').count(), 0, 'text still turns')
  await bar.getByRole('group', { name: 'Text on it' }).getByRole('button', { name: 'Ground' }).click()
  const round = (await circle()).frame
  await page.locator('.layout-canvas__svg').focus()
  await page.keyboard.press('ArrowRight')
  assert.notDeepEqual((await circle()).frame, round, 'an arrow does not move the shape')
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'shapes.png') })
  // Its corners are pulled by hand, which keys them; back in place they leave no track.
  const cornerKeys = async () => (await kept()).timeline?.tracks.find(({ target }) => target === 'circle.corners')?.keys
  const outline = () => page.locator('.layout-canvas__svg [data-element="circle"] path').first().getAttribute('d')
  const asDrawn = await outline()
  await bar.getByRole('button', { name: 'Pull corners' }).click()
  const grabbed = (await page.locator('[data-handle="corner-0"] .layout-selection__handle').boundingBox())!
  await page.mouse.move(grabbed.x + grabbed.width / 2, grabbed.y + grabbed.height / 2)
  await page.mouse.down()
  await page.mouse.move(grabbed.x - 30, grabbed.y + 40, { steps: 4 })
  await page.mouse.up()
  const [moved, ...others] = (await cornerKeys())![0].value as [number, number][]
  assert.ok(moved[0] < 0 && moved[1] > 0 && others.flat().every((value) => value === 0), `one corner was pulled: ${JSON.stringify([moved, ...others])}`)
  assert.notEqual(await outline(), asDrawn, 'the shape does not follow its corner')
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'corners.png') })
  await bar.getByRole('button', { name: 'Reset corners' }).click()
  assert.deepEqual([await cornerKeys(), await outline()], [undefined, asDrawn])
  // Pulled now and at rest a little later: a drag through where the corner rests, and on, keeps the later key.
  const cornerAt = async (index: number) => {
    const { x, y, width, height } = (await page.locator(`[data-handle="corner-${index}"] .layout-selection__handle`).boundingBox())!
    return { x: x + width / 2, y: y + height / 2 }
  }
  const drawnAt = await cornerAt(0)
  await page.mouse.move(drawnAt.x, drawnAt.y)
  await page.mouse.down()
  await page.mouse.move(drawnAt.x - 30, drawnAt.y + 40, { steps: 4 })
  await page.mouse.up()
  const ruler = page.getByRole('slider', { name: 'Playhead' })
  await ruler.focus()
  for (let i = 0; i < 6; i += 1) await page.keyboard.press('ArrowRight')
  await bar.getByRole('button', { name: 'Reset corners' }).click()
  await ruler.focus()
  await page.keyboard.press('Home')
  const later = (await cornerKeys())!.slice(1)
  assert.equal(later.length, 1, 'no second key')
  // The timeline has opened and the page is fitted again: the corner rests above the one below it, level with the one beside it.
  const [away, rest] = [await cornerAt(0), { x: (await cornerAt(3)).x, y: (await cornerAt(1)).y }]
  await page.mouse.move(away.x, away.y)
  await page.mouse.down()
  await page.mouse.move(rest.x, rest.y)
  assert.equal(await outline(), asDrawn, 'the corner is not back where it rests')
  await page.mouse.move(rest.x + 20, rest.y + 20, { steps: 4 })
  await page.mouse.up()
  assert.deepEqual((await cornerKeys())!.slice(1), later, 'a drag through the resting place takes the other key away')
  await bar.getByRole('button', { name: 'Reset corners' }).click()
  assert.equal(await cornerKeys(), undefined)
  // Escape puts the corners away first, and leaves the shape chosen.
  await page.locator('.layout-canvas__svg').focus()
  await page.keyboard.press('Escape')
  await page.locator('[data-handle="turn"]').waitFor()
  // It unfolds from an edge: tried on the page, then chosen.
  const strip = page.getByRole('region', { name: 'Timeline' })
  await strip.getByRole('button', { name: 'Entrance', exact: true }).click()
  await strip.getByRole('button', { name: 'Unfold' }).click()
  const unfold = page.getByRole('group', { name: 'Unfold' }).getByRole('button', { name: 'Unfold from foot' })
  await unfold.hover()
  assert.equal(await cornerKeys(), undefined, 'pointing at an edge keeps it')
  await unfold.click()
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'unfold.png') })
  await page.keyboard.press('Escape')
  await page.locator('.letter-chooser__panel').waitFor({ state: 'detached' })
  assert.deepEqual((await cornerKeys())!.slice(0, 2).map(({ value }) => value), [[[0, 1], [0, 1], [0, 0], [0, 0]], [[0, 0], [0, 0], [0, 0], [0, 0]]])
  await strip.getByRole('button', { name: 'Remove this move' }).click()
  assert.equal(await cornerKeys(), undefined, 'a move taken away leaves its keys')
  await page.locator('.layout-canvas__svg').focus()
  await page.keyboard.press('Delete')
  // A drawing made on this page stands where it was drawn, and can be dragged from there.
  const { width: pageWide, height: pageHigh } = RATIO_SIZES[(await kept()).canvas ?? '4:5']
  const drawing = `<svg viewBox="0 0 ${pageWide} ${pageHigh}"><g fill="@ink" data-type="@accent"><rect x="100" y="100" width="300" height="200"/></g></svg>`
  await page.locator('.library-panel input[type="file"]').setInputFiles({ name: 'a.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(drawing) })
  await page.locator('.layout-canvas__svg [data-element="shape"] path').waitFor()
  assert.deepEqual([((await element('shape')) as ShapeElement).frame, ((await element('shape')) as ShapeElement).textOver], [undefined, 'accent'])
  await page.locator('.layout-canvas__svg').focus()
  await page.keyboard.press('ArrowDown')
  assert.deepEqual(((await element('shape')) as ShapeElement).frame, { x: 100, y: 101, w: 300, h: 200 })
  await page.keyboard.press('Delete')
  await page.locator('.library-panel input[type="file"]').setInputFiles({ name: 'none.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg viewBox="0 0 9 9"><text>x</text></svg>') })
  await page.getByRole('alert').filter({ hasText: 'none.svg' }).waitFor()
  await ok('a shape goes behind the text, which turns colour on it, and a drawing comes in where it was drawn')

  await library('Colours')
  await page.getByRole('button', { name: /^Atom63 dark/i }).click()
  assert.notEqual((await kept()).palette, before.palette)
  await ok('photos, text styles and palettes come from the library, by click or by drag')

  await page.keyboard.press('Control+k')
  await page.keyboard.type('Contour')
  await page.locator('.command-palette__item', { hasText: 'Contour' }).first().click()
  await shelf('Contour').getByRole('button', { name: 'Contour: Less' }).waitFor()
  await page.getByRole('searchbox').or(page.getByLabel('Search graphics')).first().fill('sign')
  await shelf('Contour').waitFor({ state: 'detached' })
  await shelf('Sign Wall').waitFor()
  await ok('search finds a tool in the library')

  // The timeline: everything enters in turn, then a hand on the page keys what moves.
  await page.locator('input[type=file][accept*=json]').setInputFiles({ name: 'arranged.axis.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(arranged)) })
  await settled()
  await library('Arrange')
  const timeline = page.getByRole('region', { name: 'Timeline', exact: true })
  const keysOf = async (target: string) => (await kept()).timeline?.tracks.find((track) => track.target === target)?.keys
  const rested = await kept()
  await timeline.getByRole('button', { name: 'Everything enters in turn' }).click()
  const [first] = await made('title')
  assert.ok((await keysOf(`${first}.position`))?.length, 'the title does not enter')
  await timeline.getByRole('button', { name: 'Pause' }).waitFor()
  const posed = () => page.locator(`.layout-canvas__svg [data-element="${first}"]`).evaluate((node) => `${node.getAttribute('transform')} ${node.getAttribute('opacity')}`)
  const seen = new Set<string>()
  for (let i = 0; i < 20; i += 1) {
    seen.add(await posed())
    await page.waitForTimeout(100)
  }
  assert.ok(seen.size > 3, `playing shows ${seen.size} places of the title`)
  assert.deepEqual({ ...(await kept()), timeline: undefined }, { ...rested, timeline: undefined })
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'timeline.png') })
  await ok('every element enters in turn, and playing moves them on the canvas')

  await timeline.getByRole('button', { name: 'Pause' }).click()
  await generate.getByRole('button', { name: 'Next' }).click()
  await page.waitForFunction((was) => JSON.stringify(JSON.parse(localStorage.getItem(`axis-studio:page:${new URLSearchParams(location.hash.split('?')[1]).get('page')}`)!).page.elements) !== was, JSON.stringify(rested.elements), { timeout: 90_000 })
  const again = await kept()
  assert.deepEqual(resolvePage(again, tools).issues, [])
  for (const { id } of again.elements) assert.ok(again.timeline?.tracks.some(({ target }) => target === `${id}.opacity`), `${id} no longer enters after another arrangement`)
  await ok('another arrangement enters the same way')

  await pageMenu('New page')
  await page.getByText('Choose a graphic or text').waitFor()
  await page.locator('.layout-canvas__svg').focus()
  await page.keyboard.press('t')
  await drag(centre(2, 2), centre(7, 4))
  await page.getByLabel('Words', { exact: true }).fill('Echo')
  await page.keyboard.press('Escape')
  await page.locator('.context-bar__typing').waitFor({ state: 'hidden' })
  await settled()
  // A move is one bar: it is dragged, resized, given another preset or curve and taken away as one.
  await timeline.getByRole('button', { name: 'Entrance' }).click()
  await timeline.getByRole('button', { name: 'Exit' }).click()
  const moves = async () => {
    const read = resolvePage(await kept(), tools)
    assert.ok('timeline' in read && !read.issues.length, 'the timeline is kept with issues')
    return readSegments(read.timeline, 'text').map((segment) => ({ a: segment.a, b: segment.b, ...describe(segment) }))
  }
  const [came, left] = await moves()
  assert.deepEqual([came.a, came.b, came.kind, came.preset, left.a, left.b, left.kind, left.preset], [0, 24, 'in', 'rise', 96, 120, 'out', 'rise'])
  const row = timeline.locator('.page-timeline__row').last()
  const pull = async (name: RegExp, end: 'start' | 'middle' | 'end', by: number) => {
    const box = (await row.getByRole('button', { name }).boundingBox())!
    const from = box.x + { start: 3, middle: box.width / 2, end: box.width - 3 }[end]
    const [x, y] = [from + (by * (await row.locator('.page-timeline__lane').boundingBox())!.width) / 120, box.y + box.height / 2]
    // Alt keeps other edges from pulling.
    await page.keyboard.down('Alt')
    await page.mouse.move(from, y)
    await page.mouse.down()
    await page.mouse.move((from + x) / 2, y, { steps: 3 })
    await page.mouse.move(x, y, { steps: 3 })
    await page.mouse.up()
    await page.keyboard.up('Alt')
  }
  await pull(/: Rise,/, 'middle', 10)
  await pull(/: Rise,/, 'end', 6)
  assert.deepEqual(await moves(), [{ ...came, a: 10, b: 40 }, left])
  await pull(/: Rise,/, 'end', 90)
  assert.deepEqual((await moves()).map(({ a, b }) => [a, b]), [[10, 96], [96, 120]], 'an entrance does not stop at the exit')
  await page.locator('.layout-canvas__svg').focus()
  for (let i = 0; i < 2; i += 1) await page.keyboard.press('Control+z')
  assert.deepEqual(await moves(), [{ ...came, a: 10, b: 34 }, left], 'a drag is not one step back')
  await row.getByRole('button', { name: /: Rise,/ }).focus()
  await page.keyboard.press('Shift+ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  assert.deepEqual(await moves(), [{ ...came, a: 4, b: 28 }, left])
  // Pointing at a preset plays it on the page and keeps nothing; leaving puts the page back.
  const kindOf = () => page.locator('.layout-canvas__svg [data-element="text"]').evaluate((node) => node.getAttribute('transform') ?? '')
  const wasKept = JSON.stringify(await kept())
  const presets = timeline.getByRole('group', { name: 'Move' })
  await presets.getByRole('button', { name: 'Turn in' }).hover()
  const turned = new Set<string>()
  for (let i = 0; i < 12; i += 1) {
    turned.add(await kindOf())
    await page.waitForTimeout(60)
  }
  assert.ok(turned.size > 3 && [...turned].some((transform) => transform.includes('rotate')), `pointing at a preset shows ${[...turned].slice(0, 3).join(' | ')}`)
  assert.equal(JSON.stringify(await kept()), wasKept, 'pointing at a preset keeps it')
  await presets.getByRole('button', { name: 'Turn in' }).click()
  await page.mouse.move(700, 400)
  // The exit leaves elsewhere than the entrance now starts, so it gives its last frame to the way back.
  assert.deepEqual((await moves()).map(({ a, b, preset }) => [a, b, preset]), [[4, 28, 'turn'], [96, 119, 'rise']])
  await timeline.getByRole('button', { name: /^Curve/ }).click()
  await page.getByRole('button', { name: 'Ease out', exact: true }).click()
  await page.getByRole('button', { name: 'Expo', exact: true }).click()
  assert.equal((await kept()).timeline?.ease, 'expo-out')
  await page.getByRole('button', { name: 'Spring', exact: true }).click()
  assert.equal((await kept()).timeline?.ease, 'spring')
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'curves.png') })
  await page.keyboard.press('Escape')
  await page.locator('.curve-chooser__panel').waitFor({ state: 'detached' })
  // An opened row shows the keys; the end of a move is dragged with all its keys.
  await row.getByRole('button', { name: 'Keyframes of Echo' }).click()
  const turnKeys = timeline.locator('.page-timeline__row[data-keys]').filter({ hasText: 'Turn' }).locator('.page-timeline__key')
  // After the way back at the seam and its start: its end.
  const key = (await turnKeys.nth(2).boundingBox())!
  const laneWidth = (await row.locator('.page-timeline__lane').boundingBox())!.width
  await page.keyboard.down('Alt')
  await page.mouse.move(key.x + key.width / 2, key.y + key.height / 2)
  await page.mouse.down()
  await page.mouse.move(key.x + key.width / 2 + (10 * laneWidth) / 120, key.y + key.height / 2, { steps: 5 })
  await page.mouse.up()
  await page.keyboard.up('Alt')
  assert.deepEqual((await moves()).map(({ a, b, preset }) => [a, b, preset]), [[4, 38, 'turn'], [96, 119, 'rise']])
  // Text comes in by the letter: a move is tried on the page, chosen, and its pieces set.
  const letters = timeline.getByRole('button', { name: /^Letters/ })
  await timeline.getByRole('button', { name: /: Turn in,/ }).click()
  await letters.click()
  // A common way is one press, and what it is made of is one more away.
  await page.getByRole('group', { name: 'Common' }).getByRole('button', { name: 'Decode' }).click()
  const lettersIn = async () => (await kept()).timeline?.tracks.find(({ target }) => target === 'text.letters')?.in
  assert.deepEqual(await lettersIn(), { move: 'scramble', by: 'char', order: 'start', stagger: 0.15 })
  await page.getByRole('group', { name: 'Common' }).getByRole('button', { name: 'Blur in' }).click()
  assert.deepEqual(await lettersIn(), { move: 'blur', by: 'word', order: 'start', stagger: 0.3 })
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'presets.png') })
  await page.getByRole('button', { name: 'Adjust' }).click()
  const untried = JSON.stringify(await kept())
  const swingIn = page.getByRole('group', { name: 'Letters' }).getByRole('button', { name: 'Swing in' })
  await swingIn.hover()
  const pieces = () => page.locator('.layout-canvas__svg [data-element="text"] g[clip-path]').count()
  await page.waitForFunction(() => document.querySelectorAll('.layout-canvas__svg [data-element="text"] g[clip-path]').length > 0)
  assert.equal(JSON.stringify(await kept()), untried, 'pointing at a letter move keeps it')
  await swingIn.click()
  await page.getByRole('group', { name: 'Order' }).getByRole('button', { name: 'From end' }).click()
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'letters.png') })
  await page.keyboard.press('Escape')
  await page.locator('.letter-chooser__panel').waitFor({ state: 'detached' })
  assert.deepEqual((await kept()).timeline?.tracks.find(({ target }) => target === 'text.letters')?.in, { move: 'turn', by: 'char', order: 'end', stagger: 0.3 })
  assert.deepEqual((await moves()).map(({ a, kind, letters: byLetter }) => [a, kind, !!byLetter]), [[4, 'in', true], [96, 'out', false]])
  await timeline.getByRole('slider', { name: 'Playhead' }).focus()
  await page.keyboard.press('Home')
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('Shift+ArrowRight')
  assert.ok((await pieces()) > 0, 'the letters do not move under the playhead')
  await page.keyboard.press('Home')
  await presets.getByRole('button', { name: 'Turn in' }).click()
  await page.mouse.move(700, 400)
  assert.ok(!(await kept()).timeline?.tracks.some(({ target }) => target === 'text.letters'), 'a block move leaves the letters track')
  for (const name of [/: Turn in,/, /: Sink,/]) {
    await timeline.getByRole('button', { name }).focus()
    await page.keyboard.press('Delete')
  }
  assert.ok(!(await kept()).timeline?.tracks.length, 'a move taken away leaves its keys')
  assert.ok(await element('text'), 'Delete on a move took the element')
  await ok('a move is dragged, resized, tried, curved, opened to its keys and taken away as one')

  await settingsToggle.click()
  await page.getByRole('region', { name: 'Transform' }).getByRole('button', { name: 'Animate Shift' }).click()
  await settingsToggle.click()
  assert.deepEqual(await keysOf('text.position'), [{ t: 0, value: [0, 0] }])
  const lane = timeline.locator('.page-timeline__lane').first()
  await lane.click({ position: { x: (await lane.boundingBox())!.width / 2, y: 20 } })
  const { frame: home } = (await element('text'))!
  await drag(centre(3, 3), centre(5, 7))
  const step = { x: grid.cell.w + grid.gutter, y: grid.cell.h + grid.gutter }
  assert.deepEqual(await keysOf('text.position'), [{ t: 0, value: [0, 0] }, { t: 0.5, value: [Math.round(2 * step.x), Math.round(4 * step.y)] }])
  assert.deepEqual((await element('text'))?.frame, home)
  // Where it is now, not where it rests, is where the hand finds it.
  await drag(centre(5, 7), centre(5, 6))
  assert.deepEqual((await keysOf('text.position'))?.[1].value, [Math.round(2 * step.x), Math.round(3 * step.y)])
  await page.keyboard.press('Control+z')
  assert.deepEqual((await keysOf('text.position'))?.[1].value, [Math.round(2 * step.x), Math.round(4 * step.y)])
  await settingsToggle.click()
  await page.getByRole('region', { name: 'Transform' }).getByLabel('Shift down').fill('100')
  await page.keyboard.press('Tab')
  assert.deepEqual((await keysOf('text.position'))?.[1].value, [Math.round(2 * step.x), 100])
  await page.getByRole('region', { name: 'Transform' }).getByRole('button', { name: /Scale/ }).click()
  const corner = edges(home!)
  const off = { x: Math.round(2 * step.x), y: 100 }
  // From the end corner, twice as far from the middle.
  await drag([corner.right + off.x, corner.bottom + off.y], [corner.middle + off.x + (corner.right - corner.middle) * 1.5, corner.centre + off.y + (corner.bottom - corner.centre) * 1.5])
  const [{ value: scale }] = (await keysOf('text.scale'))!
  assert.ok(Math.abs(Number(scale) - 1.5) < 0.03, `scaled to ${String(scale)}`)
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'moving.png') })
  await settingsToggle.click()
  await ok('a hand on a moving element keys its place and its scale at the playhead, and its frame stays')

  if (await page.evaluate(() => 'VideoEncoder' in window)) {
    await page.locator('.tool-export__trigger').click()
    const film = page.waitForEvent('download', { timeout: 120_000 })
    await page.locator('.loop-export').getByRole('button').click()
    const path = await (await film).path()
    assert.ok(readFileSync(path).length > 10_000, 'the video is empty')
    await page.keyboard.press('Escape')
    await ok('the loop exports as a video')
  }

  // A picture's own numbers: one press sets it moving, a hand on a number keys it, and the loop is filmed.
  {
    await page.goto(`${url}#/layout?tool=contour&preset=lamp-carve`)
    const drawing = page.locator('.layout-canvas__svg [data-element="contour"] image')
    await drawing.waitFor()
    await page.locator('.layout-canvas__svg').focus()
    await library('Layers')
    await page.locator('.layout-layer__name').first().click()
    await timeline.getByRole('button', { name: 'Picture settings', exact: true }).click()
    const seen = new Set<string | null>()
    for (const until = Date.now() + 15_000; seen.size < 4 && Date.now() < until; await page.waitForTimeout(50)) seen.add(await drawing.getAttribute('href'))
    await timeline.getByRole('button', { name: 'Pause' }).click()
    assert.ok(seen.size >= 4, 'the picture does not change while it plays')
    const inside = async () => (await kept()).timeline?.tracks ?? []
    const [swing] = await inside()
    assert.match(swing.target, /^contour\.parameters\./)
    assert.deepEqual(swing.keys.map(({ t }) => t), [0, 0.5])
    const innerLane = timeline.locator('.page-timeline__lane').last()
    await timeline.locator('.page-timeline__lane').first().click({ position: { x: (await innerLane.boundingBox())!.width / 2, y: 20 } })
    if (!(await details.first().isVisible())) await settingsToggle.click()
    await page.getByRole('button', { name: 'Animate Levels', exact: true }).click()
    const stillLevels = (await kept()).elements[0]
    const field = details.first().getByRole('textbox', { name: /^Levels/ })
    await field.fill('40')
    await page.keyboard.press('Tab')
    assert.deepEqual((await inside()).find(({ target }) => target === 'contour.parameters.contour.levels')?.keys, [{ t: 0.5, value: 40 }])
    assert.deepEqual((await kept()).elements[0], stillLevels, 'a keyed number changed the picture at rest')
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'inside.png') })
    await settingsToggle.click()
    if (await page.evaluate(() => 'VideoEncoder' in window)) {
      await page.locator('.tool-export__trigger').click()
      const film = page.waitForEvent('download', { timeout: 120_000 })
      await page.locator('.loop-export').getByRole('button').click()
      const bytes = readFileSync(await (await film).path())
      await page.keyboard.press('Escape')
      const changed = await page.evaluate(async (data) => {
        const video = document.createElement('video')
        video.muted = true
        video.src = `data:video/mp4;base64,${data}`
        await new Promise((done, failed) => ((video.onloadeddata = done), (video.onerror = failed)))
        const canvas = Object.assign(document.createElement('canvas'), { width: 160, height: 200 })
        const context = canvas.getContext('2d', { willReadFrequently: true })!
        const frames: Uint8ClampedArray[] = []
        for (const part of [0, 0.5]) {
          const sought = new Promise((done) => (video.onseeked = done))
          video.currentTime = part * video.duration + 0.001
          await sought
          context.drawImage(video, 0, 0, 160, 200)
          frames.push(context.getImageData(0, 0, 160, 200).data)
        }
        return frames[0].filter((value, i) => Math.abs(value - frames[1][i]) > 40).length
      }, bytes.toString('base64'))
      assert.ok(changed > 1500, `the picture stands still in the film: ${changed} channel values differ`)
    }
    await page.keyboard.press('Control+z')
    await ok('a picture changes inside: one press, a key on a number, and in the exported video')
  }

  // The page as a spot-colour print: its inks on the canvas, and a plate for each in the export.
  {
    await page.goto(`${url}#/layout?tool=contour&preset=lamp-carve`)
    await page.locator('.layout-canvas__svg [data-element="contour"] image').waitFor()
    await library('Colours')
    const splitting = page.getByRole('switch', { name: 'Print in separate inks' })
    await splitting.click()
    await page.getByRole('button', { name: /^Ink plate/ }).click()
    await page.getByRole('button', { name: 'Blue', exact: true }).click()
    assert.deepEqual((await kept()).output, { separation: { inks: { ink: 'blue' } } })
    const bluest = () =>
      page.evaluate(() => {
        const shown = document.querySelector<HTMLCanvasElement>('.layout-canvas__art[data-covered]') && document.querySelector<HTMLCanvasElement>('.layout-canvas__effects')
        if (!shown) return 0
        const { width, height } = shown
        const { data } = shown.getContext('2d')!.getImageData(0, 0, width, height)
        let count = 0
        for (let i = 0; i < data.length; i += 4) if (data[i + 2] - data[i] > 120) count += 1
        return count
      })
    let blue = 0
    for (const until = Date.now() + 15_000; blue < 1000 && Date.now() < until; await page.waitForTimeout(200)) blue = await bluest()
    assert.ok(blue >= 1000, `${blue} px of the page are printed in blue`)
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'plates.png') })
    const files: string[] = []
    const take = (download: Download) => files.push(download.suggestedFilename())
    page.on('download', take)
    await page.locator('.tool-export__trigger').click()
    await page.locator('.tool-export').getByRole('button').filter({ hasText: 'Export PNG' }).click()
    // The browser names the files in the order it has them ready, not in the order they were saved.
    for (const until = Date.now() + 30_000; !['.plate-ink.png', '.axis.png', '.json'].every((end) => files.some((file) => file.endsWith(end))) && Date.now() < until; ) await page.waitForTimeout(100)
    page.off('download', take)
    assert.ok(files.some((file) => file.endsWith('.plate-ink.png')) && files.some((file) => file.endsWith('.axis.png')), `exported ${files.join(', ')}`)
    await page.keyboard.press('Escape')
    await splitting.click()
    await page.locator('.layout-canvas__effects').waitFor({ state: 'detached' })
    assert.equal((await kept()).output, undefined)
    // The panel ends with the window: its last row can be reached.
    const foot = await page.locator('.library > .editor-scroll').evaluate((node) => node.getBoundingClientRect().bottom - window.innerHeight)
    assert.ok(foot <= 1, `the library runs ${foot}px past the foot of the window`)
    await ok('a page prints in separate inks: on the canvas, and a plate for each in the export')
  }

  // The effects: over the page on the canvas, in the PNG, not in the SVG, and moving without a track.
  await pageMenu('New page')
  await page.getByText('Choose a graphic or text').waitFor()
  await page.locator('.layout-canvas__svg').focus()
  await page.keyboard.press('t')
  await drag(centre(2, 2), centre(11, 6))
  await page.getByLabel('Words', { exact: true }).fill('Echo')
  await page.keyboard.press('Escape')
  await page.locator('.context-bar__typing').waitFor({ state: 'hidden' })
  await settled()
  await library('Effects')
  const effects = page.getByRole('region', { name: 'Effects' })
  await effects.getByRole('switch', { name: 'Halftone' }).click()
  await effects.getByRole('switch', { name: 'Ripple' }).click()
  await page.locator('.layout-canvas__art[data-covered]').waitFor({ state: 'attached' })
  assert.deepEqual((await kept()).effects, { halftone: { amount: 1, cell: 10, angle: 45 }, ripple: { amount: 24, length: 480, angle: 90, waves: 1 } })
  const over = (await page.locator('.layout-canvas__effects').boundingBox())!
  const [corner0, corner1] = [await onScreen(0, 0), await onScreen(1600, 2000)]
  assert.ok(Math.abs(over.x - corner0.x) < 1 && Math.abs(over.y - corner0.y) < 1 && Math.abs(over.x + over.width - corner1.x) < 1 && Math.abs(over.y + over.height - corner1.y) < 1, 'the effects do not lie on the page')
  const drawnNow = () => page.locator('.layout-canvas__effects').evaluate((node) => {
    const copy = document.createElement('canvas')
    copy.width = 80
    copy.height = 100
    const context = copy.getContext('2d')!
    context.drawImage(node as HTMLCanvasElement, 0, 0, 80, 100)
    return [...context.getImageData(0, 0, 80, 100).data].join()
  })
  // The bulge: how strong it is can be keyed, and has a row on the timeline.
  await effects.getByRole('switch', { name: 'Bulge' }).click()
  await effects.getByRole('button', { name: /Bulge Amount/ }).click()
  await timeline.getByRole('button', { name: 'Bulge', exact: true }).waitFor()
  assert.deepEqual((await kept()).timeline?.tracks.map(({ target, keys }) => [target, keys.map(({ value }) => value)]), [['effects.bulge.amount', [0.6]]])
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'effects.png') })
  assert.ok(new Set((await drawnNow()).split(',')).size > 10, 'nothing is drawn through the effects')
  await timeline.getByRole('button', { name: 'Play', exact: true }).click()
  const frames = new Set<string>()
  for (let i = 0; i < 20 && frames.size < 3; i += 1) {
    frames.add(await drawnNow())
    await page.waitForTimeout(200)
  }
  assert.ok(frames.size >= 3, 'the ripple does not run')
  await timeline.getByRole('button', { name: 'Pause' }).click()
  await effects.getByRole('switch', { name: 'Halftone' }).click()
  await effects.getByRole('switch', { name: 'Ripple' }).click()
  await effects.getByRole('switch', { name: 'Bulge' }).click()
  await page.waitForFunction(() => !document.querySelector('.layout-canvas__effects') && !document.querySelector('.layout-canvas__art[data-covered]'))
  assert.equal((await kept()).effects, undefined)
  assert.ok(!(await kept()).timeline?.tracks.length, 'the track of an effect stays when the effect is gone')
  await ok('effects are drawn over the page, the ripple runs without a track, and switched off they leave nothing')

  // The paper: this page small on each, the chosen one over the canvas, and gone again.
  await library('Paper')
  const papers = page.getByRole('region', { name: 'Paper' })
  /** How many greys the small page on a paper has: an empty canvas has one. */
  const greys = (index: number) => papers.locator('canvas').nth(index).evaluate((node) => new Set((node as HTMLCanvasElement).getContext('2d')!.getImageData(0, 0, (node as HTMLCanvasElement).width, (node as HTMLCanvasElement).height).data).size)
  await page.waitForFunction(() => [...document.querySelectorAll<HTMLCanvasElement>('.library-paper')].every((node) => node.width !== 300))
  assert.equal(await papers.locator('canvas').count(), 19)
  for (let index = 0; index < 9; index += 1) assert.ok((await greys(index)) > 10, `small page ${index} is empty`)
  await papers.getByRole('button', { name: 'Folded map' }).click()
  await page.locator('.layout-canvas__art[data-covered]').waitFor({ state: 'attached' })
  assert.deepEqual((await kept()).paper, { amount: 1, seed: 1, kind: 'map' })
  const sheet = await drawnNow()
  await papers.getByRole('button', { name: 'Another sheet' }).click()
  assert.equal((await kept()).paper.seed, 2)
  await page.waitForTimeout(400)
  assert.notEqual(await drawnNow(), sheet, 'another sheet looks the same')
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'paper.png') })
  await papers.getByRole('button', { name: 'None', exact: true }).click()
  await page.waitForFunction(() => !document.querySelector('.layout-canvas__effects'))
  assert.equal((await kept()).paper, undefined)
  await ok('the page shows small on every paper, the chosen one lies over the canvas, and none leaves nothing')

  // Wear and film: from the same panel, over the canvas at the page's own size, and gone again.
  const worn = page.getByRole('region', { name: 'Wear', exact: true })
  await worn.getByRole('switch', { name: 'Used' }).click()
  await page.locator('.layout-canvas__art[data-covered]').waitFor({ state: 'attached' })
  assert.deepEqual((await kept()).wear, { dirt: 1, wear: 1, sheen: 0.75, seed: 1 })
  const films = page.getByRole('region', { name: 'Plastic film', exact: true })
  assert.equal(await films.locator('canvas').count(), 5)
  await films.getByRole('button', { name: 'Pulled tight' }).click()
  assert.deepEqual((await kept()).film, { kind: 'pulled', amount: 1, shine: 1, seed: 1 })
  await page.waitForTimeout(600)
  const under = await drawnNow()
  await films.getByRole('button', { name: 'Another film' }).click()
  await page.waitForTimeout(600)
  assert.notEqual(await drawnNow(), under, 'another film looks the same')
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'film.png') })
  await films.getByRole('button', { name: 'None', exact: true }).click()
  await worn.getByRole('switch', { name: 'Used' }).click()
  await page.waitForFunction(() => !document.querySelector('.layout-canvas__effects'))
  assert.deepEqual([(await kept()).wear, (await kept()).film], [undefined, undefined])
  await ok('the page wears and goes under a film from the panel, and both leave nothing')

  // Finishes: the whole sheet from the Paper tab, an element from its settings, and the light over both on the timeline.
  const sheets = page.getByRole('region', { name: 'Sheet finish', exact: true })
  assert.equal(await sheets.locator('canvas').count(), 4)
  assert.equal(await sheets.getByRole('slider', { name: 'Light' }).count(), 0, 'there is a light with nothing to shine on')
  await sheets.getByRole('button', { name: 'Holo board' }).click()
  await page.locator('.layout-canvas__art[data-covered]').waitFor({ state: 'attached' })
  assert.deepEqual((await kept()).finish, { kind: 'holo-board', tint: 'silver', pattern: 'cats-eye' })
  await page.waitForTimeout(600)
  const board = await drawnNow()
  await sheets.getByRole('button', { name: 'Sweep the light' }).click()
  assert.deepEqual((await kept()).timeline!.tracks.at(-1)!.keys.map(({ t, value }) => [t, value]), [[0, -1], [0.5, 1]])
  // Without a graphics card a frame of the board can take seconds, so the canvas is read until it changes. What was seen goes into the log.
  const asked = Date.now()
  let [swept, reads] = [await drawnNow(), 1]
  for (; swept === board && Date.now() - asked < 90_000; reads += 1) {
    await page.waitForTimeout(200)
    swept = await drawnNow()
  }
  const lit = `${reads} reads in ${Date.now() - asked} ms, ${(await page.locator('.layout-canvas__art[data-covered]').count()) ? 'drawn' : 'not drawn'}`
  assert.ok(swept !== board, `the board does not answer the light: ${lit}`)
  console.log(`   the board under the light: ${lit}`)
  assert.ok((await timeline.innerText()).includes('Light'), 'the light has no row')
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'finish-sheet.png') })
  await sheets.getByRole('button', { name: 'None', exact: true }).click()
  const lost = await kept()
  assert.deepEqual([lost.finish, (lost.timeline?.tracks ?? []).filter(({ target }) => target === 'light.sweep')], [undefined, []])
  await page.waitForFunction(() => !document.querySelector('.layout-canvas__effects'))
  await library('Layers')
  await page.locator('.layout-layer__name').first().click()
  if (!(await details.isVisible())) await settingsToggle.click()
  const finishes = details.getByRole('region', { name: 'Print finish', exact: true })
  await page.waitForFunction(() => document.querySelectorAll('[aria-label="Print finish"] img').length === 5, undefined, { timeout: 30_000 })
  await finishes.getByRole('button', { name: 'Foil', exact: true }).click()
  const foiled = (await kept()).elements.filter(({ finish }) => finish)
  assert.deepEqual(foiled.map(({ finish }) => finish), [{ kind: 'foil', tint: 'gold', relief: -0.3 }])
  // Without a graphics card a page in foil takes 8 s and more to draw, and the page answers nothing meanwhile.
  const slowly = { timeout: 90_000 }
  await page.locator('.layout-canvas__art[data-covered]').waitFor({ state: 'attached', ...slowly })
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'finish-element.png') })
  // Opened again, the page is finished once its face is there.
  await page.reload()
  await settled()
  await page.locator('.layout-canvas__art[data-covered]').waitFor({ state: 'attached', ...slowly })
  const golden = () => page.locator('.layout-canvas__effects').evaluate((node) => {
    const copy = Object.assign(document.createElement('canvas'), { width: 160, height: 200 })
    const context = copy.getContext('2d')!
    context.drawImage(node as HTMLCanvasElement, 0, 0, 160, 200)
    const { data } = context.getImageData(0, 0, 160, 200)
    return Array.from({ length: 32_000 }, (_, i) => data[i * 4] - data[i * 4 + 2]).filter((by) => by > 60).length
  }, undefined, slowly)
  const shining = async () => {
    let count = 0
    for (const until = Date.now() + 60_000; !count && Date.now() < until; await page.waitForTimeout(200)) count = await golden()
    return count
  }
  assert.ok((await shining()) > 0, 'the foil is gone after the page is opened again')
  // The finish goes and the paper under it stays.
  await library('Paper')
  await papers.getByRole('button', { name: 'Risograph' }).click(slowly)
  await page.waitForTimeout(600)
  await library('Layers')
  await page.locator('.layout-layer__name').first().click()
  if (!(await details.isVisible())) await settingsToggle.click()
  await finishes.getByRole('button', { name: 'None', exact: true }).click(slowly)
  await page.waitForTimeout(1200)
  await page.locator('.layout-canvas__art[data-covered]').waitFor({ state: 'attached', timeout: 1000 })
  await finishes.getByRole('button', { name: 'Foil', exact: true }).click(slowly)
  await library('Paper')
  await papers.getByRole('button', { name: 'None', exact: true }).click(slowly)
  await finishes.getByRole('button', { name: 'None', exact: true }).click(slowly)
  await page.waitForFunction(() => !document.querySelector('.layout-canvas__effects'), undefined, slowly)
  assert.ok((await kept()).elements.every(({ finish }) => !finish))
  await page.keyboard.press('Escape')
  await ok('the sheet and an element take a finish from their panels, the light sweeps on the timeline, and none leaves nothing')

  // Acrylic: a tile lays a sheet over the page and chooses it; its kind and its numbers are in the settings, and there it goes again.
  await library('Paper')
  const uncovered = (await kept()).elements.length
  await page.locator('.library').getByRole('region', { name: 'Acrylic sheet', exact: true }).getByRole('button', { name: 'Frosted' }).click()
  const pane = (await kept()).elements.at(-1) as { id: string; acrylic?: object }
  assert.deepEqual([(await kept()).elements.length, pane.id, pane.acrylic], [uncovered + 1, 'acrylic', { kind: 'frosted' }])
  if (!(await details.isVisible())) await settingsToggle.click()
  const acrylic = details.getByRole('region', { name: 'Acrylic sheet', exact: true })
  await acrylic.waitFor()
  assert.equal(await details.getByRole('region', { name: 'Print finish', exact: true }).count(), 0, 'acrylic is offered a print finish')
  await page.locator('.layout-canvas__art[data-covered]').waitFor({ state: 'attached', ...slowly })
  await page.waitForFunction(() => document.querySelectorAll('.library [aria-label="Acrylic sheet"] img').length === 6, undefined, slowly)
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'acrylic.png') })
  await acrylic.getByRole('button', { name: 'Fingerprints' }).click(slowly)
  await acrylic.getByRole('button', { name: 'Another sheet' }).click(slowly)
  const handled = (await kept()).elements.at(-1) as { acrylic?: { kind: string; seed: number; prints: number } }
  assert.deepEqual([handled.acrylic?.kind, handled.acrylic?.seed, handled.acrylic?.prints], ['handled', 2, 1.5])
  // Without its acrylic the sheet goes: left as a plain shape it would hide the page.
  await acrylic.getByRole('button', { name: 'None', exact: true }).click(slowly)
  await page.waitForFunction(() => !document.querySelector('.layout-canvas__effects'))
  assert.equal((await kept()).elements.length, uncovered)
  await ok('a sheet of acrylic comes from the Paper tab, turns into another kind, and goes with its acrylic')

  // Tape and a sheet: they come from the graphics, lie on the page turned, and a chosen one does not turn into the next.
  await library('Graphics')
  const laid = (await kept()).elements.length
  const section = (name: string) => page.getByRole('region', { name, exact: true })
  await section('Tape').getByRole('button', { name: 'Masking' }).click()
  await page.locator('[data-element="tape"] image[href^="blob:"]').waitFor({ state: 'attached' })
  assert.equal((await kept()).overrides!.tape.rotate, -4)
  assert.deepEqual((await kept()).elements.at(-1)!.frame, { x: 632, y: 948, w: 336, h: 104 })
  await page.keyboard.press('Escape')
  await section('Overlay Sheet').getByRole('button', { name: 'Follow the page' }).click()
  await page.locator('#layout-under-overlay-sheet [data-element="tape"]').waitFor({ state: 'attached' })
  // The page shows through twice: where the sheet rests on it, and blurred more where it stands off.
  const through = page.locator('use[href="#layout-under-overlay-sheet"]')
  await through.nth(1).waitFor({ state: 'attached' })
  assert.equal(await through.count(), 2)
  assert.equal((await kept()).elements.length, laid + 2)
  await page.waitForTimeout(500)
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'pieces.png') })
  await page.keyboard.press('Delete')
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  assert.equal((await kept()).elements.length, laid)
  await ok('tape and a sheet are put on the page, and the sheet shows what is under it')

  // A chart is typed as rows, keeps their line ends, and is set again as large as its frame.
  await section('Data Chart').getByRole('button', { name: 'Table · Last ferry' }).click()
  await page.locator('[data-element="data-chart"]').waitFor({ state: 'attached' })
  const chartRows = page.locator('#tool-input-rows')
  if (!(await chartRows.isVisible())) await settingsToggle.click()
  await chartRows.fill('Ann  12\n* Bo  31')
  await page.waitForTimeout(500)
  const chart = (await kept()).elements.at(-1)! as { inputs?: Record<string, unknown> }
  assert.equal(chart.inputs?.rows, 'Ann  12\n* Bo  31')
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'chart.png') })
  await page.keyboard.press('Escape')
  await page.locator('[data-element="data-chart"]').click()
  await page.keyboard.press('Delete')
  assert.equal((await kept()).elements.length, laid)
  await ok('a chart is typed as rows')

  // The folded sample: closed on the canvas, open under a hand, and its loop opens and closes it.
  const unfolded = await kept()
  await pageMenu('Open the folded sample')
  await page.locator('.layout-canvas__art[data-covered]').waitFor({ state: 'attached' })
  await page.waitForTimeout(1500)
  const closed = await drawnNow()
  assert.equal(await page.locator('.layout-canvas__folds').count(), 0)
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'fold-closed.png') })
  const sheetBox = (await page.locator('.layout-canvas__effects').boundingBox())!
  // The lower half of the headline, which the open sheet has far below the upper one.
  await page.mouse.click(sheetBox.x + sheetBox.width * 0.22, sheetBox.y + sheetBox.height * 0.44)
  await page.locator('.layout-canvas__folds').waitFor({ state: 'attached' })
  await page.waitForFunction(() => !document.querySelector('.layout-canvas__effects'))
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'fold-open.png') })
  assert.equal(await page.locator('[data-element="title"]').count(), 2, 'the headline is not cut')
  await page.keyboard.press('Escape')
  await page.locator('.layout-canvas__effects').waitFor()
  const folds = page.getByRole('region', { name: 'Fold', exact: true })
  await folds.getByRole('button', { name: 'Add a fold' }).click()
  assert.equal((await kept()).fold.lines.length, 3)
  await folds.getByRole('button', { name: 'Remove fold 2' }).click()
  assert.deepEqual((await kept()).fold.lines, [{ at: 292, depth: 292 }, { at: 1300, depth: 190 }])
  await timeline.getByRole('button', { name: 'Play', exact: true }).click()
  let unfolds = false
  for (const until = Date.now() + 15_000; !unfolds && Date.now() < until; await page.waitForTimeout(100)) unfolds = (await drawnNow()) !== closed
  await timeline.getByRole('button', { name: 'Pause' }).click()
  assert.ok(unfolds, 'the page does not open while it plays')
  // The film holds the fold moving: its first frame is the closed page, the one half way through the open sheet.
  if (await page.evaluate(() => 'VideoEncoder' in window)) {
    // Two seconds of film: every frame folds the sheet, which takes a machine without a graphics card up to a second.
    await page.locator('#page-timeline-seconds').click()
    await page.getByRole('option', { name: '2 s', exact: true }).click()
    assert.equal((await kept()).timeline?.seconds, 2)
    await page.locator('.tool-export__trigger').click()
    const film = page.waitForEvent('download', { timeout: 120_000 })
    await page.locator('.loop-export').getByRole('button').click()
    const bytes = readFileSync(await (await film).path())
    if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, 'fold.mp4'), bytes)
    await page.keyboard.press('Escape')
    const ground = await page.evaluate(async (data) => {
      const video = document.createElement('video')
      video.muted = true
      video.src = `data:video/mp4;base64,${data}`
      await new Promise((done, failed) => ((video.onloadeddata = done), (video.onerror = failed)))
      const canvas = Object.assign(document.createElement('canvas'), { width: 80, height: 100 })
      const context = canvas.getContext('2d', { willReadFrequently: true })!
      const shares: number[] = []
      for (const part of [0, 0.5]) {
        const sought = new Promise((done) => (video.onseeked = done))
        video.currentTime = part * video.duration + 0.001
        await sought
        context.drawImage(video, 0, 0, 80, 100)
        const { data: pixels } = context.getImageData(0, 0, 80, 100)
        shares.push(pixels.filter((_, index) => index % 4 === 0).reduce((sum, red) => sum + (red < 40 ? 1 : 0), 0) / 8000)
      }
      return shares
    }, bytes.toString('base64'))
    // The two pleats hide just under half of the sheet, and the ground shows there.
    assert.ok(ground[0] > ground[1] + 0.2, `the film does not open: dark shares ${ground.join(', ')}`)
    await ok('the fold opens and closes in the exported video')
  }
  await folds.getByRole('switch', { name: 'Fold the page' }).click()
  await page.waitForFunction(() => !document.querySelector('.layout-canvas__effects'))
  const flat = await kept()
  assert.ok(!flat.fold && !flat.timeline?.tracks?.length, 'a page without a fold keeps its track')
  // It opened as a page of its own, beside this one.
  await page.goBack()
  await page.waitForFunction(() => document.title === 'Echo | ATOM63')
  assert.deepEqual(await kept(), unfolded, 'the page before the sample is not as it was')
  await ok('a folded page shows closed, opens under a hand, folds by its panel and its loop, and lies flat without it')

  // Two folded sheets on a page: turned over, edited on both sides from the inside, made separate, and exported.
  // Without a graphics card every step here waits for the sheets, and for each paper's small picture of them.
  page.setDefaultTimeout(90_000)
  await pageMenu('Open the sample with two sheets')
  const topBar = (name: string) => page.locator('.top-bar').getByRole('button', { name })
  const sheetPicture = (id: string) => page.locator(`[data-element="${id}"] image`)
  await sheetPicture('back').waitFor({ timeout: 90_000 })
  await settled()
  const sides = async (name: string) => (await kept()).sheets![name].elements.map(({ id, side = 'front' }) => `${id} ${side}`)
  const middleOfSheet = await onScreen(500, 600)
  const editing = page.getByRole('radiogroup', { name: 'Side of the sheet' }).or(page.getByRole('group', { name: 'Side of the sheet' }))
  await page.mouse.click(middleOfSheet.x, middleOfSheet.y)
  const upright = await sheetPicture('front').getAttribute('href')
  await bar.getByRole('button', { name: 'Turn over' }).click()
  assert.equal((await element('front') as { flip?: boolean }).flip, true)
  await page.waitForFunction((was) => document.querySelector('[data-element="front"] image')?.getAttribute('href') !== was, upright, { timeout: 60_000 })
  await topBar('Undo').click()
  assert.equal((await element('front') as { flip?: boolean }).flip, undefined)
  await settled()
  const twoSheets = await kept()
  // The slider folds the sheet under the hand: the paper keeps its size and its top edge, the canvas follows before the hand lets go, and the drag is one step back.
  {
    const track = (await bar.getByRole('slider', { name: 'Folded' }).boundingBox())!
    const closed = await sheetPicture('front').getAttribute('href')
    await page.mouse.move(track.x + track.width - 2, track.y + track.height / 2)
    await page.mouse.down()
    await page.mouse.move(track.x + track.width * 0.5, track.y + track.height / 2, { steps: 4 })
    await page.waitForFunction((was) => document.querySelector('[data-element="front"] image')?.getAttribute('href') !== was, closed)
    await page.mouse.move(track.x + track.width * 0.25, track.y + track.height / 2, { steps: 4 })
    await page.mouse.up()
    const [was, now] = [twoSheets, await kept()].map(({ elements }) => elements.find(({ id }) => id === 'front')!.frame as { x: number; y: number; w: number; h: number })
    assert.ok(Math.abs(now.w - was.w) < 2 && now.h > 2 * was.h && Math.abs(now.y - was.y) < 5, `the sheet does not open where it lies: ${JSON.stringify([was, now])}`)
    await topBar('Undo').click()
    assert.deepEqual(await kept(), twoSheets, 'folding is not one step back')
    await settled()
  }
  await page.mouse.dblclick(middleOfSheet.x, middleOfSheet.y)
  await editing.waitFor()
  assert.equal(await page.locator('.page-timeline').count(), 0, 'a sheet has a loop of its own')
  await page.locator('[data-element="quiet"]').waitFor({ state: 'attached' })
  assert.equal(await page.locator('[data-element="loud"]').count(), 0, 'the back shows on the front')
  await editing.getByText('Back', { exact: true }).click()
  await page.locator('[data-element="loud"]').waitFor({ state: 'attached' })
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'sheet-back.png') })
  await library('Text')
  await page.locator('.library-texts').getByRole('button').first().click()
  await page.keyboard.press('Escape')
  assert.deepEqual(await sides('quiet'), ['quiet front', 'loud back', 'text back'])
  assert.deepEqual((await kept()).sheets!.loud, twoSheets.sheets!.loud, 'the other sheet changed')
  await topBar('Done').click()
  await editing.waitFor({ state: 'detached' })
  await bar.getByRole('button', { name: 'Edit sheet' }).waitFor()
  await topBar('Undo').click()
  assert.deepEqual((await kept()).sheets, twoSheets.sheets, 'undo does not reach into a sheet')
  // A copy lays the same sheet down until it is made separate; a sheet nobody lays down is gone.
  await bar.getByRole('button', { name: 'Duplicate' }).click()
  assert.deepEqual(Object.keys((await kept()).sheets!), ['quiet', 'loud'])
  await bar.getByRole('button', { name: 'Make separate' }).click()
  assert.equal(Object.keys((await kept()).sheets!).length, 3)
  await bar.getByRole('button', { name: 'Delete' }).click()
  assert.deepEqual((await kept()).sheets, twoSheets.sheets)
  await library('Paper')
  await page.getByRole('button', { name: 'Add a folded sheet' }).click()
  assert.equal((await element('sheet') as { sheet?: string }).sheet, 'sheet-1')
  await bar.getByRole('button', { name: 'Delete' }).click()
  await settled()
  {
    const files: Download[] = []
    page.on('download', (download) => files.push(download))
    await page.locator('.tool-export__trigger').click()
    // At 1x: the machines that run this have no graphics card.
    await page.locator('#tool-export-scale').click()
    await page.getByRole('option').first().click()
    await page.locator('.tool-export').getByRole('button').filter({ hasText: 'Export PNG' }).click()
    for (let waited = 0; files.length < 3 && waited < 900; waited += 1) await page.waitForTimeout(100)
    await page.keyboard.press('Escape')
    const file = async (end: string) => readFileSync(await files.find((item) => item.suggestedFilename().endsWith(end))!.path())
    const png = await file('.png')
    if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, 'sheets.png'), png)
    assert.deepEqual((JSON.parse(String(await file('.json'))) as AxisPage).sheets, twoSheets.sheets)
    assert.equal(String(await file('.svg')).match(/href="data:image\/png/g)?.length, 3, 'the SVG does not hold both sheets and the tape')
    const [above, below, beside] = await page.evaluate(async (data) => {
      const image = new Image()
      image.src = `data:image/png;base64,${data}`
      await image.decode()
      const context = Object.assign(document.createElement('canvas'), { width: 160, height: 213 }).getContext('2d')!
      context.drawImage(image, 0, 0, 160, 213)
      return [[30, 32, 90, 60], [30, 118, 90, 60], [2, 2, 150, 12]].map(([x, y, w, h]) => context.getImageData(x, y, w, h).data.reduce((sum, value, i) => sum + (i % 4 === 3 ? 0 : value), 0) / (3 * w * h))
    }, png.toString('base64'))
    assert.ok(above > 90 && below > 70 && beside < 10, `the export has no sheets: ${[above, below, beside].join(', ')}`)
  }
  const sheetsAt = new URLSearchParams((await page.evaluate(() => location.hash)).split('?')[1]).get('page')
  await page.goBack()
  await page.waitForFunction(() => document.title === 'Echo | ATOM63')
  // Home lists only so many pages below: this one is not among them.
  await page.evaluate((id) => ['page', 'page-picture'].forEach((kind) => localStorage.removeItem(`axis-studio:${kind}:${id}`)), sheetsAt)
  page.setDefaultTimeout(30_000)
  await ok('sheets lie on a page, turn over, are edited on both sides from the inside, and are in the export')

  // A window too narrow for a third column shows the settings in the library's place.
  await page.setViewportSize({ width: 900, height: 900 })
  await library('Layers')
  await page.locator('.layout-layer__name').first().click()
  await settingsToggle.click()
  assert.ok(await details.first().isVisible(), 'a narrow window shows no settings')
  const spill = await bar.locator('.context-bar__main').evaluate((node) => node.scrollWidth - node.clientWidth)
  assert.ok(spill <= 0, `the bar over the page is ${spill}px too wide in a narrow window`)
  for (const width of [1024, 1210, 1280]) {
    await page.setViewportSize({ width, height: 900 })
    const left = await page.locator('.layout-view').evaluate((node) => node.clientWidth)
    assert.ok(left >= 540, `a window ${width}px wide leaves the page ${left}px beside the settings`)
  }
  await details.first().getByRole('button', { name: 'Close' }).click()
  await page.setViewportSize({ width: 1440, height: 900 })
  await ok('a narrow window keeps the settings of what is selected')

  // The library closes from its head, its rail item and the keyboard, and stays closed on the next page.
  const panel = page.locator('.library')
  const wasWide = (await page.locator('.layout-view').boundingBox())!.width
  await panel.getByRole('button', { name: 'Close the library' }).click()
  await panel.waitFor({ state: 'detached' })
  assert.ok((await page.locator('.layout-view').boundingBox())!.width > wasWide + 300, 'the page does not take the room of the closed library')
  assert.equal(await rail.locator('[aria-pressed="true"]').count(), 0, 'the rail shows an open section with the library closed')
  await page.reload()
  await page.locator('.layout-editor').waitFor()
  assert.equal(await panel.count(), 0, 'the library is open again after a reload')
  await settled()
  await page.keyboard.press('Control+b')
  await panel.waitFor()
  await library('Layers')
  await rail.getByRole('button', { name: 'Layers', exact: true }).click()
  await panel.waitFor({ state: 'detached' })
  await library('Layers')
  await panel.waitFor()
  // Every bar along the top is one height, on home as in the editor.
  const bars = () => page.evaluate(() => [...document.querySelectorAll('[data-slot="app-view-top-bar"], .inspector-bar, .context-bar')].map((node) => Math.round(node.getBoundingClientRect().height)))
  assert.deepEqual(new Set(await bars()), new Set([48]))
  await ok('the library closes and opens, and the bars are one height')

  // A link from when each tool had a page of its own opens a new page with that picture, in place of the link.
  const oldLink = async (link: string, id: string) => {
    await page.goto(`${url}${link}`)
    await page.waitForFunction(() => location.hash.startsWith('#/layout?') && location.hash.includes('page='), undefined, { timeout: 60_000 })
    await page.locator(`[data-element="${id}"] image`).waitFor({ timeout: 90_000 })
  }
  const lastPreset = tools.find(({ id }) => id === 'contour')!.presets.filter(({ parameters }) => (parameters['layout.mode'] ?? 'off') === 'off').at(-1)!.id
  await oldLink(`#/tools/contour?seed=7&preset=${lastPreset}`, 'contour')
  await library('Colours')
  await page.locator('.library-palettes').getByRole('button').nth(3).click()
  await page.waitForFunction(() => localStorage.getItem(`axis-studio:page:${new URLSearchParams(location.hash.split('?')[1]).get('page')}`) !== null)
  assert.deepEqual((await kept()).elements, [{ id: 'contour', tool: 'contour', preset: lastPreset, seed: 7 }])
  const here = await page.evaluate(() => location.hash)
  await oldLink('#tools/image-stretch', 'image-stretch')
  await oldLink('#/tools/region-pattern?seed=7&v=AAAA', 'region-pattern')
  await page.getByText(/no longer supported/).first().waitFor()
  // A retired procedure's link lands on a preset with type: a page with its words, arranged.
  await oldLink('#/tools/layout-solver?seed=3', 'subject-mask')
  const solved = await kept()
  assert.equal(solved.layout?.title, '光与物')
  assert.ok(solved.layout?.pick, 'the engine did not arrange the page of the retired link')
  const [mask] = solved.elements.filter((item) => 'tool' in item)
  assert.equal('tool' in mask && mask.seed, 3)
  for (const [link, said] of [['#/tools/no-such-tool', 'There is no tool called "no-such-tool"'], ['#/tools', undefined]] as const) {
    await page.goto(`${url}${link}`)
    await page.locator('.home__tools').waitFor()
    if (said) await page.getByText(said).waitFor()
    assert.ok(!(await page.evaluate(() => location.hash)).includes('tools'), `${link} should lead home`)
  }
  await ok('links to the old tool pages open as pages')

  // A tool on the index opens a new page beside the others; looking at it keeps nothing.
  const count = () => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('axis-studio:page:')).length)
  const pages = page.locator('.library-pages')
  const had = await count()
  await page.goto(url)
  await page.locator('.home__tools').getByRole('link', { name: /^Contour/ }).click()
  await page.locator('[data-element="contour"] image').waitFor({ timeout: 90_000 })
  assert.ok(await details.first().getByRole('slider').first().isVisible(), 'a new page from a tool opens without the settings of its picture')
  assert.equal(await count(), had, 'a page nobody changed is kept')
  await library('Colours')
  await page.locator('.library-palettes').getByRole('button').nth(3).click()
  await page.waitForFunction((was) => Object.keys(localStorage).filter((key) => key.startsWith('axis-studio:page:')).length === was + 1, had)
  await ok('a tool on the index opens a new page, kept from its first change')

  // The list walks from page to page, and names, copies and deletes them.
  // Whether the open page has a picture. Asked at once, before it has rested half a second and drawn its own.
  const pictured = () => {
    const id = new URLSearchParams(window.location.hash.split('?')[1]).get('page')
    return window.localStorage.getItem(`axis-studio:page-picture:${id}`) !== null
  }
  await library('Pages')
  const mine = await kept()
  await pageMenu('Rename')
  await page.getByLabel('Name', { exact: true }).fill('Survey')
  await page.keyboard.press('Enter')
  await pages.getByRole('button', { name: 'Survey', exact: true }).waitFor()
  assert.equal(await page.title(), 'Survey | ATOM63')
  // Its own picture, not another page's: a fast machine gets here before the page has rested.
  await page.waitForFunction(pictured, undefined, { timeout: 30_000 })
  await pageMenu('Duplicate page')
  await pages.getByRole('button', { name: 'Survey copy', exact: true }).waitFor()
  assert.deepEqual(await kept(), mine)
  assert.ok(await page.evaluate(pictured), 'a copy starts without a picture')
  await library('Pages')
  await pageMenu('Delete page')
  await page.locator('[data-sonner-toast]').filter({ hasText: 'Survey copy' }).getByRole('button', { name: 'Undo' }).click()
  await page.waitForFunction(() => document.title === 'Survey copy | ATOM63')
  assert.ok(await page.evaluate(pictured), 'a page that comes back has lost its picture')
  assert.deepEqual(await kept(), mine)
  assert.equal(await count(), had + 2)
  await pages.getByRole('button', { name: 'Survey', exact: true }).click()
  await page.waitForFunction(() => document.title === 'Survey | ATOM63')
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'pages.png') })
  await page.goto(`${url}${here}`)
  await page.locator('[data-element="contour"] image').waitFor({ timeout: 90_000 })
  assert.equal(((await element('contour')) as { seed?: number } | undefined)?.seed, 7, 'another page changed this one')
  await ok('pages are walked, named, copied and deleted, and a deleted one comes back')

  // Home lists the same pages, the one changed last first, and does the same things without leaving.
  await page.goto(url)
  const mineList = page.locator('.home__pages')
  const tile = (name: string) => mineList.getByRole('link', { name: new RegExp(`^${name}(?! copy)`) })
  const homeMenu = async (name: string, item: string) => {
    // The menu before this one fades out: until it is gone its items answer to the same names.
    await page.waitForFunction(() => !document.querySelector('[role="menuitem"]'))
    await tile(name).hover()
    await mineList.getByRole('button', { name: `Actions for ${name}`, exact: true }).click()
    await page.getByRole('menuitem', { name: item }).click()
    // The menu fades out: opened again at once, the next one would show beside it.
    await page.getByRole('menuitem').first().waitFor({ state: 'detached' })
  }
  await tile('Survey').waitFor()
  // Past eleven pages home folds the rest away.
  assert.equal(await mineList.getByRole('listitem').count(), 12, 'home shows more pages than two rows before it is asked')
  await button('Show all').click()
  assert.equal(await mineList.getByRole('listitem').count(), (await count()) + 1, 'home lists every page, and a blank one')
  const listed = await count()
  await homeMenu('Survey', 'Rename')
  await page.getByLabel('Name', { exact: true }).fill('Atlas')
  await page.keyboard.press('Enter')
  await tile('Atlas').waitFor()
  await homeMenu('Atlas', 'Duplicate page')
  await tile('Atlas copy').locator('img').waitFor()
  await homeMenu('Atlas copy', 'Delete page')
  await tile('Atlas copy').waitFor({ state: 'detached' })
  await page.locator('[data-sonner-toast]').filter({ hasText: 'Atlas copy' }).getByRole('button', { name: 'Undo' }).click()
  await tile('Atlas copy').locator('img').waitFor()
  await homeMenu('Atlas copy', 'Delete page')
  assert.equal(await count(), listed)
  assert.ok(!(await page.evaluate(() => location.hash)).includes('layout'), 'home was left')
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'mineList.png') })
  await ok('home names, copies and deletes pages, and brings one back')

  // A poster of the library is shown large, by its address too, and Remix opens a copy of its page with its photos.
  await page.locator('.home__library .home-tile__link').first().click()
  await page.getByRole('dialog').waitFor()
  await page.goBack()
  await page.locator('.home__library').waitFor()
  await page.goto(`${url}#/library?set=dense`)
  await page.locator('.home-tile__link').nth(1).click()
  await page.getByRole('dialog').waitFor()
  await page.getByRole('dialog').getByRole('button', { name: 'Next poster' }).click()
  await page.waitForFunction(() => decodeURIComponent(location.hash).endsWith('poster=dense/five-hills'))
  await page.goBack()
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(() => location.hash), '#/library?set=dense', 'back does not close the poster')
  await page.locator('.home-tile__link').first().click()
  await page.getByRole('dialog').waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(() => location.hash), '#/library?set=dense')
  await page.goto(`${url}#/library?poster=${encodeURIComponent('dense/last-boat')}`)
  await page.getByRole('dialog').getByRole('button', { name: 'Remix' }).click()
  await page.waitForFunction(() => document.title === 'Last boat | ATOM63')
  // Its paper is drawn on a canvas over the elements, so the photo is there without being seen itself.
  await page.locator('[data-element="pic1"] image').waitFor({ state: 'attached', timeout: 90_000 })
  await page.locator('.layout-canvas__art[data-covered]').waitFor({ state: 'attached' })
  assert.equal(await count(), listed + 1, 'a remixed poster is a page of its own')
  // The time stands in a frame that runs far off the page: the mark of the choice keeps to the words.
  const paperBox = (await page.locator('.layout-canvas__page').boundingBox())!
  await library('Layers')
  await layerNamed('21:52').first().click()
  const marked = (await page.locator('.layout-selection__frame').boundingBox())!
  assert.ok(marked.x >= paperBox.x - 2 && marked.x + marked.width <= paperBox.x + paperBox.width + 2, `the time is marked ${Math.round(marked.width)} px wide on a page of ${Math.round(paperBox.width)}`)
  await page.goto(`${url}#/library`)
  await page.getByRole('searchbox', { name: 'Search posters' }).fill('dense boat')
  assert.deepEqual(await page.locator('.home-tile__name').allTextContents(), ['Last boat', 'Last boat'])
  await page.getByRole('searchbox', { name: 'Search posters' }).fill('末班船 dense')
  assert.deepEqual(await page.locator('.home-tile__name').allTextContents(), ['Last boat', 'Last boat'])
  await page.goto(url)
  await homeMenu('Last boat', 'Delete page')
  await tile('Last boat').first().waitFor({ state: 'detached' })
  await ok('the library shows its posters large and opens them as pages')

  // A sample opens as a new page that is not kept until it changes; a file is kept at once.
  await page.locator('.home__tools').getByRole('link', { name: /^Folded sample/ }).click()
  await page.waitForFunction(() => document.querySelectorAll('[data-element]').length > 5, undefined, { timeout: 30_000 })
  assert.equal(await count(), listed, 'a sample nobody changed is kept')
  await page.goto(url)
  await page.locator('input[type=file][accept*=json]').setInputFiles({ name: 'Harbour.axis.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(mine)) })
  await page.waitForFunction(() => document.title === 'Harbour | ATOM63')
  assert.deepEqual(await kept(), mine)
  // A tool's configuration is a page with that picture over the whole of it, moving as it did; the camera stays behind.
  const swing = (target: string, a: number | string, b: number | string) => ({ target, keys: [{ t: 0, value: a, ease: 'smooth' }, { t: 0.5, value: b, ease: 'smooth' }] })
  const moving = { seconds: 2, fps: 30, tracks: [swing('__seed', 5, 9), swing('__camera', '1|0.5|0.5', '2|0.5|0.5')] }
  await page.goto(url)
  await page.locator('input[type=file][accept*=json]').setInputFiles({ name: 'signs.axis.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ format: 'axis/1', tool: 'sign-wall', seed: 5, canvas: { width: 1600, height: 1600 }, timeline: moving })) })
  // Asked for before the picture: the note is gone after a few seconds.
  await page.getByText(/^Camera moves and changes of a choice did not come along/).waitFor()
  await page.locator('[data-element="sign-wall"] image').waitFor({ timeout: 90_000 })
  const signs = await element('sign-wall')
  assert.deepEqual([(await kept()).canvas, (signs as { seed?: number }).seed, signs?.frame], ['1:1', 5, undefined])
  assert.deepEqual((await kept()).timeline?.tracks.map(({ target }) => target), ['sign-wall.seed'])
  assert.equal(await count(), listed + 2)
  await page.goto(`${url}${here}`)
  await page.locator('[data-element="contour"] image').waitFor({ timeout: 90_000 })
  await ok('home opens samples and files as pages of their own')

  // An older page keeps its photo when newer photos push it out of the picker.
  const plain = (hue: number) =>
    page.evaluate((hue) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 80, height: 100 })
      const pen = canvas.getContext('2d')!
      pen.fillStyle = `hsl(${hue} 80% 50%)`
      pen.fillRect(20, 20, 40, 60)
      return canvas.toDataURL('image/png').split(',')[1]
    }, hue)
  await pageMenu('New page')
  await page.getByText('Choose a graphic or text').waitFor()
  await library('Photos')
  const upload = async (hue: number) => {
    const buffer = Buffer.from(await plain(hue), 'base64')
    await page.locator('.library input[type=file]').setInputFiles({ name: `${hue}.png`, mimeType: 'image/png', buffer })
    await page.locator('.library-grid').getByRole('button', { name: `${hue}.png` }).waitFor({ timeout: 30_000 })
  }
  // A file that is no picture is refused in the page's own words.
  await page.locator('.library input[type=file]').setInputFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') })
  await page.locator('.library').getByText('this file does not open').waitFor()
  await upload(0)
  await settled()
  const withPhoto = await page.evaluate(() => location.hash)
  await pageMenu('New page')
  await page.waitForFunction((was) => location.hash !== was, withPhoto)
  await page.getByText('Choose a graphic or text').waitFor()
  for (const hue of [40, 80, 120, 160, 200, 240]) await upload(hue)
  await settled()
  await page.goto('about:blank')
  await page.goto(`${url}${withPhoto}`)
  await page.locator('[data-element="subject-mask"] image').waitFor({ timeout: 90_000 })
  await settled()
  await page.locator('.layout-canvas__svg').focus()
  await library('Layers')
  await page.locator('.layout-layer__name').first().click()
  assert.equal(await page.getByText('This browser no longer has').count(), 0, 'the photo of an older page is lost')
  await ok('an older page keeps its photo')

  // An exported page carries its photo: another browser opens it with the photo, and draws the same.
  {
    const saves: Download[] = []
    const onDownload = (download: Download) => saves.push(download)
    page.on('download', onDownload)
    const drawn = () => page.locator('[data-element="subject-mask"] image').first().getAttribute('href').then((href) => page.evaluate(async (from) => (await fetch(from!)).text(), href))
    await page.locator('.tool-export__trigger').click()
    await page.locator('.tool-export').getByRole('button').filter({ hasText: 'Export PNG' }).click()
    for (let waited = 0; saves.length < 3 && waited < 100; waited += 1) await page.waitForTimeout(100)
    page.off('download', onDownload)
    const carried = JSON.parse(readFileSync(await saves.find((download) => download.suggestedFilename().endsWith('.json'))!.path(), 'utf8')) as AxisPage
    assert.deepEqual(Object.keys(carried.photos ?? {}), ['0.png'])
    assert.deepEqual(resolvePage(carried, tools).issues, [])
    assert.ok(!JSON.stringify(await kept()).includes('data:image'), 'the photo is in the page the browser keeps')
    const picture = await drawn()
    const elsewhere = await (await browser.newContext({ locale: 'en-US', viewport: { width: 1440, height: 980 } })).newPage()
    await elsewhere.goto(url)
    await elsewhere.locator('input[type=file][accept*=json]').setInputFiles({ name: 'carried.axis.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(carried)) })
    for (const again of [false, true]) {
      if (again) await elsewhere.reload()
      await elsewhere.locator('[data-element="subject-mask"] image').first().waitFor({ timeout: 90_000 })
      const there = await elsewhere.locator('[data-element="subject-mask"] image').first().getAttribute('href').then((href) => elsewhere.evaluate(async (from) => (await fetch(from!)).text(), href))
      assert.equal(there, picture, again ? 'the photo is gone after a reload' : 'another browser draws the page differently')
    }
    await elsewhere.context().close()
    await ok('an exported page carries its photo to another browser')
  }

  // A picture that is asked for a character its faces lack says which.
  await page.goto('about:blank')
  await page.goto(`${url}#/layout?tool=glyph-fill`)
  await page.locator('#tool-input-container').fill('🎄')
  await page.locator('.layout-notices').getByText('🎄').waitFor({ timeout: 30_000 })
  await page.locator('#tool-input-container').fill('木')
  await page.locator('.layout-notices').waitFor({ state: 'detached' })
  await ok('a character no face has is named')

  // Construction lines lie over the whole page: a press goes to what they are drawn on, and they follow it as it is dragged.
  {
    const lined = { format: 'axis/2', elements: [
      { id: 'block', shape: [{ d: 'M0 0H100V100H0Z' }], frame: { x: 400, y: 600, w: 500, h: 500 } },
      { id: 'lines', tool: 'construction', parameters: { 'lines.style': 'measure', 'lines.numbers': false }, frame: { x: 0, y: 0, w: 1600, h: 2000 } },
    ] }
    const other = await (await browser.newContext({ locale: 'en-US', viewport: { width: 1440, height: 980 } })).newPage()
    await other.goto(url)
    await other.locator('input[type=file][accept*=json]').setInputFiles({ name: 'lined.axis.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(lined)) })
    const drawn = other.locator('.layout-canvas__svg [data-element="lines"]')
    // A level line has no height, which counts as hidden.
    await drawn.locator('path').first().waitFor({ state: 'attached', timeout: 90_000 })
    const before = await drawn.innerHTML()
    const box = (await other.locator('[data-element="block"]').first().boundingBox())!
    await other.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await other.mouse.down()
    await other.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 60)
    await other.waitForFunction((was) => document.querySelector('.layout-canvas__svg [data-element="lines"]')?.innerHTML !== was, before, { timeout: 5000 })
    await other.mouse.up()
    const after = (await other.locator('[data-element="block"]').first().boundingBox())!
    assert.ok(after.y - box.y > 30, 'the lines take the press meant for the block under them')
    await other.context().close()
    await ok('construction lines let a press through and follow what they are drawn on')
  }

  // A page with rows is arranged as a dense poster: every word is set, and the next one is another arrangement.
  {
    const dense = {
      format: 'axis/2',
      elements: [
        { id: 'lamp', tool: 'subject-mask', preset: 'cutout', inputs: { subject: { sample: 'table-lamp' } }, frame: { columns: [2, 8], rows: [3, 9] } },
        { id: 'rows', tool: 'data-chart', inputs: { rows: 'Hall  12 min\n* Kitchen  97 min\nStairs  8 min' }, frame: { columns: [1, 12], rows: [11, 15] } },
      ],
      layout: { title: 'Lights Out', subtitle: 'How long each lamp was on', meta: '7 March · From 18:00 · Mill weir', body: 'The rule\nThe last one up turns it off.\n\nBring\nA torch and warm socks.', picture: 'lamp' },
    }
    const elsewhere = await (await browser.newContext({ locale: 'en-US', viewport: { width: 1440, height: 980 } })).newPage()
    await elsewhere.goto(url)
    await elsewhere.locator('input[type=file][accept*=json]').setInputFiles({ name: 'dense.axis.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(dense)) })
    await elsewhere.locator('[data-element="lamp"] image').first().waitFor({ state: 'attached', timeout: 90_000 })
    await elsewhere.locator('.studio-rail').getByRole('button', { name: 'Arrange', exact: true }).click()
    const arrange = elsewhere.getByRole('region', { name: 'Arrange' })
    const kinds: string[] = []
    for (const [pick, press] of [[1, 'Generate'], [2, 'Next']] as const) {
      await arrange.getByRole('button', { name: press }).click()
      await arrange.getByRole('status').filter({ hasText: new RegExp(`^${pick} / \\d+$`) }).waitFor({ timeout: 90_000 })
      const there = await elsewhere.evaluate(() => (JSON.parse(localStorage.getItem(`axis-studio:page:${new URLSearchParams(location.hash.split('?')[1]).get('page')}`)!) as { page: { elements: { text?: string }[] } }).page)
      const said = there.elements.map(({ text }) => text ?? '').join(' ').replace(/\s+/g, ' ').toLowerCase()
      for (const words of ['lights', 'out', 'how long each lamp was on', '7 march', 'from 18:00', 'mill weir', 'the last one up turns it off.', 'a torch and warm socks.']) assert.ok(said.includes(words), `${words} is not on the dense poster: ${said}`)
      assert.deepEqual(resolvePage(there as never, tools).issues, [])
      if (process.env.SHOTS) await elsewhere.screenshot({ path: join(process.env.SHOTS, `dense-${pick}.png`) })
      kinds.push(JSON.stringify(there.elements))
    }
    assert.notEqual(kinds[0], kinds[1])
    // Asked for by name, a page without a chart is one too, and the rows typed with its words become its chart.
    await elsewhere.locator('input[type=file][accept*=json]').setInputFiles({ name: 'asked.axis.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ format: 'axis/2', elements: [], layout: { title: 'Lights Out', subtitle: 'How long each lamp was on', meta: '7 March · From 18:00', body: 'Bring\nA torch.' } })) })
    await arrange.getByText('Dense: many groups', { exact: true }).click()
    await arrange.getByRole('textbox', { name: /^Rows/ }).fill('Hall  12 min\n* Kitchen  97 min\nStairs  8 min')
    await arrange.getByRole('button', { name: 'Generate' }).click()
    await arrange.getByRole('status').filter({ hasText: /^1 \/ \d+$/ }).waitFor({ timeout: 90_000 })
    const asked = await elsewhere.evaluate(() => (JSON.parse(localStorage.getItem(`axis-studio:page:${new URLSearchParams(location.hash.split('?')[1]).get('page')}`)!) as { page: AxisPage }).page)
    assert.ok(asked.elements.some((element) => 'tool' in element && element.tool === 'data-chart'), 'the typed rows did not become a chart')
    if (process.env.SHOTS) await elsewhere.screenshot({ path: join(process.env.SHOTS, 'dense-asked.png') })
    await elsewhere.context().close()
    await ok('a page with rows, or one asked for by name, is arranged as a dense poster, with every word')
  }

  // A look is laid over the arrangement, and goes again when it is taken off.
  {
    const looked = { format: 'axis/2', elements: [{ id: 'art', tool: 'photo-print', inputs: { subject: { sample: 'runner' } }, frame: { columns: [2, 10], rows: [3, 12] } }], layout: { title: 'Late Again', subtitle: 'For people who miss the bus', meta: '12 April', picture: 'art' } }
    const other = await (await browser.newContext({ locale: 'en-US', viewport: { width: 1440, height: 980 } })).newPage()
    await other.goto(url)
    await other.locator('input[type=file][accept*=json]').setInputFiles({ name: 'look.axis.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(looked)) })
    await other.locator('[data-element="art"] image').first().waitFor({ state: 'attached', timeout: 90_000 })
    await other.locator('.studio-rail').getByRole('button', { name: 'Arrange', exact: true }).click()
    const arrange = other.getByRole('region', { name: 'Arrange' })
    const pageNow = () => other.evaluate(() => (JSON.parse(localStorage.getItem(`axis-studio:page:${new URLSearchParams(location.hash.split('?')[1]).get('page')}`)!) as { page: AxisPage }).page)
    for (const [look, tool] of [['Tiles', 'photo-tiles'], ['Glass', 'ribbed-glass'], ['None', '']] as const) {
      await arrange.getByText(look, { exact: true }).click()
      await arrange.getByRole('button', { name: 'Generate' }).click()
      await arrange.getByRole('status').filter({ hasText: /^1 \/ \d+$/ }).waitFor({ timeout: 90_000 })
      const laid = (await pageNow()).elements.flatMap((element) => ('tool' in element && element.id !== 'art' ? [element.tool] : []))
      assert.deepEqual(laid, tool ? [tool] : [], `${look} laid ${laid}`)
      if (process.env.SHOTS) {
        if (tool) await other.locator('.layout-canvas__svg [data-element="look"]').first().waitFor({ state: 'attached', timeout: 90_000 })
        await other.waitForTimeout(3000)
        await other.screenshot({ path: join(process.env.SHOTS, `look-${tool || 'none'}.png`) })
      }
    }
    await other.context().close()
    await ok('a look is laid over the arrangement and taken off again')
  }

  // Home shows the kept pages first; without any it starts with what a page can be made from.
  await page.goto(`${url}#/`)
  await page.locator('.home__pages .home-tile__link').first().waitFor()
  await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('axis-studio:page')).forEach((key) => localStorage.removeItem(key)))
  await page.reload()

  // The tools as pictures; pointing at one plays its loop.
  const toolTiles = page.locator('.home__tools .home-tile').filter({ has: page.locator('.tool-preview') })
  await toolTiles.first().waitFor({ timeout: 15_000 })
  if (await page.locator('.home__pages').count()) throw new Error('home shows a list of pages when none is kept')
  const shown = await toolTiles.count()
  if (shown !== 26) throw new Error(`home should list 26 tools, got ${shown}`)
  if (await page.getByRole('button', { name: /^Actions for/ }).count()) throw new Error('a tool on home should have no menu: it has no page of its own')
  await toolTiles.filter({ hasText: 'Image Stretch' }).hover()
  await toolTiles.filter({ hasText: 'Image Stretch' }).locator('.tool-preview[data-playing]').waitFor({ timeout: 60_000 })
  const painted = await toolTiles.filter({ hasText: 'Image Stretch' }).locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
    const data = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data ?? []
    let lit = 0
    for (let i = 0; i < data.length; i += 4 * 97) if (data[i + 3] > 0) lit += 1
    return canvas.width > 0 && lit > 100
  })
  if (!painted) throw new Error('a tool on home did not paint')
  // The head carries the ATOM63 favicon set and title, and every icon it links resolves.
  const head = await page.evaluate(() => ({
    title: document.title,
    links: [...document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"], link[rel="apple-touch-icon"], link[rel="manifest"]')].map((link) => link.href),
    image: document.querySelector<HTMLMetaElement>('meta[property="og:image"]')?.content,
  }))
  if (head.title !== 'Agent visual experiment') throw new Error(`title should be "Agent visual experiment", got "${head.title}"`)
  if (head.links.length < 4 || head.links.some((href) => !href.includes('/favicons/'))) throw new Error(`head should link the ATOM63 favicons, got ${head.links.join(', ')}`)
  if (!head.image?.endsWith('/og.png')) throw new Error(`og:image should be the ATOM63 og.png, got ${head.image}`)
  for (const href of [...head.links, new URL('/og.png', page.url()).href]) {
    const response = await page.request.get(href)
    if (!response.ok()) throw new Error(`${href} should load, got ${response.status()}`)
  }
  await ok('home shows the tools, and its head links the icons')

  assert.deepEqual(errors, [])
} catch (error) {
  await page.screenshot({ path: 'test-results/layout-ui.png' }).catch(() => undefined)
  throw error
} finally {
  await browser.close()
  await server.close()
}
