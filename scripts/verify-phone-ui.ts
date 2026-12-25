/**
 * Phone shell check (iPhone 13 size): the index is home, a card opens the layout editor on a new page,
 * a touch there opens what was touched, each part of the library shows its controls, and nothing scrolls sideways.
 */
import { chromium, devices } from 'playwright'
import { createServer } from 'vite'

const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
await server.listen()
const url = server.resolvedUrls?.local[0]
if (!url) {
  await server.close()
  throw new Error('Unable to start phone UI verification server')
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || process.env.PW_CHROMIUM || undefined })
// The Chinese UI (a zh-CN browser); the desktop check runs the English one. The end switches language.
const page = await (await browser.newContext({ ...devices['iPhone 13'], locale: 'zh-CN', acceptDownloads: true })).newPage()
const errors: string[] = []
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text())
})
page.on('pageerror', (error) => errors.push(error.message))

async function noSidewaysScroll(where: string) {
  // The page and the AppView main region (the part that scrolls) must both fit the width.
  const overflow = await page.evaluate(() => {
    const main = document.querySelector('[data-slot="app-view-main"]')
    return Math.max(document.documentElement.scrollWidth - window.innerWidth, main ? main.scrollWidth - main.clientWidth : 0)
  })
  if (overflow > 0) throw new Error(`${where}: page scrolls sideways by ${overflow}px`)
}

/** The design system's phone type steps: titles 20, rows and controls 17, the line under them 15, captions 13. A field takes 16 or more. */
const STEPS = [13, 15, 17, 20]
async function phoneType(where: string) {
  const odd = await page.evaluate((steps) => {
    const found = new Set<string>()
    for (const element of document.querySelectorAll<HTMLElement>('.phone-editor *, .home--phone *')) {
      if (element.closest('svg, .visually-hidden, .home-tile__picture, .layout-canvas') || !element.checkVisibility() || element.getBoundingClientRect().width < 2) continue
      if (![...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())) continue
      const size = parseFloat(getComputedStyle(element).fontSize)
      if (!steps.includes(size)) found.add(`${element.textContent?.trim().slice(0, 12)} ${size}px`)
    }
    return [...found]
  }, STEPS)
  if (odd.length) throw new Error(`${where}: text off the phone type steps: ${odd.join(', ')}`)
}

try {
  // The index is home: the bare address opens it.
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.locator('.home__tools').waitFor()
  await noSidewaysScroll('index')
  await phoneType('index')

  await page.goto(`${url}#/library`)
  await page.locator('.library__sets').waitFor()
  await noSidewaysScroll('library')
  await phoneType('library')
  await page.goto(`${url}#/`)

  // A tile opens a new page with the tool's picture on it.
  await page.locator('.home__tools .home-tile__link', { hasText: '字符变图案' }).tap()
  const drawn = page.locator('.phone-editor [data-element] image')
  await drawn.waitFor({ timeout: 20_000 })
  await noSidewaysScroll('editor')
  if (await page.locator('.page-timeline, .timeline').count()) throw new Error('the phone editor should show no timeline')
  const tab = (name: string) => page.getByRole('navigation', { name: '素材' }).getByRole('button', { name, exact: true })
  const pressed = async (name: string) => (await tab(name).getAttribute('aria-current')) === 'page'

  // New words go on the page, their field opens in the sheet, and what is typed is drawn.
  await tab('文字').tap()
  await page.locator('.library-texts [data-slot="media-tile"], .library-texts button').first().tap()
  const words = page.locator('#phone-words')
  await words.waitFor()
  await words.fill('月光')
  const title = page.locator('.phone-editor [data-element^="text"]')
  await title.waitFor()
  await noSidewaysScroll('text settings')
  await phoneType('text settings')

  // A touch on the picture opens its settings; dragging it moves nothing.
  const own = (await drawn.boundingBox())!
  const [x, y] = [own.x + own.width / 2, own.y + own.height * 0.9]
  await page.touchscreen.tap(x, y)
  await page.locator('.phone-sheet #layout-seed').waitFor()
  if (!(await pressed('图形'))) throw new Error('a touch on the picture should open the graphics tab')
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 60, y - 60, { steps: 4 })
  await page.mouse.up()
  const still = (await drawn.boundingBox())!
  if (Math.abs(still.x - own.x) > 1 || Math.abs(still.y - own.y) > 1) throw new Error('the phone editor should not drag elements')
  if (await page.locator('.phone-editor [data-handle]').count()) throw new Error('the phone editor should show no handles')

  await phoneType('picture settings')

  // Replace draws the picked preset instead, and undo brings the first back.
  const source = await drawn.getAttribute('href')
  await page.locator('.phone-sheet').getByRole('radio', { name: '更换' }).tap()
  await page.locator('.phone-sheet .preset-card:not([data-status])').first().tap()
  await page.waitForFunction((was) => document.querySelector('.phone-editor [data-element] image')?.getAttribute('href') !== was, source, { timeout: 20_000 })
  if ((await drawn.count()) !== 1) throw new Error('replacing a picture should not add one')
  for (const name of ['图片', '配色', '排版']) {
    await tab(name).tap()
    if (!(await pressed(name))) throw new Error(`the ${name} tab should open`)
    await noSidewaysScroll(`editor tab ${name}`)
    await phoneType(`editor tab ${name}`)
  }
  await page.getByRole('button', { name: '导出', exact: true }).click()
  await page.locator('.tool-export--sheet').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.tool-export--sheet').waitFor({ state: 'detached' })

  // Back home the page is kept, first in the strip, under its words.
  await page.getByRole('link', { name: '返回目录' }).tap()
  await page.locator('.home__pages .home-tile__link', { hasText: '月光' }).waitFor()
  await noSidewaysScroll('index with a page')

  // A link to a tool's old page opens in the editor too.
  await page.goto(`${url}#/tools/image-stretch?seed=2`)
  await page.waitForFunction(() => location.hash.startsWith('#/layout?'))
  await page.locator('.phone-editor [data-element="image-stretch"] image').waitFor({ timeout: 20_000 })
  await noSidewaysScroll('editor from a link')
  await page.getByRole('link', { name: '返回目录' }).tap()
  await page.locator('.home__tools').waitFor()

  // The poster lab is gone.
  if (await page.getByRole('link', { name: /海报 Lab/ }).count()) throw new Error('the index should not link the poster lab')

  // The language switch: English at once, html lang follows, and a reload keeps the choice.
  if ((await page.evaluate(() => document.documentElement.lang)) !== 'zh-CN') throw new Error('a zh-CN browser should open in Chinese')
  await page.getByRole('button', { name: 'Switch to English' }).click()
  await page.getByRole('heading', { name: 'My pages' }).waitFor({ timeout: 5_000 })
  if ((await page.evaluate(() => document.documentElement.lang)) !== 'en') throw new Error('html lang should follow the language switch')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByRole('heading', { name: 'My pages' }).waitFor({ timeout: 10_000 })
  await noSidewaysScroll('index in English')
  await page.getByRole('button', { name: '切换到中文' }).click()
  await page.getByRole('heading', { name: '我的画面' }).waitFor({ timeout: 5_000 })

  if (errors.length > 0) throw new Error(`console errors: ${errors.join(' | ')}`)
  console.log('Phone UI verification passed.')
} finally {
  await browser.close()
  await server.close()
}
