/**
 * Acts out a deploy while a tab is open: the built studio loads its index, then every file it has not
 * loaded yet answers 404, as the old names do once a new deploy is live. Opening a tool must reload once
 * and land on a page of the editor with that tool on it, with no error painted. A page still missing after the reload is really broken:
 * it shows the error and does not reload again.
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, type Browser } from 'playwright'
import { build, preview } from 'vite'

const ERROR_TEXT = 'Something went wrong'
/** A real reload takes a round trip, long enough to see an error behind it. */
const RELOAD_DELAY_MS = 500

async function openToolAfterDeploy(browser: Browser, url: string, goneAfterReload: boolean) {
  const context = await browser.newContext({ locale: 'en-US' })
  try {
    const page = await context.newPage()
    const missing = new Set<string>()
    let documents = 0
    let deployed = false
    let errorPainted = false
    await context.exposeFunction('reportError', () => { errorPainted = true })
    await context.addInitScript(`(() => {
      const watch = () => {
        if (document.body?.innerText.includes(${JSON.stringify(ERROR_TEXT)})) window.reportError()
        requestAnimationFrame(watch)
      }
      requestAnimationFrame(watch)
    })()`)
    await page.route('**/*', async (route) => {
      const request = route.request()
      if (request.isNavigationRequest()) {
        documents += 1
        if (documents > 1) await new Promise((resolve) => setTimeout(resolve, RELOAD_DELAY_MS))
      }
      const { pathname } = new URL(request.url())
      if (deployed && documents === 1 && pathname.startsWith('/assets/')) missing.add(pathname)
      if (missing.has(pathname) && (documents === 1 || goneAfterReload)) return route.fulfill({ status: 404, body: '' })
      return route.continue()
    })
    await page.goto(url, { waitUntil: 'networkidle' })
    await page.locator('.home__tools').waitFor()
    deployed = true
    await page.evaluate(() => { window.location.hash = '#/tools/sign-wall' })
    // Long enough to see a second reload or an error; the tool's first drawing may take longer on a slow machine.
    await page.waitForTimeout(5000)
    const drawn = page.locator('[data-element="sign-wall"]').first()
    if (!goneAfterReload) await drawn.waitFor({ timeout: 30_000 }).catch(() => undefined)
    return { arrived: await drawn.isVisible(), errorPainted, hash: new URL(page.url()).hash, missing: missing.size, reloads: documents - 1 }
  } finally {
    await context.close()
  }
}

const outDir = await mkdtemp(join(tmpdir(), 'axis-stale-chunk-'))
const problems: string[] = []
try {
  await build({ build: { outDir, emptyOutDir: true }, logLevel: 'error' })
  const server = await preview({ build: { outDir }, preview: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || process.env.PW_CHROMIUM || undefined })
  try {
    const url = server.resolvedUrls?.local[0]
    if (!url) throw new Error('Unable to start the preview server')
    const [stale, broken] = await Promise.all([openToolAfterDeploy(browser, url, false), openToolAfterDeploy(browser, url, true)])
    if (stale.missing === 0) problems.push('the editor asked for no file, so nothing was tested')
    if (stale.reloads !== 1) problems.push(`a stale page reloaded ${stale.reloads} times, expected 1`)
    if (stale.errorPainted) problems.push('a stale page painted the error')
    if (!stale.arrived || !stale.hash.startsWith('#/layout?')) problems.push(`a stale page did not open the tool (ended on ${stale.hash})`)
    if (broken.reloads !== 1) problems.push(`a broken page reloaded ${broken.reloads} times, expected 1`)
    if (!broken.errorPainted) problems.push('a broken page never showed its error')
  } finally {
    await browser.close()
    await server.close()
  }
} finally {
  await rm(outDir, { recursive: true, force: true })
}
if (problems.length) throw new Error(`A tab opened before a deploy is mishandled:\n  ${problems.join('\n  ')}`)
console.log('A tab opened before a deploy reloads once and opens the page.')
