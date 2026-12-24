/**
 * Main-thread cost of the tool studio in a production build: long tasks per parameter change
 * and preview playback fps, per tool. Run after `npm run build`.
 *   npx tsx scripts/bench-ui.ts [toolId ...]
 */
import { chromium } from 'playwright'
import { preview } from 'vite'
import { selectOption } from './selectOption'

const server = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
const url = server.resolvedUrls?.local[0]
if (!url) throw new Error('no preview url')
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 980 } })).newPage()
const ids = process.argv.slice(2)
const targets: Record<string, string> = {
  'glyph-fill': '细节 Detail',
  'subject-mask': 'Mask tolerance',
  'image-stretch': '拉丝长度 Reach',
  'photo-glyph': '细节 Detail',
  'photo-slice': '位移 Shift',
  contour: '起伏 Relief',
  'sign-wall': '大小悬殊 Skew',
  'region-pattern': '分区 Regions',
}
await page.addInitScript(() => {
  const w = window as unknown as { __long: { start: number; duration: number }[] }
  w.__long = []
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) w.__long.push({ start: entry.startTime, duration: entry.duration })
  }).observe({ type: 'longtask', buffered: true })
})
await page.goto(`${url}#tools`)
await page.waitForSelector('#tool')
const results: string[] = []
for (const toolId of ids.length ? ids : Object.keys(targets)) {
  try {
    await selectOption(page, 'tool', toolId)
  } catch {
    continue
  }
  await page.waitForFunction(() => !document.querySelector('.top-bar h1')?.textContent?.includes('loading'), undefined, { timeout: 30_000 })
  await page.waitForTimeout(1500)
  const param = targets[toolId]
  let perChange = 'n/a'
  let worstFrame = 'n/a'
  if (param) {
    const slider = page.getByRole('slider', { name: param }).first()
    await slider.focus()
    const blocks: number[] = []
    const frames: number[] = []
    for (let i = 0; i < 6; i++) {
      const before = await page.evaluate(() => performance.now())
      // The longest gap between animation frames while the change renders and paints: long tasks
      // only count work over 50 ms, so this also sees a 30 ms paint.
      const gap = page.evaluate(`new Promise((resolve) => {
        let last = performance.now()
        let worst = 0
        const start = last
        const tick = (now) => {
          worst = Math.max(worst, now - last)
          last = now
          if (now - start < 1200) requestAnimationFrame(tick)
          else resolve(worst)
        }
        requestAnimationFrame(tick)
      })`) as Promise<number>
      // Always a new value: a value seen before is a cache hit with an image the browser already decoded.
      await slider.press('ArrowRight')
      frames.push(await gap)
      const total = await page.evaluate((t0) => (window as unknown as { __long: { start: number; duration: number }[] }).__long.filter((e) => e.start >= t0 - 5).reduce((sum, e) => sum + e.duration, 0), before)
      blocks.push(total)
    }
    for (let i = 0; i < 6; i++) await slider.press('ArrowLeft')
    await page.waitForTimeout(1200)
    blocks.sort((a, b) => a - b)
    frames.sort((a, b) => a - b)
    perChange = `${blocks[Math.floor(blocks.length / 2)].toFixed(0)}ms (min ${blocks[0].toFixed(0)}, max ${blocks[blocks.length - 1].toFixed(0)})`
    worstFrame = `${frames[Math.floor(frames.length / 2)].toFixed(0)}ms (max ${frames[frames.length - 1].toFixed(0)})`
  }
  // Playback: distinct frames shown per second, over the first and the second pass of the 4 s loop.
  await page.getByRole('button', { name: /Play 播放/ }).click()
  // A string, so the bundler adds no helpers to the page function.
  const passes = (await page.evaluate(`new Promise((resolve) => {
    // The stage shows an <img> (SVG) or, for tools with a draw list, a <canvas> with a scene number.
    const img = () => document.querySelector('.poster-frame img, .poster-frame canvas')
    const picture = () => { const el = img(); return el?.getAttribute('src') ?? el?.getAttribute('data-scene') }
    let last = picture()
    const counts = [0, 0]
    const start = performance.now()
    const tick = () => {
      const elapsed = performance.now() - start
      const src = picture()
      if (src !== last) { counts[elapsed < 4000 ? 0 : 1] += 1; last = src }
      if (elapsed < 8000) requestAnimationFrame(tick)
      else resolve(counts.map((count) => count / 4))
    }
    requestAnimationFrame(tick)
  })`)) as number[]
  await page.getByRole('button', { name: /Pause 暂停/ }).click()
  await page.waitForTimeout(500)
  results.push(`${toolId.padEnd(14)} block/change ${perChange.padEnd(26)} frame gap ${worstFrame.padEnd(18)} playback ${passes[0].toFixed(1)} fps, 2nd pass ${passes[1].toFixed(1)} fps`)
  console.log(results.at(-1))
}
await browser.close()
await server.close()
