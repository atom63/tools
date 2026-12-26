import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { run as runAxis } from '../cli/main'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { selectOption } from './selectOption'
import { typeOnRoles } from './typeRoles'
import { findTool, tools } from '../src/tools'
import { defaultRatio, RATIO_SIZES, toolRatios } from '../src/tools/ratios'
import { videoSize } from '../src/tools/timeline'
import { buildToolRequest } from '../src/tools/request'
import { loadAllSampleImages } from '../src/tools/image/store'
import { svgDataUrl } from '../src/engine/render'
import { readToolAsset } from './toolAssets'

/*
 * A tool's own page. Only the local workspace has them (`npm run studio`), so the studio is served on an
 * empty folder. What the site has instead, home and the layout editor, is checked by `verify:layout-ui`.
 */

const folder = mkdtempSync(join(tmpdir(), 'axis-tool-ui-'))
process.env.AXIS_WORKSPACE = folder
const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
await server.listen()
const url = server.resolvedUrls?.local[0]
if (!url) {
  await server.close()
  throw new Error('Unable to start tool UI verification server')
}
const index = `${url}#/tools-index`

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || process.env.PW_CHROMIUM || undefined })
// English UI (the browser language decides); the phone check runs the Chinese one.
const page = await (await browser.newContext({ acceptDownloads: true, locale: 'en-US', viewport: { width: 1440, height: 980 } })).newPage()
const errors: string[] = []
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text())
})
page.on('pageerror', (error) => errors.push(error.message))
const fontRequests: string[] = []
page.on('request', (request) => {
  if (request.url().includes('/fonts/')) fontRequests.push(new URL(request.url()).pathname)
})

/** Export lives in a popover in the stage header; open it before using its controls. */
async function openExport() {
  if (await page.locator('.tool-export').isVisible()) return
  await page.locator('.tool-export__trigger').click()
  await page.locator('.tool-export').waitFor({ state: 'visible' })
}

/** The export popover sits on a real layer above the timeline and the stage. */
async function exportLayer() {
  await openExport()
  // A layer token that no longer resolves leaves it on `auto`, under the timeline's buttons.
  const layer = await page.evaluate(() => getComputedStyle(document.querySelector('.tool-export')!.parentElement!).zIndex)
  if (!(Number(layer) > 1)) throw new Error(`export: the popover's layer is ${layer}, so the timeline can sit above it`)
}

async function closeExport() {
  if (!(await page.locator('.tool-export').isVisible())) return
  await page.keyboard.press('Escape')
  await page.locator('.tool-export').waitFor({ state: 'hidden' })
}

/** Crop and the mask sliders are folded under the photo picker. */
async function openCropAndMask() {
  const trigger = page.getByRole('button', { name: /Crop and mask/ })
  if ((await trigger.getAttribute('aria-expanded')) !== 'true') await trigger.click()
  await page.getByRole('slider', { name: /Mask tolerance/ }).waitFor({ state: 'visible' })
}

/** Input at the start, Procedure at the end, Output along the bottom, none overlapping. */
async function stagesInPlace(toolId: string) {
  const input = await page.getByRole('region', { name: /^Input$/ }).boundingBox()
  const procedure = await page.getByRole('region', { name: /^Procedure/ }).boundingBox()
  const output = await page.getByRole('region', { name: /^Output$/ }).boundingBox()
  const canvas = await page.locator('.editor-canvas').boundingBox()
  if (!input || !procedure || !output || !canvas) throw new Error(`${toolId}: a stage of the editor is missing`)
  if (!(input.x + input.width <= canvas.x + 1 && canvas.x + canvas.width <= procedure.x + 1 && output.y >= canvas.y + canvas.height - 1)) throw new Error(`${toolId}: stages out of place`)
  await typeOnRoles(page, toolId)
  const boxes = [input, procedure, output]
  for (const [i, a] of boxes.entries()) {
    for (const b of boxes.slice(i + 1)) {
      const overlap = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 1 && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 1
      if (overlap) throw new Error(`${toolId}: two stages of the editor overlap`)
    }
  }
}

/** The whole picture stands inside the canvas: nothing of it runs under the bars. */
async function pictureWhole(label: string) {
  const out = await page.evaluate(() => {
    const canvas = document.querySelector('.editor-canvas')!.getBoundingClientRect()
    const picture = document.querySelector('.poster-frame :is(img, canvas)')!.getBoundingClientRect()
    const past = Math.max(canvas.top - picture.top, picture.bottom - canvas.bottom, canvas.left - picture.left, picture.right - canvas.right)
    return { past: Math.round(past), height: Math.round(picture.height) }
  })
  if (out.past > 0) throw new Error(`${label}: the picture runs ${out.past}px past the canvas`)
  if (out.height < 80) throw new Error(`${label}: the picture is only ${out.height}px tall`)
}

/** The picture on the stage (an SVG image's src or a canvas's scene): changes when it renders again. */
function stagePicture() {
  return page.evaluate(() => {
    const frame = document.querySelector('.poster-frame')
    return frame?.querySelector('img')?.getAttribute('src') ?? frame?.querySelector('canvas')?.getAttribute('data-scene') ?? ''
  })
}

async function pictureChanges(previous: string, timeout = 20_000) {
  await page.waitForFunction(
    (before) => {
      const frame = document.querySelector('.poster-frame')
      const now = frame?.querySelector('img')?.getAttribute('src') ?? frame?.querySelector('canvas')?.getAttribute('data-scene') ?? ''
      return now !== '' && now !== before
    },
    previous,
    { timeout },
  )
}

/** The tools on the index. */
const toolTiles = page.locator('.home__tools .home-tile').filter({ has: page.locator('.tool-preview') })

/** From the tool index to a tool's own page. */
async function openToolPage(name: string) {
  await toolTiles.filter({ hasText: name }).getByRole('link').click({ timeout: 15_000 })
}

