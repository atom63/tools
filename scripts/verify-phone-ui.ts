/**
 * Phone shell check (iPhone 13 size): the index is home, a card opens the layout editor on a new page,
 * fingers move, scale and turn what is on the page, the list of layers puts it in another order, each step's tools open
 * and close, and nothing scrolls sideways.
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
  const step = (name: string) => page.getByRole('tab', { name, exact: true })
  const tool = (name: string) => page.locator('.phone-tool').filter({ hasText: name })
  const done = page.getByRole('button', { name: '完成', exact: true })
  const giveUp = page.getByRole('button', { name: '放弃这一步' })
  const undo = page.getByRole('button', { name: '撤销', exact: true })
  const open = page.locator('.phone-tool-sheet')
  /** Fingers as the browser gives them: Playwright's own touch is a tap. An end lifts the fingers it names, or all. */
  const cdp = await page.context().newCDPSession(page)
  type Spot = [x: number, y: number]
  const fingers = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: Spot[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) })
  async function gesture(from: Spot[], to: Spot[]) {
    // One after the other, as fingers land.
    for (let n = 1; n <= from.length; n += 1) await fingers('touchStart', from.slice(0, n))
    for (let i = 1; i <= 6; i += 1) await fingers('touchMove', from.map(([x, y], n): Spot => [x + ((to[n][0] - x) * i) / 6, y + ((to[n][1] - y) * i) / 6]))
    await fingers('touchEnd', [])
    // Straight after a drag the browser takes a tap for the end of a scroll.
    await page.waitForTimeout(400)
  }
  const boxOf = async (selector: string) => (await page.locator(selector).first().boundingBox())!
  const frame = () => boxOf('.layout-selection__frame')
  const middleOf = ({ x, y, width, height }: { x: number; y: number; width: number; height: number }): Spot => [x + width / 2, y + height / 2]
  const near = (a: number, b: number, by = 3) => Math.abs(a - b) <= by

  // A page a tool was opened on starts at its settings.
  await open.locator('#layout-seed').waitFor()
  await phoneType('picture settings')
  await done.tap()
  await step('排版').tap()

  // New words go on the page, their field opens, and what is typed is drawn.
  await tool('加文字').tap()
  await page.locator('.library-texts [data-slot="media-tile"], .library-texts button').first().tap()
  const words = page.locator('#phone-words')
  await words.waitFor()
  await words.fill('月光')
  const title = page.locator('.phone-editor [data-element^="text"]')
  await title.waitFor()
  await noSidewaysScroll('words')
  await phoneType('words')
  await done.tap()
  await open.waitFor({ state: 'detached' })

  // A finger drags what it is on, off the grid.
  const was = await frame()
  const at = middleOf(await boxOf('.phone-editor [data-element^="text"]'))
  await gesture([at], [[at[0] + 40, at[1] + 57]])
  const moved = await frame()
  if (!near(moved.x - was.x, 40, 8) || !near(moved.y - was.y, 57, 8)) throw new Error(`a finger should drag the words: ${JSON.stringify([was, moved])}`)
  // Two fingers make it larger where it is, its words as well, and turn it; one step back undoes them both.
  const inked = await boxOf('.phone-editor [data-element^="text"]')
  const [cx, cy] = middleOf(moved)
  await gesture([[cx - 20, cy], [cx + 20, cy]], [[cx - 30, cy], [cx + 30, cy]])
  const grown = await frame()
  const inkedAfter = await boxOf('.phone-editor [data-element^="text"]')
  if (!near(grown.width / moved.width, 1.5, 0.1) || !near(inkedAfter.height / inked.height, 1.5, 0.12)) throw new Error('two fingers should scale the frame and its words')
  if (!near(middleOf(grown)[0], cx) || !near(middleOf(grown)[1], cy)) throw new Error('what two fingers scale should stay under them')
  await undo.tap()
  const back = await frame()
  if (!near(back.width, moved.width) || !near(back.x, moved.x)) throw new Error('a pinch should be one step back')
  await gesture([[cx - 20, cy], [cx + 20, cy]], [[cx, cy - 20], [cx, cy + 20]])
  const turned = await frame()
  if (!near(turned.width, moved.height) || !near(turned.height, moved.width)) throw new Error('two fingers should turn what they hold')
  await undo.tap()
  // A finger that is lifted and put back takes hold again: nothing jumps.
  await fingers('touchStart', [[cx - 20, cy]])
  await fingers('touchStart', [[cx - 20, cy], [cx + 20, cy]])
  await fingers('touchMove', [[cx - 20, cy + 10], [cx + 20, cy + 10]])
  await fingers('touchEnd', [[cx - 20, cy + 10]])
  const held = await frame()
  await fingers('touchStart', [[cx - 40, cy + 10], [cx + 20, cy + 10]])
  await fingers('touchMove', [[cx - 40, cy + 10], [cx + 20, cy + 11]])
  const again = await frame()
  if (!near(again.x, held.x, 4) || !near(again.y, held.y, 4) || !near(again.width, held.width, 4)) throw new Error(`a finger put back should not move what it holds: ${JSON.stringify([held, again])}`)
  // What the system takes the fingers from goes back.
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
  await page.waitForTimeout(400)
  await undo.tap()
  const rest = await frame()
  if (!near(rest.x, moved.x) || !near(rest.y, moved.y)) throw new Error('a drag the system ends should leave no step')
  // The mark at its corner does the same with one finger.
  const corner = middleOf(await boxOf('[data-handle="scale"] .layout-marks__mark'))
  await gesture([corner], [[cx + (corner[0] - cx) * 0.6, cy + (corner[1] - cy) * 0.6]])
  if (!near((await frame()).width / moved.width, 0.6, 0.08)) throw new Error('the mark at the corner should scale what is chosen')
  await undo.tap()

  // Beside it, two fingers zoom the page, and closing them again fits it.
  const paper = await boxOf('.layout-canvas__page')
  await page.touchscreen.tap(paper.x + 4, paper.y - 8)
  await page.locator('.layout-selection').waitFor({ state: 'detached' })
  const [px, py] = middleOf(paper)
  await gesture([[px - 30, py], [px + 30, py]], [[px - 60, py], [px + 60, py]])
  if (!near((await boxOf('.layout-canvas__page')).width / paper.width, 2, 0.1)) throw new Error('two fingers on the page should zoom it')
  await gesture([[px - 80, py], [px + 80, py]], [[px - 20, py], [px + 20, py]])
  if (!near((await boxOf('.layout-canvas__page')).width, paper.width)) throw new Error('a page zoomed out should fit again')

  // A picture over the whole page is chosen by a tap and does not come along with a finger that passes over it.
  const own = (await drawn.boundingBox())!
  const [x, y]: Spot = [own.x + own.width / 2, own.y + own.height * 0.9]
  await page.touchscreen.tap(x, y)
  await tool('更换').waitFor()
  await gesture([[x, y]], [[x + 60, y - 60]])
  const still = (await drawn.boundingBox())!
  if (!near(still.x, own.x, 1) || !near(still.y, own.y, 1)) throw new Error('a picture that is the page should stay')

  // Replace draws the picked preset instead; the cross brings the first back.
  const source = await drawn.getAttribute('href')
  await tool('更换').tap()
  const inUse = () => open.locator('.preset-card[data-status]').innerText()
  const first = await inUse()
  await open.locator('.preset-card:not([data-status])').first().tap()
  await page.waitForFunction((was) => document.querySelector('.phone-editor [data-element] image')?.getAttribute('href') !== was, source, { timeout: 20_000 })
  if ((await drawn.count()) !== 1) throw new Error('replacing a picture should not add one')
  // Holding the button shows the page as it was opened, without the words.
  const compare = middleOf((await page.getByRole('button', { name: '按住看打开时的样子' }).boundingBox())!)
  await fingers('touchStart', [compare])
  await title.waitFor({ state: 'detached' })
  await fingers('touchEnd', [])
  await title.waitFor()
  await giveUp.tap()
  await tool('更换').tap()
  if ((await inUse()) !== first) throw new Error('the cross should bring back what was there')
  await done.tap()
  // It is no step of its own: the next step back is the one before the tool.
  const steps = await page.locator('.phone-editor .layout-canvas__art').innerHTML()
  await undo.tap()
  await page.waitForFunction((was) => document.querySelector('.phone-editor .layout-canvas__art')?.innerHTML !== was, steps)
  if ((await drawn.count()) !== 1) throw new Error('undo should not bring back what was given up')
  await page.getByRole('button', { name: '重做', exact: true }).tap()

  // The list has the nearest first; its grip puts a row under the others, and the page follows.
  await page.getByRole('button', { name: '图层', exact: true }).tap()
  const order = () => page.locator('.phone-editor .layout-canvas__art [data-element]').evaluateAll((all) => all.map((element) => element.getAttribute('data-element')))
  const [under, over] = await order()
  const grip = middleOf((await page.locator('.phone-layer__grip').first().boundingBox())!)
  // Held at the foot of the list it does not run away with it.
  const listed = await boxOf('.phone-layers')
  await fingers('touchStart', [grip])
  await fingers('touchMove', [[grip[0], listed.y + listed.height - 6]])
  await page.waitForTimeout(500)
  const run = await page.locator('.phone-layers').evaluate((list) => list.scrollTop)
  if (run > 40) throw new Error(`the list ran on by ${run} px under a held row`)
  await fingers('touchMove', [grip])
  await fingers('touchEnd', [])
  await page.waitForTimeout(400)
  await gesture([grip], [[grip[0], grip[1] + 70]])
  await page.waitForFunction((id) => document.querySelector('.phone-editor .layout-canvas__art [data-element]')?.getAttribute('data-element') === id, over)
  await noSidewaysScroll('layers')
  await phoneType('layers')
  // What other things cover is chosen in the list.
  await page.locator('.phone-layer__name').first().tap()
  if (!(await page.locator('.phone-layer').first().getAttribute('data-selected'))) throw new Error('a row should choose its element')
  await giveUp.tap()
  if ((await order())[0] !== under) throw new Error('the cross should put the layers back')

  // Every tool of every step opens, fits and ends.
  for (const [name, tools] of Object.entries({ 画布: ['画幅', '配色'], 网格: ['栏和边距'], 排版: ['加文字', '加照片', '加图形', '自动排版'], 纸张: ['换纸', '磨损', '折痕'], 印刷: ['整张工艺', '效果', '专色'], 叠纸: ['亚克力', '卡纸和玻璃', '折纸'], 装饰: ['胶带和贴纸', '塑料膜'] })) {
    await step(name).tap()
    if ((await step(name).getAttribute('aria-selected')) !== 'true') throw new Error(`the step ${name} should open`)
    for (const item of tools) {
      await tool(item).tap()
      await open.waitFor()
      await noSidewaysScroll(item)
      await phoneType(item)
      await done.tap()
      await open.waitFor({ state: 'detached' })
    }
  }
  // A sheet of acrylic is chosen as it lands, with its own settings, and goes again with the cross.
  await step('叠纸').tap()
  await tool('亚克力').tap()
  await open.locator('[data-slot="media-tile"], .library-grid button').first().tap()
  await page.locator('#layout-acrylic-frost, [id^="layout-acrylic"]').first().waitFor()
  await giveUp.tap()
  if ((await order()).length !== 2) throw new Error('the cross should take away what was just added')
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