try {
  // The tool index leads to each tool's own page.
  await page.goto(index, { waitUntil: 'domcontentloaded' })
  await openToolPage('Glyph Fill')
  await page.waitForSelector('.poster-frame img, .poster-frame canvas', { timeout: 20_000 })
  if (!page.url().endsWith('#/tools/glyph-fill')) throw new Error(`opening a tool should route to it, got ${page.url()}`)

  // Every procedure reads the same: Input at the start, Procedure at the end, Output along the bottom.
  for (const toolId of ['contour', 'glyph-fill', 'photo-glyph']) {
    await page.goto(`${url}#/tools/${toolId}`)
    await page.waitForSelector('.poster-frame img, .poster-frame canvas', { timeout: 20_000 })
    await stagesInPlace(toolId)
    for (const [width, height] of [[1280, 720], [1440, 900], [1920, 1080]]) {
      await page.setViewportSize({ width, height })
      await page.waitForTimeout(200)
      await pictureWhole(`${toolId} at ${width}x${height}`)
    }
    await page.setViewportSize({ width: 1440, height: 980 })
  }
  if (await page.getByRole('link', { name: /Poster lab/ }).count()) throw new Error('the poster lab should leave the navigation')
  // Type is set in the layout editor: a tool's page has no controls or presets for it.
  if (await page.getByRole('heading', { name: 'Type layout' }).count()) throw new Error('the type layout panel should be gone from the tool page')
  if (await page.locator('.preset-card').filter({ hasText: 'Layout' }).count()) throw new Error('presets with type should not be offered on the tool page')
  await page.setViewportSize({ width: 1024, height: 768 })
  await page.waitForTimeout(300)
  await stagesInPlace('photo-glyph at 1024')
  await pictureWhole('photo-glyph at 1024x768')
  await page.setViewportSize({ width: 1440, height: 980 })
  await page.goto(`${url}#/tools/glyph-fill`)
  await page.waitForSelector('.poster-frame img, .poster-frame canvas', { timeout: 20_000 })
  // An input method composes "guang" in a one-character field: the letters stay until the character lands.
  const composed = page.locator('.input-column input[type="text"]').first()
  const typedBefore = await composed.inputValue()
  await composed.focus()
  await composed.selectText()
  const ime = await page.context().newCDPSession(page)
  for (const text of ['g', 'gu', 'guang']) await ime.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length })
  if ((await composed.inputValue()) !== 'guang') throw new Error(`composing should keep the typed letters, got "${await composed.inputValue()}"`)
  await ime.send('Input.insertText', { text: '光' })
  if ((await composed.inputValue()) !== '光') throw new Error(`the composed character should land, got "${await composed.inputValue()}"`)
  await composed.fill(typedBefore)
  await ime.detach()
  // The Type Layout and serif faces load only once they are picked, not with every tool. Preset pictures draw
  // layouts too, once they are on screen, so count in a page where nothing ever comes on screen.
  const quiet = await page.context().newPage()
  await quiet.addInitScript(() => {
    window.IntersectionObserver = class extends IntersectionObserver {
      override observe() {}
    }
  })
  const quietFonts: string[] = []
  quiet.on('request', (request) => {
    if (request.url().includes('/fonts/')) quietFonts.push(new URL(request.url()).pathname)
  })
  await quiet.goto(`${url}#/tools/glyph-fill`)
  await quiet.waitForSelector('.poster-frame img, .poster-frame canvas', { timeout: 20_000 })
  await quiet.waitForTimeout(1500)
  if (quietFonts.length === 0) throw new Error('the stage rendered without requesting a face, so the check below sees nothing')
  const early = quietFonts.filter((path) => /MPLUS1Code|NotoSansSC-Regular|NotoSerifSC|InstrumentSerif/.test(path))
  if (early.length > 0) throw new Error(`layout or serif faces loaded before they were picked: ${early.join(', ')}`)
  await quiet.close()

  fontRequests.length = 0
  await page.reload()
  await page.waitForSelector('.poster-frame img, .poster-frame canvas', { timeout: 20_000 })
  const initial = await stagePicture()
  if (!initial) throw new Error('expected a picture after load')
  const serifRequests = () => fontRequests.filter((path) => /NotoSerifSC|InstrumentSerif/.test(path))
  // Picking a serif face loads it, then the stage renders again in it.
  const sansPicture = await stagePicture()
  await selectOption(page, 'param-glyph-face', 'song')
  // The render worker fetches the face, so watch the network rather than the page's resource timing.
  for (let waited = 0; serifRequests().length === 0; waited += 100) {
    if (waited > 20_000) throw new Error('the 宋体 face was never requested')
    await page.waitForTimeout(100)
  }
  await pictureChanges(sansPicture)
  await selectOption(page, 'param-glyph-face', 'auto')

  // Typing a new container character re-renders.
  await page.locator('#tool-input-container').fill('川')
  await pictureChanges(initial)

  // Every preset applies and renders a decodable image (catches malformed SVG).
  const presetCount = await page.locator('.preset-card').count()
  for (let index = 0; index < presetCount; index += 1) {
    await page.locator('.preset-card').nth(index).click()
    await page.waitForFunction(() => {
      const img = document.querySelector<HTMLImageElement>('.poster-frame img')
      return Boolean(img?.complete)
    })
    const decoded = await page.locator('.poster-frame img').evaluate((img: HTMLImageElement) => img.decode().then(() => img.naturalWidth > 0, () => false))
    if (!decoded) throw new Error(`preset ${index} rendered an SVG the browser could not decode`)
  }

  // Presets apply inputs and parameters.
  await page.locator('.preset-card').nth(3).click()
  // The applied preset's card is marked current (and only it); once the picture drifts it says Edited.
  const pressed = await page.locator('.preset-card[aria-pressed="true"]').count()
  if (pressed !== 1 || (await page.locator('.preset-card').nth(3).getAttribute('aria-pressed')) !== 'true') throw new Error(`the applied preset should be the one current card, got ${pressed}`)
  const container = await page.locator('#tool-input-container').inputValue()
  if (container !== '雨') throw new Error(`preset did not set the container, got "${container}"`)

  // A character outside the font subset shows a warning instead of failing.
  await page.locator('#tool-input-container').fill('𠀀')
  await page.waitForSelector('.tool-warning')
  await page.locator('#tool-input-container').fill('光')
  await page.locator('.preset-card').nth(3).filter({ hasText: 'Edited' }).waitFor()
  if ((await page.locator('.preset-card[aria-pressed="true"]').count()) !== 0) throw new Error('an edited picture should match no preset')

  // Export downloads PNG, SVG and JSON.
  const downloads: string[] = []
  page.on('download', (download) => downloads.push(download.suggestedFilename()))
  await openExport()
  await page.getByRole('button', { name: /Export PNG/ }).click()
  await page.waitForFunction(() => [...document.querySelectorAll('.tool-export button')].some((button) => /Export PNG/.test(button.textContent ?? '') && !button.hasAttribute('disabled')), undefined, { timeout: 15_000 })
  await page.waitForTimeout(500)
  for (const ext of ['png', 'svg', 'json']) {
    if (!downloads.some((name) => name.endsWith(`.${ext}`))) throw new Error(`missing .${ext} export, got ${downloads.join(', ')}`)
  }
  await closeExport()

  // Animation axis: the timeline is docked under every step, beside the inspector's controls. The
  // playhead moves the picture; keyed controls key the playhead (auto-key).
  if (!(await page.locator('.editor-timeline .timeline').isVisible())) throw new Error('the timeline should be open on the Adjust step')
  if (!(await page.getByRole('region', { name: /^Procedure/ }).locator('.parameter-panel').first().isVisible())) throw new Error('the procedure column should show the parameters')
  if ((await page.getByRole('tab').count()) > 0) throw new Error('the desktop editor should have no step tabs')
  const keyCount = () => page.locator('.timeline__key').count()
  // A tool opens with nothing animated; the add menu's Example animation puts in the swing.
  if ((await keyCount()) !== 0) throw new Error(`a tool should open with an empty timeline, got ${await keyCount()} keys`)
  // No tracks: the timeline is one row.
  const bar = await page.locator('.timeline__bar').boundingBox()
  const whole = await page.locator('.timeline').boundingBox()
  if (!bar || !whole || whole.height > bar.height + 8) throw new Error(`empty timeline should be one row, ${whole?.height} vs ${bar?.height}`)
  await selectOption(page, 'timeline-add', '__example')
  // Adding the example animation opens the keyframe editor.
  await page.locator('.timeline__ruler').waitFor({ state: 'visible' })
  const stillSrc = await page.locator('.poster-frame img').getAttribute('src')
  const playhead = page.getByRole('slider', { name: /Playhead/ })
  await playhead.focus()
  for (let step = 0; step < 31; step += 1) await playhead.press('ArrowRight')
  await page.waitForFunction((previous) => document.querySelector('.poster-frame img')?.getAttribute('src') !== previous, stillSrc)
  const keys0 = await keyCount()
  if (keys0 !== 2) throw new Error(`the example animation should have 2 keys, got ${keys0}`)

  await page.getByRole('button', { name: /^Animate Detail$/ }).click()
  if ((await keyCount()) !== keys0 + 1) throw new Error('the keyframe diamond should key a static parameter')
  const scale = page.getByRole('slider', { name: /^Scale$/ })
  await scale.focus()
  await scale.press('ArrowLeft')
  if ((await keyCount()) !== keys0 + 2) throw new Error('changing an animated parameter should key the playhead')
  await selectOption(page, 'timeline-add', '__seed')
  if ((await keyCount()) !== keys0 + 6) throw new Error('a seed track should add four seed keys')

  // Camera track: a push-in from the playhead; the zoom slider keys the playhead and reframes the stage, the picture stays.
  const stageViewBox = () =>
    page.locator('.poster-frame img').evaluate((img: HTMLImageElement) => {
      const src = img.getAttribute('src') ?? ''
      const body = src.includes(';base64,') ? atob(src.split(',')[1]) : decodeURIComponent(src.slice(src.indexOf(',') + 1))
      return /<svg[^>]*viewBox="([^"]+)"/.exec(body)?.[1]
    })
  const wideViewBox = await stageViewBox()
  await selectOption(page, 'timeline-add', '__camera')
  if ((await keyCount()) !== keys0 + 10) throw new Error('a camera track should add four camera keys')
  // The camera's rows make the bottom bar taller; the picture shrinks instead of running under it.
  await pictureWhole('with a camera track')
  const cameraZoom = page.getByRole('slider', { name: /Camera zoom/ })
  await cameraZoom.focus()
  for (let step = 0; step < 10; step += 1) await cameraZoom.press('ArrowRight')
  if ((await keyCount()) !== keys0 + 10) throw new Error('changing the camera on its key should replace the key')
  // The camera nests the picture in a framed SVG: the outermost viewBox is the view.
  await page.waitForFunction((previous) => {
    const src = document.querySelector('.poster-frame img')?.getAttribute('src') ?? ''
    const body = src.includes(';base64,') ? atob(src.split(',')[1]) : decodeURIComponent(src.slice(src.indexOf(',') + 1))
    return /<svg[^>]*viewBox="([^"]+)"/.exec(body)?.[1] !== previous
  }, wideViewBox)
  const pushed = (await stageViewBox())?.split(' ').map(Number) ?? []
  const wide = wideViewBox?.split(' ').map(Number) ?? []
  if (!(pushed[2] < wide[2] * 0.7 && pushed[0] > 0)) throw new Error(`camera zoom should frame the middle of the picture, got ${pushed.join(' ')} from ${wide.join(' ')}`)
  const exportName: string[] = []
  page.on('download', (download) => exportName.push(download.suggestedFilename()))
  await openExport()
  await page.getByRole('button', { name: /Export PNG/ }).click()
  await page.waitForFunction(() => [...document.querySelectorAll('.tool-export button')].some((button) => /Export PNG/.test(button.textContent ?? '') && !button.hasAttribute('disabled')), undefined, { timeout: 15_000 })
  await page.waitForTimeout(500)
  await closeExport()
  if (!exportName.some((name) => /_\d+-\d+-\d+\.svg$/.test(name))) throw new Error(`in-between export should name both seeds, got ${exportName.join(', ')}`)

  // A key moves by keyboard (one frame per arrow) and by dragging; keys never share a frame.
  const scaleKeys = page.locator('.timeline__track', { hasText: 'Scale' }).locator('.timeline__key')
  const keyLeft = (index: number) => scaleKeys.nth(index).evaluate((node) => Number.parseFloat((node as HTMLElement).style.getPropertyValue('--at')))
  const keysBeforeDrag = await keyCount()
  const middleBefore = await keyLeft(1)
  await scaleKeys.nth(1).focus()
  await page.keyboard.press('ArrowRight')
  const nudged = await keyLeft(1)
  if (!(nudged > middleBefore)) throw new Error(`→ should move a key one frame later, ${middleBefore}% → ${nudged}%`)
  await page.keyboard.press('ArrowLeft')
  const box = await scaleKeys.nth(1).boundingBox()
  const lane = await page.locator('.timeline__track', { hasText: 'Scale' }).locator('.timeline__lane').boundingBox()
  if (!box || !lane) throw new Error('the Scale track should be on screen')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(lane.x + lane.width * 0.75, box.y + box.height / 2, { steps: 8 })
  await page.mouse.up()
  const positions = await scaleKeys.evaluateAll((nodes) => nodes.map((node) => Number.parseFloat((node as HTMLElement).style.getPropertyValue('--at'))))
  if (!positions.some((left) => Math.abs(left - 75) <= 1.5) || positions.some((left) => Math.abs(left - middleBefore) < 0.01)) {
    throw new Error(`dragging a key should retime it from ${middleBefore}% to about 75%, got ${positions.join(', ')}`)
  }
  if ((await keyCount()) !== keysBeforeDrag) throw new Error('dragging a key should not add or remove keys')

  // Hiding a track stills what it moved; showing it brings the motion back.
  const movingSrc = await page.locator('.poster-frame img').getAttribute('src')
  await page.getByRole('button', { name: 'Hide Scale track' }).click()
  await page.waitForFunction((previous) => document.querySelector('.poster-frame img')?.getAttribute('src') !== previous, movingSrc)
  await page.getByRole('button', { name: 'Show Scale track' }).click()

  // Ruler and loop range: press on the ruler to seek, I / O set the range, Space plays inside it.
  const ruler = await page.locator('.timeline__ruler').boundingBox()
  if (!ruler) throw new Error('the timeline should have a ruler')
  const frameOf = async () => Number((await page.locator('.timeline__readout').textContent())?.match(/(\d+)\/\d+$/)?.[1])
  await page.mouse.click(ruler.x + ruler.width * 0.25, ruler.y + ruler.height / 2)
  await page.keyboard.press('i')
  const loopStart = await frameOf()
  await page.mouse.click(ruler.x + ruler.width * 0.5, ruler.y + ruler.height / 2)
  await page.keyboard.press('o')
  const loopEnd = await frameOf()
  if (!(loopEnd > loopStart)) throw new Error(`the ruler should seek: loop ${loopStart} to ${loopEnd}`)
  if (!(await page.locator('.timeline__ruler-range').count())) throw new Error('I and O should mark a loop range on the ruler')
  await page.keyboard.press(' ')
  for (let sample = 0; sample < 8; sample += 1) {
    await page.waitForTimeout(150)
    const at = await frameOf()
    if (at < loopStart || at > loopEnd) throw new Error(`playback should stay in the loop range ${loopStart}-${loopEnd}, got ${at}`)
  }
  await page.keyboard.press(' ')
  await page.getByRole('button', { name: 'Play the whole loop' }).click()
  if (await page.locator('.timeline__ruler-range').count()) throw new Error('clearing the loop range should remove it')

  // Presets fold away above the parameters and come back.
  await page.locator('.inspector-presets__trigger').click()
  await page.locator('.preset-card').first().waitFor({ state: 'hidden' })
  await page.locator('.inspector-presets__trigger').click()
  await page.locator('.preset-card').first().waitFor()

  // One ease for the whole timeline: picking it rewrites every key's curve.
  const smoothCurve = await page.locator('.timeline .ease-curve path').getAttribute('d')
  await selectOption(page, 'timeline-ease', 'linear')
  if ((await page.locator('#timeline-ease').textContent())?.trim() !== 'Linear') throw new Error('the timeline ease should read Linear')
  if ((await page.locator('.timeline .ease-curve path').getAttribute('d')) === smoothCurve) throw new Error('the drawn curve should follow the timeline ease')
  await selectOption(page, 'timeline-ease', 'smooth')

  // Image Stretch: samples, upload, tolerance and export.
  await selectOption(page, 'tool', 'image-stretch')
  if (!page.url().endsWith('#/tools/image-stretch')) throw new Error(`switching tools should route to the tool, got ${page.url()}`)
  await page.waitForSelector('.image-input__thumb', { timeout: 20_000 })
  await page.waitForSelector('.poster-frame img', { timeout: 20_000 })
  const firstPicture = await stagePicture()
  const thumbs = await page.locator('.image-input__thumb').count()
  if (thumbs < 4) throw new Error(`expected 4 sample thumbnails, got ${thumbs}`)
  await page.locator('.image-input__thumb').nth(2).click()
  await pictureChanges(firstPicture)
  const samplePicture = await stagePicture()

  await page.locator('#tool-input-subject').setInputFiles(new URL('../public/samples/chair.jpg', import.meta.url).pathname)
  await page.waitForFunction((count) => document.querySelectorAll('.image-input__thumb').length === count + 1, thumbs, { timeout: 15_000 })
  const selected = await page.locator('.image-input__thumb[aria-selected="true"]').getAttribute('title')
  if (selected !== 'chair.jpg') throw new Error(`upload was not selected, got ${selected}`)
  // Renders are asynchronous: wait for the upload's picture to replace the sample's.
  await pictureChanges(samplePicture, 15_000).catch(() => {
    throw new Error('the upload should replace the sample in the picture')
  })

  // Source keeps crop and mask folded away; Adjust has the parameters on the first screen.
  if (await page.getByRole('slider', { name: /Mask tolerance/ }).isVisible()) throw new Error('crop and mask should start folded')
  const parametersTop = await page.locator('.parameter-panel').first().evaluate((node) => node.getBoundingClientRect().top)
  if (parametersTop > 980) throw new Error(`parameters should start on the first screen, got y=${Math.round(parametersTop)}`)

  await openCropAndMask()
  const toleranceBefore = await stagePicture()
  const tolerance = page.getByRole('slider', { name: /Mask tolerance/ })
  await tolerance.focus()
  await tolerance.press('Home')
  for (let step = 0; step < 30; step += 1) await tolerance.press('ArrowRight')
  await pictureChanges(toleranceBefore)

  const imageDecoded = await page.locator('.poster-frame img').evaluate((img: HTMLImageElement) => img.decode().then(() => img.naturalWidth > 0, () => false))
  if (!imageDecoded) throw new Error('image-stretch rendered an SVG the browser could not decode')

  const stretchDownloads: string[] = []
  page.on('download', (download) => stretchDownloads.push(download.suggestedFilename()))
  await openExport()
  await page.getByRole('button', { name: /Export PNG/ }).click()
  await page.waitForFunction(() => [...document.querySelectorAll('.tool-export button')].some((button) => /Export PNG/.test(button.textContent ?? '') && !button.hasAttribute('disabled')), undefined, { timeout: 20_000 })
  await page.waitForTimeout(500)
  await closeExport()
  if (!stretchDownloads.some((name) => name.startsWith('tool_image-stretch_upload-') && name.endsWith('.png'))) {
    throw new Error(`missing image-stretch PNG export, got ${stretchDownloads.join(', ')}`)
  }

  // Preprocessing line, crop as an input, drop on the stage, export sizes.
  const lineBefore = await page.getByTestId('preprocess-line').textContent()
  if (!lineBefore?.includes('chair.jpg') || !lineBefore.includes('mask ')) throw new Error(`preprocess line: ${lineBefore}`)
  const srcBeforeCrop = await page.locator('.poster-frame img').getAttribute('src')
  await selectOption(page, 'tool-input-subject-aspect', '1:1')
  await page.waitForFunction(() => /crop 1:1 \d+×\d+/.test(document.querySelector('[data-testid="preprocess-line"]')?.textContent ?? ''), undefined, { timeout: 15_000 })
  await page.waitForFunction((previous) => document.querySelector('.poster-frame img')?.getAttribute('src') !== previous, srcBeforeCrop, { timeout: 15_000 })
  const cropRect = page.getByRole('slider', { name: /Crop position/ })
  const zoom = page.getByRole('slider', { name: /Crop zoom/ })
  await zoom.focus()
  for (let step = 0; step < 10; step += 1) await zoom.press('ArrowRight')
  const srcBeforeMove = await page.locator('.poster-frame img').getAttribute('src')
  await cropRect.focus()
  await cropRect.press('Shift+ArrowUp')
  await page.waitForFunction((previous) => document.querySelector('.poster-frame img')?.getAttribute('src') !== previous, srcBeforeMove, { timeout: 15_000 })

  await page.waitForSelector('.poster-frame img')

  const dropped = await page.evaluateHandle(async () => {
    const bytes = await (await fetch('/samples/lantern.jpg')).blob()
    const transfer = new DataTransfer()
    transfer.items.add(new File([bytes], 'lantern-drop.jpg', { type: 'image/jpeg' }))
    return transfer
  })
  await page.dispatchEvent('.stage', 'dragover', { dataTransfer: dropped })
  await page.waitForSelector('.stage__drop')
  await page.dispatchEvent('.stage', 'drop', { dataTransfer: dropped })
  await page.waitForFunction(() => document.querySelector('.image-input__thumb[aria-selected="true"]')?.getAttribute('title') === 'lantern-drop.jpg', undefined, { timeout: 15_000 })
  if ((await page.getByTestId('preprocess-line').textContent())?.includes('crop')) throw new Error('a new photo should start uncropped')

  await openExport()
  await selectOption(page, 'tool-export-scale', '4')
  if (!(await page.locator('.tool-export').isVisible())) throw new Error('picking a size should keep the export popover open')
  await page.getByRole('button', { name: /Export PNG 4x/ }).click()
  await page.waitForFunction(() => [...document.querySelectorAll('.tool-export button')].some((button) => /Export PNG/.test(button.textContent ?? '') && !button.hasAttribute('disabled')), undefined, { timeout: 30_000 })
  await page.waitForTimeout(500)
  await closeExport()
  if (!stretchDownloads.some((name) => name.includes('@4x') && name.endsWith('.png'))) throw new Error(`missing 4x export, got ${stretchDownloads.join(', ')}`)

  // Uploads are kept across a reload: the picker still lists both.
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.poster-frame img, .poster-frame canvas', { timeout: 30_000 })
  await page
    .waitForFunction(() => ['chair.jpg', 'lantern-drop.jpg'].every((name) => document.querySelector(`.image-input__thumb[title="${name}"]`)), undefined, { timeout: 30_000 })
    .catch(() => undefined)
  const keptUploads = await page.locator('.image-input__thumb').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('title')))
  if (!keptUploads.includes('chair.jpg') || !keptUploads.includes('lantern-drop.jpg')) throw new Error(`a reload should keep the uploads in the picker, got ${keptUploads.join(', ')}`)

  // Switching tools never shows the previous tool's picture while the new one renders.
  const stretchSrc = await page.locator('.poster-frame img').getAttribute('src')
  await page.evaluate(`window.__staleFrames = 0; (() => {
    const stale = ${JSON.stringify(stretchSrc)}
    const start = performance.now()
    const tick = () => {
      const switched = !document.querySelector('.top-bar h1')?.textContent?.includes('Image Stretch')
      if (switched && document.querySelector('.poster-frame img')?.getAttribute('src') === stale) window.__staleFrames += 1
      if (performance.now() - start < 3000) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })()`)

  // Photo Glyph: image + text inputs together, presets render, fill text re-renders. Its stage is
  // a canvas drawn from the output's draw list, not an SVG image.
  await selectOption(page, 'tool', 'photo-glyph')
  await page.waitForTimeout(3000)
  const staleFrames = (await page.evaluate('window.__staleFrames')) as number
  if (staleFrames > 0) throw new Error(`switching tools showed the previous tool's picture for ${staleFrames} frames`)
  await page.waitForSelector('#tool-input-fill', { timeout: 20_000 })
  await page.waitForSelector('.poster-frame canvas', { timeout: 20_000 })
  const sceneOf = () => page.locator('.poster-frame canvas').getAttribute('data-scene')
  const photoPresets = await page.locator('.preset-card').count()
  for (let index = 0; index < photoPresets; index += 1) {
    const before = await sceneOf()
    await page.locator('.preset-card').nth(index).click()
    if (index > 0) await page.waitForFunction((previous) => document.querySelector('.poster-frame canvas')?.getAttribute('data-scene') !== previous, before, { timeout: 20_000 })
    // Painted: some pixel differs from the corner (the background).
    const painted = await page.locator('.poster-frame canvas').evaluate((canvas: HTMLCanvasElement) => {
      const data = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data
      if (!data || canvas.width < 100) return false
      for (let i = 4; i < data.length; i += 4 * 97) if (Math.abs(data[i] - data[0]) + Math.abs(data[i + 1] - data[1]) + Math.abs(data[i + 2] - data[2]) > 60) return true
      return false
    })
    if (!painted) throw new Error(`photo-glyph preset ${index} left the stage canvas blank`)
  }
  // Back to a canvas preset for the fill check.
  await page.locator('.preset-card').first().click()
  await page.waitForSelector('.poster-frame canvas', { timeout: 20_000 })
  const photoBefore = await sceneOf()
  await page.locator('#tool-input-fill').fill('瓷')
  await page.waitForFunction((previous) => document.querySelector('.poster-frame canvas')?.getAttribute('data-scene') !== previous, photoBefore)

  // Loop video: the timeline (default swing + a seed track) encodes and downloads a video plus its sidecar.
  await selectOption(page, 'timeline-add', '__seed')
  await selectOption(page, 'timeline-add', '__camera')
  await selectOption(page, 'timeline-seconds', '2')
  await openExport()
  await selectOption(page, 'loop-frame', 'ui-dark')
  const loopDownloads: string[] = []
  page.on('download', (download) => loopDownloads.push(download.suggestedFilename()))
  await page.getByRole('button', { name: /Export Loop/ }).click()
  await page.waitForSelector('.loop-export__message', { timeout: 60_000 })
  const loopMessage = await page.locator('.loop-export__message').textContent()
  if (!loopMessage?.startsWith('Exported')) throw new Error(`loop export failed: ${loopMessage}`)
  await page.waitForTimeout(500)
  if (!loopDownloads.some((name) => /^tool_photo-glyph_loop_[A-Za-z0-9+-]*seed\+camera_ui-dark_\d+\.(mp4|webm)$/.test(name)) || !loopDownloads.some((name) => name.endsWith('.json'))) {
    throw new Error(`missing loop downloads, got ${loopDownloads.join(', ')}`)
  }
  await closeExport()

  // Slice Shift and Contour: every preset renders a decodable image; the caption input re-renders.
  for (const toolId of ['photo-slice', 'contour']) {
    await selectOption(page, 'tool', toolId)
    await page.waitForSelector('.preset-card', { timeout: 20_000 })
    const count = await page.locator('.preset-card').count()
    for (let index = 0; index < count; index += 1) {
      await page.locator('.preset-card').nth(index).click()
      await page.waitForFunction(() => Boolean(document.querySelector<HTMLImageElement>('.poster-frame img')?.complete))
      const decoded = await page.locator('.poster-frame img').evaluate((img: HTMLImageElement) => img.decode().then(() => img.naturalWidth > 0, () => false))
      if (!decoded) throw new Error(`${toolId} preset ${index} rendered an SVG the browser could not decode`)
    }
    // The caption check runs on the first preset, which shows its caption tag (the last one may be a
    // layout preset that hides it). The stage keeps an older picture up while a render is queued, so
    // the check waits for the exact pictures this tool renders here for an empty caption and for '-'.
    const tool = findTool(toolId)!
    await tool.prepare?.(readToolAsset)
    await loadAllSampleImages(readToolAsset)
    const first = tool.presets[0]
    // The caption line is set by the layout layer in its own faces.
    await tool.prepareFor?.(first.parameters, readToolAsset)
    await page.locator('.preset-card').first().click()
    const seed = Number(await page.locator('.poster-frame img').getAttribute('data-requested-seed'))
    const expected = (caption: string) => svgDataUrl(tool.run(buildToolRequest(tool, { seed, inputs: { ...first.inputs, caption }, parameters: first.parameters })).svg)
    const shows = (src: string) => page.waitForFunction((want) => document.querySelector('.poster-frame img')?.getAttribute('src') === want, src)
    const plain = expected('')
    const hidden = expected('-')
    if (plain === hidden) throw new Error(`${toolId}: a '-' caption should hide the caption tag`)
    await page.locator('#tool-input-caption').fill('')
    await shows(plain)
    await page.locator('#tool-input-caption').fill('-')
    await shows(hidden)
    await page.locator('#tool-input-caption').fill('')
  }

  // Sign Wall: every preset decodes, and typing shop words re-renders the wall.
  await selectOption(page, 'tool', 'sign-wall')
  await page.waitForSelector('.preset-card', { timeout: 20_000 })
  const signPresets = await page.locator('.preset-card').count()
  for (let index = 0; index < signPresets; index += 1) {
    await page.locator('.preset-card').nth(index).click()
    await page.waitForFunction(() => Boolean(document.querySelector<HTMLImageElement>('.poster-frame img')?.complete))
    const decoded = await page.locator('.poster-frame img').evaluate((img: HTMLImageElement) => img.decode().then(() => img.naturalWidth > 0, () => false))
    if (!decoded) throw new Error(`sign-wall preset ${index} rendered an SVG the browser could not decode`)
  }
  const beforeWords = await page.locator('.poster-frame img').getAttribute('src')
  await page.locator('#tool-input-words').fill('花生 炒货')
  await page.waitForFunction((previous) => document.querySelector('.poster-frame img')?.getAttribute('src') !== previous, beforeWords)
  await page.locator('#tool-input-words').fill('')

  // Playback of a tool slower than the frame rate keeps the stage moving on the first pass:
  // a frame that finishes after the playhead moved on is still shown, not thrown away.
  await selectOption(page, 'tool', 'contour')
  await page.waitForSelector('.poster-frame img, .poster-frame canvas', { timeout: 20_000 })
  await page.waitForTimeout(1500)
  await selectOption(page, 'timeline-add', '__example')
  await page.getByRole('button', { name: /^Play/ }).first().click()
  const still = (await page.evaluate(`new Promise((resolve) => {
    const picture = () => { const el = document.querySelector('.poster-frame img, .poster-frame canvas'); return el?.getAttribute('src') ?? el?.getAttribute('data-scene') }
    let last = picture()
    const start = performance.now()
    let changed = start
    let longest = 0
    let changes = 0
    const tick = (now) => {
      const src = picture()
      if (src !== last) { longest = Math.max(longest, now - changed); changed = now; last = src; changes += 1 }
      if (now - start < 3000) requestAnimationFrame(tick)
      else resolve({ longest: Math.max(longest, now - changed), changes })
    }
    requestAnimationFrame(tick)
  })`)) as { longest: number; changes: number }
  await page.getByRole('button', { name: /^Pause/ }).first().click()
  console.log(`first-pass playback (contour): ${still.changes} pictures in 3 s, longest still ${still.longest.toFixed(0)} ms`)
  if (still.longest > 1500) throw new Error(`playback froze for ${still.longest.toFixed(0)} ms on the first pass`)

  // The breadcrumb picks another tool; Back walks the tool history.
  await selectOption(page, 'tool', 'sign-wall')
  await page.waitForFunction(() => document.querySelector('#tool')?.textContent?.includes('Sign Wall'))
  await selectOption(page, 'tool', 'contour')
  await page.waitForFunction(() => document.querySelector('#tool')?.textContent?.includes('Contour'))

  // Back walks the tool history, then the bar goes to the index.
  await page.goBack()
  await page.waitForFunction(() => document.querySelector('#tool')?.textContent?.includes('Sign Wall'))
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Tools' }).click()
  await toolTiles.first().waitFor({ timeout: 15_000 })

  // Type is set in the layout editor now. A file with type dropped on a tool opens there as a new page, beside the ones that are kept.
  const keptPages = () => page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([key]) => key.startsWith('axis-studio:page:')).map(([key, text]) => [key.split(':')[2], JSON.parse(text as string).page])))
  const opensAsPage = async (what: string, tool: string, title: string) => {
    await page.waitForFunction(() => location.hash.startsWith('#/layout?page='), undefined, { timeout: 60_000 })
    await page.locator(`[data-element="${tool}"] image`).waitFor({ timeout: 60_000 })
    const id = new URL(page.url()).hash.split('page=')[1]
    const kept = (await keptPages())[id]
    const pictures = kept.elements.filter((element: { tool?: string }) => element.tool)
    if (pictures.length !== 1 || pictures[0].tool !== tool) throw new Error(`${what}: should open with one ${tool} picture, got ${JSON.stringify(pictures)}`)
    if (JSON.stringify(pictures).includes('layout.')) throw new Error(`${what}: the picture should carry no type`)
    if (kept.layout?.title !== title || !kept.elements.some((element: { id: string }) => kept.layout.made[element.id] === 'title')) throw new Error(`${what}: the title should be text on the page, got ${JSON.stringify(kept.layout)}`)
    if (!kept.layout.pick) throw new Error(`${what}: the engine should have arranged the page`)
    return kept
  }
  await page.goto(`${url}#/tools/contour?seed=7`)
  await page.locator('.stage-to-layout:not([disabled])').click({ timeout: 20_000 })
  await page.locator('[data-element="contour"] image').waitFor({ timeout: 60_000 })
  const sent = Object.values(await keptPages()).flatMap((kept) => kept.elements)
  if (sent.length !== 1 || sent[0].tool !== 'contour' || sent[0].seed !== 7) throw new Error(`a tool page should send its picture to the layout, got ${JSON.stringify(sent)}`)
  await page.goto(`${url}#/tools/contour`)
  await page.waitForSelector('.poster-frame img', { timeout: 20_000 })
  const typedFile = await page.evaluateHandle(() => {
    const transfer = new DataTransfer()
    const config = { format: 'axis/1', tool: 'contour', seed: 5, inputs: { 'layout.title': '山在纸上' }, parameters: { 'layout.mode': 'avoid' } }
    transfer.items.add(new File([JSON.stringify(config)], 'typed.axis.json', { type: 'application/json' }))
    return transfer
  })
  await page.locator('.stage').first().dispatchEvent('drop', { dataTransfer: typedFile })
  const typedPage = await opensAsPage('a file with type', 'contour', '山在纸上')
  if (typedPage.elements.find((element: { tool?: string }) => element.tool).seed !== 5) throw new Error('a file with type should keep its seed')
  const withTyped = await keptPages()

  // A retired procedure's link (No.10 Layout Solver) and a link to a preset with type open there too.
  await page.goto(`${url}#/tools/layout-solver?seed=3`)
  const solved = await opensAsPage('the retired link', 'subject-mask', '光与物')
  if (solved.elements.find((element: { tool?: string }) => element.tool).seed !== 3) throw new Error('the retired link should keep its seed')
  const withSolved = await keptPages()
  if (Object.keys(withSolved).length !== Object.keys(withTyped).length + 1) throw new Error('the retired link should open as one new page')
  for (const [id, kept] of Object.entries(withTyped)) if (JSON.stringify(withSolved[id]) !== JSON.stringify(kept)) throw new Error('a page kept before should stay as it was')

  await page.goto(index)
  await toolTiles.first().waitFor({ timeout: 15_000 })
  if ((await toolTiles.count()) !== 26) throw new Error(`the index should list 26 tools, got ${await toolTiles.count()}`)
  await openToolPage('Image Stretch')
  await page.waitForSelector('.poster-frame img, .poster-frame canvas', { timeout: 20_000 })
  if (!page.url().endsWith('#/tools/image-stretch')) throw new Error(`opening a tool from the index should route to it, got ${page.url()}`)
  // The tab names the tool; back on the index it names the site again.
  await page.waitForFunction(() => document.title === 'Image Stretch | ATOM63', undefined, { timeout: 5_000 }).catch(async () => {
    throw new Error(`a tool page's tab should read "Image Stretch | ATOM63", got "${await page.title()}"`)
  })

  // A tool link carries its seed; the search on the index offers to continue the last tool.
  await page.goto(`${url}#tools/contour?seed=7`)
  await page.waitForFunction(() => (document.querySelector('.seed-bar__field input') as HTMLInputElement | null)?.value === '7', undefined, { timeout: 20_000 })
  await page.goto(index)
  await toolTiles.first().waitFor()
  await page.keyboard.press('Control+k')
  await page.locator('.command-palette__item', { hasText: 'Continue: Contour' }).waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.command-palette__item').first().waitFor({ state: 'detached' })
  if ((await page.title()) !== 'Agent visual experiment') throw new Error(`the index tab should read "Agent visual experiment" again, got "${await page.title()}"`)
  if (await page.getByRole('link', { name: /Poster lab/ }).count()) throw new Error('the index should not link the poster lab')

  // Search (Ctrl+K) finds a parameter in another tool: it opens that tool and focuses the control.
  await openToolPage('Glyph Fill')
  await page.waitForSelector('.poster-frame img, .poster-frame canvas', { timeout: 20_000 })
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Control+k')
  await page.keyboard.type('regions')
  await page.locator('.command-palette__item', { hasText: 'Region Pattern' }).first().waitFor()
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => window.location.hash.startsWith('#/tools/region-pattern'), undefined, { timeout: 20_000 })
  await page.waitForFunction(() => document.activeElement?.closest('.control-row')?.textContent?.includes('Regions'), undefined, { timeout: 20_000 })
  // A description is a tooltip on the label; the control carries it for assistive tech.
  const described = page.locator('.procedure-column [aria-description]').first()
  const hint = await described.getAttribute('aria-description')
  if (await page.getByText(hint!, { exact: true }).count()) throw new Error('descriptions should stay folded until hover')
  await page.locator('.procedure-column .control-row').filter({ has: page.locator('[aria-description]') }).first().locator('.control-row__label').hover()
  await page.getByText(hint!, { exact: true }).first().waitFor({ timeout: 5000 })
  if (await page.getByRole('button', { name: 'Show every description' }).count()) throw new Error('the descriptions toggle should be gone')

  // Old share links and stored A/B versions are not migrated: default picture, one notice, address drops v.
  const seedValue = () => page.locator('.seed-bar__field input').inputValue()
  await page.evaluate(() => localStorage.setItem('axis-studio:versions:region-pattern', JSON.stringify({ active: 'b', a: { seed: 3, inputs: {}, parameters: {}, timeline: { seconds: 4, fps: 30, tracks: [] } }, b: { seed: 99, inputs: {}, parameters: {}, timeline: { seconds: 4, fps: 30, tracks: [] } } })))
  await page.goto(`${url}#/tools/region-pattern?seed=7&v=AAAA`)
  await page.getByText(/no longer supported/).first().waitFor({ timeout: 20_000 })
  await page.waitForFunction(() => location.hash === '#/tools/region-pattern?seed=7', undefined, { timeout: 10_000 })
  if (await page.getByRole('radiogroup', { name: 'Version' }).count()) throw new Error('no A/B switch should remain')
  if ((await seedValue()) !== '7') throw new Error(`an old share link should open at its seed, got ${await seedValue()}`)

  const picture = (target: typeof page) =>
    target.evaluate(() => {
      const frame = document.querySelector('.poster-frame')
      return frame?.querySelector('img')?.getAttribute('src') ?? frame?.querySelector('canvas')?.getAttribute('data-scene') ?? ''
    })
  // Sidecar import: export a still, move to another preset and seed, then open the export's JSON
  // (with the button, then by a drop on the canvas): the picture comes back exactly.
  const stillDownload = page.waitForEvent('download', { predicate: (d) => d.suggestedFilename().endsWith('.json') })
  const svgDownload = page.waitForEvent('download', { predicate: (d) => d.suggestedFilename().endsWith('.svg') })
  await openExport()
  await page.getByRole('button', { name: /Export PNG/ }).click()
  const sidecarPath = await (await stillDownload).path()
  const exportedSvg = readFileSync((await (await svgDownload).path())!, 'utf8')
  await closeExport()
  // The export's JSON is an axis/1 configuration, and the CLI draws exactly the SVG the page exported.
  const exportedConfig = JSON.parse(readFileSync(sidecarPath!, 'utf8'))
  if (exportedConfig.format !== 'axis/1') throw new Error(`export JSON should be an axis/1 configuration, got ${JSON.stringify(exportedConfig).slice(0, 120)}`)
  const cliDir = mkdtempSync(join(tmpdir(), 'axis-ui-'))
  writeFileSync(join(cliDir, 'still.axis.json'), JSON.stringify(exportedConfig))
  const cliCode = await runAxis(['render', join(cliDir, 'still.axis.json'), '--svg'], { cwd: cliDir, stdout: () => undefined, stderr: (text) => console.error(text) })
  if (cliCode !== 0 || readFileSync(join(cliDir, 'out', 'still.svg'), 'utf8') !== exportedSvg) throw new Error('the CLI should draw the exported configuration exactly as the page exported it')
  rmSync(cliDir, { recursive: true, force: true })
  const exportedSeed = await seedValue()
  const exportedPicture = await picture(page)
  const backTo = async (how: string) => {
    await page.waitForFunction((seed) => (document.querySelector('.seed-bar__field input') as HTMLInputElement | null)?.value === seed, exportedSeed, { timeout: 20_000 })
    await page.waitForFunction(
      (expected) => {
        const frame = document.querySelector('.poster-frame')
        return (frame?.querySelector('img')?.getAttribute('src') ?? frame?.querySelector('canvas')?.getAttribute('data-scene')) === expected
      },
      exportedPicture,
      { timeout: 20_000 },
    ).catch(() => {
      throw new Error(`sidecar import (${how}): the picture should come back exactly`)
    })
  }
  const moveAway = async () => {
    await page.locator('.preset-card').nth(2).click()
    await page.getByRole('button', { name: 'Next seed' }).click()
    await page.waitForFunction((seed) => (document.querySelector('.seed-bar__field input') as HTMLInputElement | null)?.value !== seed, exportedSeed)
  }
  await moveAway()
  const sidecarText = readFileSync(sidecarPath!, 'utf8')
  const drop = await page.evaluateHandle((text) => {
    const transfer = new DataTransfer()
    transfer.items.add(new File([text], 'export.json', { type: 'application/json' }))
    return transfer
  }, sidecarText)
  await page.locator('.stage').first().dispatchEvent('dragover', { dataTransfer: drop })
  await page.locator('.stage').first().dispatchEvent('drop', { dataTransfer: drop })
  await backTo('drop')
  const junk = await page.evaluateHandle(() => {
    const transfer = new DataTransfer()
    transfer.items.add(new File(['{"hello":1}'], 'notes.json', { type: 'application/json' }))
    return transfer
  })
  await page.locator('.stage').first().dispatchEvent('drop', { dataTransfer: junk })
  await page.getByText('notes.json is not an ATOM63 Tools export').first().waitFor()
  if ((await picture(page)) !== exportedPicture) throw new Error('sidecar import: a file that is not an export should leave the picture alone')
  // A sidecar from another tool opens that tool, at its seed.
  const other = await page.evaluateHandle(() => {
    const transfer = new DataTransfer()
    transfer.items.add(new File([JSON.stringify({ toolId: 'contour', seed: 7, inputs: {}, parameters: {} })], 'contour.json', { type: 'application/json' }))
    return transfer
  })
  await page.locator('.stage').first().dispatchEvent('drop', { dataTransfer: other })
  await page.waitForFunction(() => window.location.hash.startsWith('#/tools/contour?seed=7'), undefined, { timeout: 20_000 })

  // A simple generator: none of the removed controls are on the tool page.
  await exportLayer()
  for (const name of [/Explore variations/, /Before \/ After/, /^Send$/, /Copy link/, /Open JSON/, /Pin seed/, /^More:/]) {
    if (await page.getByRole('button', { name }).count()) throw new Error(`removed control still shown: ${name}`)
  }
  await closeExport()
  if (await page.locator('.tool-stats').count()) throw new Error('stat tiles should be gone')

  // One primary action on the tool page: Export. Shuffle is secondary.
  const primaries = await page.locator('main [data-variant="primary"]:visible').allTextContents()
  if (primaries.length !== 1 || !/Export/.test(primaries[0])) throw new Error(`the tool page should have Export as its one primary button, got ${JSON.stringify(primaries)}`)

  // At 1024 wide, with a track (so the ease control shows), the timeline controls do not overlap.
  // The import toasts sit over the timeline's menu at the bottom end; let them go first.
  await page.waitForFunction(() => document.querySelectorAll('[data-sonner-toast]').length === 0, undefined, { timeout: 20_000 })
  await selectOption(page, 'timeline-add', '__example')
  await page.setViewportSize({ width: 1024, height: 900 })
  await page.waitForTimeout(300)
  const overlaps = await page.evaluate(() => {
    const boxes = [...document.querySelectorAll('.timeline__bar > *')].map((node) => node.getBoundingClientRect()).filter((box) => box.width > 0)
    return boxes.some((a, i) => boxes.slice(i + 1).some((b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1))
  })
  if (overlaps) throw new Error('at 1024 wide the timeline controls should not overlap')
  await page.setViewportSize({ width: 1440, height: 980 })

  // An address naming no tool opens one anyway and says so.
  await page.goto(`${url}#/tools/no-such-tool`)
  await page.getByText('There is no tool called "no-such-tool"').waitFor({ timeout: 15_000 }).catch(() => {
    throw new Error('an unknown tool address should say it opened another tool')
  })

  // Spot separation: an Output setting; the stage shows the overprint preview over the picture.
  // Every 'separate' task the page sends a worker is recorded: which worker, and the seed it prints with.
  await page.addInitScript(`(() => {
    window.__separate = []
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (message, transfer) {
      if (message && message.task && message.task.type === 'separate') window.__separate.push({ worker: this.__name ?? '', seed: message.task.options.seed })
      return post.call(this, message, transfer)
    }
    const Base = Worker
    window.Worker = class extends Base { constructor(url, options) { super(url, options); this.__name = options && options.name } }
  })()`)
  await page.goto(`${url}#/tools/contour`)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.poster-frame img', { timeout: 20_000 })
  const spot = page.getByRole('switch', { name: 'Spot separation' })
  if ((await spot.getAttribute('aria-checked')) === 'true') throw new Error('separation: should start off')
  if (await page.locator('.stage__separation').count()) throw new Error('separation: overlay shown while off')
  await spot.click()
  await page.locator('.stage__separation').waitFor({ state: 'visible', timeout: 15_000 })
  await page.waitForFunction(() => (document.querySelector('.stage__separation') as HTMLImageElement | null)?.naturalWidth === 1600, undefined, { timeout: 5000 })
  if ((await page.getByRole('switch', { name: 'Halftone' }).getAttribute('aria-checked')) === 'true') throw new Error('separation: halftone should be off for line work')
  // A burst of setting changes does not queue up behind the stage: the picture still answers at once.
  const grain = page.getByRole('slider', { name: 'Grain' })
  await grain.focus()
  for (let i = 0; i < 20; i += 1) await grain.press('ArrowRight')
  const pictureBefore = await page.locator('.poster-frame img:not(.stage__separation)').getAttribute('src')
  const levels = page.getByRole('slider', { name: /Levels/ })
  await levels.focus()
  await levels.press('ArrowRight')
  const asked = Date.now()
  await page.waitForFunction((previous) => document.querySelector('.poster-frame img:not(.stage__separation)')?.getAttribute('src') !== previous, pictureBefore, { timeout: 15_000 })
  console.log(`separation burst: stage answered in ${Date.now() - asked} ms`)
  // CI answers in 340–960 ms; a stage stuck behind the burst's queued previews takes seconds.
  if (Date.now() - asked > 2000) throw new Error(`separation: the stage waited ${Date.now() - asked} ms behind queued previews`)
  const overlaySrc = await page.locator('.stage__separation').getAttribute('src')
  await selectOption(page, 'separation-ink-accent', 'fluorescent-pink')
  await page.waitForFunction((before) => document.querySelector('.stage__separation')?.getAttribute('src') !== before, overlaySrc, { timeout: 5000 })
  await openExport()
  // The page keeps painting while a separated export computes its plates.
  await page.evaluate(`(() => {
    window.__gap = 0
    window.__last = performance.now()
    window.__watch = true
    const tick = (now) => {
      window.__gap = Math.max(window.__gap, now - window.__last)
      window.__last = now
      if (window.__watch) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })()`)
  // At 4x (6400 × 8000) the plates are the heaviest work the studio does.
  await selectOption(page, 'tool-export-scale', '4')
  await page.getByRole('button', { name: /Export PNG 4x/ }).click()
  await page.waitForFunction(() => [...document.querySelectorAll('.tool-export button')].some((button) => /Export PNG/.test(button.textContent ?? '') && !button.hasAttribute('disabled')), undefined, { timeout: 90_000 })
  await page.waitForTimeout(500)
  const exportGap = (await page.evaluate(`(() => { window.__watch = false; return Math.round(window.__gap) })()`)) as number
  console.log(`separation export: longest frame gap ${exportGap} ms`)
  if (exportGap > 600) throw new Error(`separation: the export froze the page for ${exportGap} ms`)
  if (!downloads.some((name) => name.endsWith('.plate-ink.png'))) throw new Error(`separation: no plate in the export, got ${downloads.join(', ')}`)
  await closeExport()

  // The stage keeps answering while a 4x separated export computes: separation never takes the stage's worker.
  const cores = (await page.evaluate('navigator.hardwareConcurrency')) as number
  if (cores > 2) {
    await openExport()
    const stageBefore = await page.locator('.poster-frame img:not(.stage__separation)').getAttribute('src')
    const sent = (await page.evaluate('window.__separate.length')) as number
    await page.getByRole('button', { name: /Export PNG 4x/ }).click()
    // The export's plates are being computed: its 'separate' task has gone to a worker.
    await page.waitForFunction((count) => (window as unknown as { __separate: unknown[] }).__separate.length > count, sent, { timeout: 30_000 })
    await closeExport()
    await levels.focus()
    await levels.press('ArrowRight')
    const changed = Date.now()
    await page.waitForFunction((previous) => document.querySelector('.poster-frame img:not(.stage__separation)')?.getAttribute('src') !== previous, stageBefore, { timeout: 30_000 })
    console.log(`separation 4x export: stage answered in ${Date.now() - changed} ms`)
    if (Date.now() - changed > 800) throw new Error(`separation: the stage waited ${Date.now() - changed} ms behind the export`)
    await openExport()
    await page.waitForFunction(() => [...document.querySelectorAll('.tool-export button')].some((button) => /Export PNG/.test(button.textContent ?? '') && !button.hasAttribute('disabled')), undefined, { timeout: 90_000 })
    await closeExport()
    const onStageWorker = (await page.evaluate(`window.__separate.filter((task) => task.worker === 'axis-render-0').length`)) as number
    if (onStageWorker) throw new Error(`separation: ${onStageWorker} separate tasks ran on the stage's worker`)
  }

  // A loop with a seed track prints every frame with the base seed (one printed object), off the page's thread.
  await selectOption(page, 'tool-export-scale', '2').catch(() => undefined)
  await selectOption(page, 'timeline-add', '__seed')
  await selectOption(page, 'timeline-seconds', '2')
  await page.evaluate('window.__separate = []')
  await openExport()
  await selectOption(page, 'loop-frame', 'clean')
  await page.getByRole('button', { name: /Export Loop/ }).click()
  await page.waitForSelector('.loop-export__message', { timeout: 120_000 })
  if (!(await page.locator('.loop-export__message').textContent())?.startsWith('Exported')) throw new Error('separation: loop export failed')
  await closeExport()
  const loopSeeds = (await page.evaluate(`window.__separate.map((task) => task.seed)`)) as number[]
  if (loopSeeds.length < 60) throw new Error(`separation: only ${loopSeeds.length} loop frames were separated in a worker`)
  if (new Set(loopSeeds).size !== 1) throw new Error(`separation: loop frames printed with seeds ${[...new Set(loopSeeds)].join(', ')}`)
  await spot.click()
  await page.locator('.stage__separation').waitFor({ state: 'detached', timeout: 5000 })
  await page.goto(`${url}#/tools/subject-mask`)
  await page.waitForSelector('.poster-frame img, .poster-frame canvas', { timeout: 20_000 })
  await page.getByRole('switch', { name: 'Spot separation' }).click()
  if ((await page.getByRole('switch', { name: 'Halftone' }).getAttribute('aria-checked')) !== 'true') throw new Error('separation: halftone should start on for a photo')
  await page.getByRole('switch', { name: 'Spot separation' }).click()

  // Appearance: a small menu of colour and text size; the choice survives a reload.
  await page.getByRole('button', { name: 'Appearance', exact: true }).click()
  await page.getByRole('menuitemradio', { name: 'Light' }).click()
  await page.waitForFunction(() => document.documentElement.getAttribute('data-a63-mode') === 'light')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.poster-frame img, .poster-frame canvas', { timeout: 20_000 })
  if ((await page.evaluate(() => document.documentElement.getAttribute('data-a63-mode'))) !== 'light') throw new Error('appearance: Light should survive a reload')
  await page.keyboard.press('ControlOrMeta+Comma')
  await page.getByRole('menuitemradio', { name: 'Dark' }).click()
  await page.waitForFunction(() => document.documentElement.getAttribute('data-a63-mode') === 'dark')

  // Canvas ratio: the Output section lists the procedure's ratios; the stage, the still and the
  // loop exports, a preset and a dropped sidecar all follow the choice.
  {
    // 16:9: its clean video differs from the With UI frame, and some procedures do not offer it.
    const r = '16:9' as const
    const T = tools.find((item) => toolRatios(item).includes(r))
    if (!T) throw new Error(`no procedure offers ${r}`)
    const optionLabel = (ratio: keyof typeof RATIO_SIZES) => `${ratio} · ${RATIO_SIZES[ratio].width} × ${RATIO_SIZES[ratio].height}`
    const fieldReads = (ratio: keyof typeof RATIO_SIZES) =>
      page.waitForFunction((label) => document.querySelector('#output-ratio')?.textContent?.includes(label), optionLabel(ratio), { timeout: 20_000 })
    const stageSize = async (ratio: keyof typeof RATIO_SIZES, what: string) => {
      const { width, height } = RATIO_SIZES[ratio]
      await page
        .waitForFunction(
          ([w, h]) => {
            const img = document.querySelector<HTMLImageElement>('.poster-frame img')
            return Boolean(img && img.complete && img.naturalWidth === w && img.naturalHeight === h)
          },
          [width, height],
          { timeout: 20_000 },
        )
        .catch(() => {
          throw new Error(`${what}: the stage should be ${width}×${height}`)
        })
    }
    // The appearance menu above stays open after its last choice.
    await page.keyboard.press('Escape')
    await page.goto(`${url}#/tools/${T.id}`)
    await page.waitForSelector('#output-ratio', { timeout: 20_000 })
    // The field lists exactly the procedure's ratios, with their sizes.
    await page.locator('#output-ratio').click()
    await page.locator(`[role='option'][data-value='${defaultRatio(T)}']:visible`).waitFor()
    const listed: string[] = []
    for (const ratio of Object.keys(RATIO_SIZES)) {
      const option = page.locator(`[role='option'][data-value='${ratio}']:visible`)
      if (await option.count()) listed.push((await option.innerText()).trim())
    }
    await page.keyboard.press('Escape')
    if (JSON.stringify(listed) !== JSON.stringify(toolRatios(T).map(optionLabel))) throw new Error(`ratio field lists ${JSON.stringify(listed)}`)
    const single = tools.find((item) => toolRatios(item).length === 1)
    if (single) {
      await page.goto(`${url}#/tools/${single.id}`)
      await page.waitForSelector('#output-ratio', { timeout: 20_000 })
      if (!(await page.locator('#output-ratio').isDisabled())) throw new Error(`${single.id}: one ratio should show a disabled field`)
      await page.goto(`${url}#/tools/${T.id}`)
      await page.waitForSelector('#output-ratio', { timeout: 20_000 })
    }
    // Choosing a ratio redraws the stage at its size; a preset keeps it.
    await selectOption(page, 'output-ratio', r)
    await stageSize(r, 'choosing a ratio')
    await page.locator('.preset-card').nth(1).click()
    await fieldReads(r)
    await stageSize(r, 'a preset')
    // The still export: PNG at scale × the ratio size, a sidecar naming the canvas, and the CLI agrees.
    const pngDownload = page.waitForEvent('download', { predicate: (d) => d.suggestedFilename().endsWith('.png') })
    const jsonDownload = page.waitForEvent('download', { predicate: (d) => d.suggestedFilename().endsWith('.json') })
    const svgOut = page.waitForEvent('download', { predicate: (d) => d.suggestedFilename().endsWith('.svg') })
    await openExport()
    await selectOption(page, 'tool-export-scale', '2')
    await page.getByRole('button', { name: /Export PNG/ }).click()
    const png = readFileSync((await (await pngDownload).path())!)
    if (png.readUInt32BE(16) !== 2 * RATIO_SIZES[r].width || png.readUInt32BE(20) !== 2 * RATIO_SIZES[r].height) throw new Error(`still at ${r}: PNG is ${png.readUInt32BE(16)}×${png.readUInt32BE(20)}`)
    const ratioSidecar = readFileSync((await (await jsonDownload).path())!, 'utf8')
    if (JSON.stringify(JSON.parse(ratioSidecar).canvas) !== JSON.stringify(RATIO_SIZES[r])) throw new Error(`still at ${r}: sidecar canvas ${JSON.stringify(JSON.parse(ratioSidecar).canvas)}`)
    const ratioSvg = readFileSync((await (await svgOut).path())!, 'utf8')
    await closeExport()
    const ratioDir = mkdtempSync(join(tmpdir(), 'axis-ui-ratio-'))
    writeFileSync(join(ratioDir, 'still.axis.json'), ratioSidecar)
    const ratioCode = await runAxis(['render', join(ratioDir, 'still.axis.json'), '--svg'], { cwd: ratioDir, stdout: () => undefined, stderr: (text) => console.error(text) })
    if (ratioCode !== 0 || readFileSync(join(ratioDir, 'out', 'still.svg'), 'utf8') !== ratioSvg) throw new Error(`still at ${r}: the CLI should draw the exported configuration exactly`)
    rmSync(ratioDir, { recursive: true, force: true })
    // A dropped sidecar brings its ratio back.
    await selectOption(page, 'output-ratio', defaultRatio(T))
    await stageSize(defaultRatio(T), 'back to the default')
    const ratioDrop = await page.evaluateHandle((text) => {
      const transfer = new DataTransfer()
      transfer.items.add(new File([text], 'ratio.json', { type: 'application/json' }))
      return transfer
    }, ratioSidecar)
    await page.locator('.stage').first().dispatchEvent('dragover', { dataTransfer: ratioDrop })
    await page.locator('.stage').first().dispatchEvent('drop', { dataTransfer: ratioDrop })
    await fieldReads(r)
    await stageSize(r, 'a dropped sidecar')
    // The loop export: clean at the ratio's video size, With UI in its own frame.
    await page.waitForFunction(() => document.querySelectorAll('[data-sonner-toast]').length === 0, undefined, { timeout: 20_000 })
    await selectOption(page, 'timeline-add', '__example')
    const videoOf = async (frame: string) => {
      await openExport()
      await selectOption(page, 'loop-frame', frame)
      const video = page.waitForEvent('download', { predicate: (d) => /\.(mp4|webm)$/.test(d.suggestedFilename()), timeout: 120_000 })
      await page.getByRole('button', { name: /Export Loop/ }).click()
      const bytes = readFileSync((await (await video).path())!).toString('base64')
      await closeExport()
      return page.evaluate(
        (data) =>
          new Promise<[number, number]>((resolve, reject) => {
            const element = document.createElement('video')
            element.onloadedmetadata = () => resolve([element.videoWidth, element.videoHeight])
            element.onerror = () => reject(new Error('the exported video does not load'))
            element.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))]))
          }),
        bytes,
      )
    }
    const clean = await videoOf('clean')
    const expected = videoSize(RATIO_SIZES[r].width, RATIO_SIZES[r].height)
    if (expected.width !== 1920 || expected.height !== 1080) throw new Error(`video size at ${r}: ${expected.width}×${expected.height}`)
    if (clean[0] !== expected.width || clean[1] !== expected.height) throw new Error(`loop at ${r}: ${clean.join('×')}, expected ${expected.width}×${expected.height}`)
    const framed = await videoOf('ui-dark')
    if (framed[0] !== 1080 || framed[1] !== 1350) throw new Error(`With UI loop at ${r}: ${framed.join('×')}, expected 1080×1350`)
    // Switching procedure: one that offers the ratio keeps it; one that does not falls back to its default.
    const sharing = tools.find((item) => item.id !== T.id && toolRatios(item).includes(r))
    if (!sharing) throw new Error(`no second procedure offers ${r}`)
    await selectOption(page, 'tool', sharing.id)
    await fieldReads(r)
    const lacking = tools.find((item) => !toolRatios(item).includes(r))
    if (!lacking) throw new Error(`every procedure offers ${r}: pick a ratio one of them lacks`)
    // Through the address too: once a procedure without the ratio is shown, coming back starts at the default.
    await page.goto(`${url}#/tools/${lacking.id}`)
    await fieldReads(defaultRatio(lacking))
    await page.goto(`${url}#/tools/${sharing.id}`)
    await fieldReads(defaultRatio(sharing)).catch(() => {
      throw new Error(`${sharing.id} after ${lacking.id} by address: the field should read ${defaultRatio(sharing)}`)
    })
    await selectOption(page, 'tool', lacking.id)
    await fieldReads(defaultRatio(lacking))
    await page.waitForFunction(
      ([w, h]) => {
        const img = document.querySelector<HTMLImageElement>('.poster-frame img')
        const canvas = document.querySelector<HTMLCanvasElement>('.poster-frame canvas')
        return img ? img.complete && img.naturalWidth === w && img.naturalHeight === h : Boolean(canvas)
      },
      [RATIO_SIZES[defaultRatio(lacking)].width, RATIO_SIZES[defaultRatio(lacking)].height],
      { timeout: 20_000 },
    )
  }

  if (errors.length > 0) throw new Error(`console errors: ${errors.join(' | ')}`)
  console.log(`Tool UI verification passed. Downloads: ${downloads.join(', ')}`)
} finally {
  await browser.close()
  await server.close()
  rmSync(folder, { recursive: true, force: true })
}
