/**
 * Phone shell check (iPhone 13 size): the index is home, a card opens the layout editor on a new page,
 * fingers move, scale and turn what is on the page, the list of layers puts it in another order, each step's tools open
 * and close, and nothing scrolls sideways.
 */
import { chromium, devices } from 'playwright'
import { createServer } from 'vite'
import { typeOnRoles } from './typeRoles'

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
  await typeOnRoles(page, where)
}

try {
  // The index is home: the bare address opens it.
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  // With nothing kept yet, a blank page and a few posters of the library.
  await page.locator('.home__library').waitFor()
  await noSidewaysScroll('index')
  await phoneType('index')

  // The bar at the foot goes between the kept pages, the library and the graphics, one of them at a time.
  const places = page.getByRole('navigation', { name: '首页' })
  const goTo = async (name: string) => {
    await places.getByRole('link', { name, exact: true }).tap()
    await places.locator('[aria-current="page"]', { hasText: name }).waitFor()
    if ((await places.locator('[aria-current="page"]').count()) !== 1) throw new Error(`${name}: one place of the bar should be the current one`)
  }
  await goTo('灵感库')
  await page.locator('.library__sets').waitFor()
  await noSidewaysScroll('library')
  await phoneType('library')
  await goTo('从图形开始')
  await page.locator('.home__tools').waitFor()
  if (await page.locator('.home__pages, .home__library').count()) throw new Error('the graphics should be alone in their place')
  await noSidewaysScroll('graphics')
  await phoneType('graphics')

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

  // The menus along the bottom run sideways only.
  await page.waitForTimeout(300)
  for (const menu of ['.phone-steps', '.phone-tools']) {
    const [x, y] = middleOf(await boxOf(menu))
    await gesture([[x, y]], [[x, y - 60]])
    const [off, runs] = await page.locator(menu).evaluate((node) => [node.scrollTop, getComputedStyle(node).overflowY])
    if (off || runs !== 'hidden') throw new Error(`${menu} scrolled up and down under a finger`)
  }

  // The grid shows while it is worked on, and is then as it was; its button says otherwise.
  const lines = page.locator('.layout-canvas__grid')
  const gridButton = page.locator('.phone-strip').getByRole('button', { name: '显示网格' })
  if (await lines.count()) throw new Error('no grid was asked for yet')
  await step('网格').tap()
  await lines.waitFor()
  // Choosing what to place on it leaves it there.
  await page.touchscreen.tap(...middleOf((await page.locator('.phone-editor .layout-canvas__art [data-element]').last().boundingBox())!))
  await page.locator('.layout-selection').waitFor()
  await page.waitForTimeout(200)
  if (!(await lines.count())) throw new Error('the grid should stay while something is placed on it')
  await step('纸张').tap()
  await lines.waitFor({ state: 'detached' })
  await gridButton.tap()
  await step('网格').tap()
  await step('纸张').tap()
  await lines.waitFor()
  await gridButton.tap()
  await lines.waitFor({ state: 'detached' })

  // A slider shows how far it is: a line filled up to its knob, which stays under the finger.
  await step('网格').tap()
  await tool('出血').tap()
  const rail = await boxOf('#layout-bleed')
  await page.touchscreen.tap(rail.x + rail.width / 2, rail.y + rail.height / 2)
  await page.locator('#layout-bleed[aria-valuenow="30"]').waitFor()
  await page.locator('.layout-canvas__bleed').waitFor()
  const [fill, knob] = [await boxOf('#layout-bleed .value-track__fill'), await boxOf('#layout-bleed .value-track__grip')]
  if (!near(fill.width, rail.width / 2) || !near(middleOf(knob)[0], rail.x + rail.width / 2)) throw new Error('the knob should stand where the value is')
  for (const part of ['fill', 'grip']) if ((await page.locator(`#layout-bleed .value-track__${part}`).evaluate((node) => getComputedStyle(node).opacity)) !== '1') throw new Error(`the slider's ${part} should show without a hover`)
  await giveUp.tap()

  // The kinds of a finish and its settings are two layers: the light stands under the page, a second tap opens the rest.
  await step('印刷').tap()
  await tool('整张工艺').tap()
  const kinds = open.locator('.library-grid--kinds')
  const chosenKind = kinds.locator('[aria-pressed="true"]')
  await kinds.locator('button').nth(2).tap()
  await page.locator('.phone-main #layout-light').waitFor()
  const setting = open.locator('#layout-sheet-pattern')
  if (await setting.count()) throw new Error('the settings of a kind should wait for a second tap')
  await chosenKind.tap()
  await setting.waitFor()
  const [scroll, row] = [await boxOf('.phone-tool-sheet .phone-sheet__scroll'), (await setting.boundingBox())!]
  if (row.y + row.height > scroll.y + scroll.height) throw new Error('the pattern of the holographic board should be in sight')
  if (await kinds.isVisible()) throw new Error('the kinds should make room for the settings')
  await noSidewaysScroll('settings of a kind')
  await phoneType('settings of a kind')
  // What moves without a timeline to see it on says so, and a tap on that stops it. Nothing else has a key to press.
  const light = open.locator('.control-row', { has: page.locator('#layout-light') })
  const key = light.locator('.key-button')
  if (await key.count()) throw new Error('a phone has no playhead to set a key at')
  await open.getByRole('button', { name: '让光扫过去' }).tap()
  await key.tap()
  await key.waitFor({ state: 'detached' })
  await open.getByRole('button', { name: '让光扫过去' }).waitFor()
  // The cross gives up the settings alone, and then the kind.
  await giveUp.tap()
  await kinds.waitFor()
  if ((await chosenKind.innerText()).trim() !== '镭射卡纸') throw new Error('the cross of the settings should keep the kind')
  await chosenKind.tap()
  await setting.waitFor()
  await done.tap()
  await kinds.waitFor()
  // A step back that takes the kind away takes its settings along. The hand's place goes with the layer.
  if (!(await chosenKind.evaluate((node) => node === document.activeElement))) throw new Error('back at the kinds, the chosen one should have the focus')
  await chosenKind.tap()
  await setting.waitFor()
  if (!(await open.evaluate((node) => node === document.activeElement))) throw new Error('the settings should have the focus')
  await undo.tap()
  await kinds.waitFor()
  await giveUp.tap()

  // Every tool of every step opens, fits and ends.
  for (const [name, tools] of Object.entries({ 画布: ['画幅', '配色'], 网格: ['栏', '边距', '出血'], 排版: ['加文字', '加照片', '加图形', '自动排版'], 纸张: ['换纸', '磨损', '折痕'], 印刷: ['整张工艺', '效果', '专色'], 叠纸: ['亚克力', '卡纸和玻璃', '折纸'], 装饰: ['胶带和贴纸', '塑料膜'] })) {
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
  // The step for movement: one tap brings everything in, and the page stands where all of it is there.
  await step('动画').tap()
  const tile = (name: string) => open.locator('.library-grid--kinds button').filter({ hasText: name })
  const play = page.getByRole('button', { name: '播放', exact: true })
  const pause = page.getByRole('button', { name: '暂停', exact: true })
  const clock = page.locator('.phone-loop__clock')
  if (!(await tool('先后').isDisabled()) || !(await play.isDisabled())) throw new Error('nothing moves yet, so there is nothing to play or to put in order')
  const resting = await boxOf('.phone-editor [data-element^="text"]')
  await tool('一键入场').tap()
  await pause.waitFor()
  const early = await clock.textContent()
  await page.waitForFunction((was) => document.querySelector('.phone-loop__clock')?.textContent !== was, early)
  for (const item of ['先后', '曲线', '时长']) {
    await tool(item).tap()
    await open.waitFor()
    await play.waitFor()
    await noSidewaysScroll(item)
    await phoneType(item)
    // The tick shows what became of it.
    await done.tap()
    await open.waitFor({ state: 'detached' })
    await pause.waitFor()
  }
  // The words, opened from their bar: how they come in, when, and along which curve.
  await tool('先后').tap()
  await open.getByRole('button', { name: /^月光：/ }).first().tap()
  await tile('从左').tap()
  await page.locator('.phone-main #phone-motion-at').waitFor()
  await play.waitFor()
  const inPlace = await boxOf('.phone-editor [data-element^="text"]')
  if (inPlace.width < 1) throw new Error('the page should rest where the words are in')
  await page.locator('.phone-main').getByRole('button', { name: '曲线' }).tap()
  await tile('弹跳').tap()
  await page.getByText('这条曲线没有强度可调').waitFor()
  await done.tap()
  await tile('从左').waitFor()
  // A second tap has when, how long and how far.
  await tile('从左').tap()
  await open.locator('#phone-motion-long').waitFor()
  await open.locator('#phone-motion-far').waitFor()
  await phoneType('a way in')
  await done.tap()
  // A path set by hand: the finger moves one end of it, and the place the words rest in stays.
  await open.getByRole('button', { name: '自己摆' }).tap()
  await tile('起点').tap()
  await play.waitFor()
  await noSidewaysScroll('by hand')
  const starts = await frame()
  const hold = middleOf(starts)
  await gesture([hold], [[hold[0] + 15, hold[1] + 25]])
  const pulled = await frame()
  if (!near(pulled.x - starts.x, 15, 8) || !near(pulled.y - starts.y, 25, 8)) throw new Error(`a finger should drag the start of the path: ${JSON.stringify([starts, pulled])}`)
  // While it plays the end is not in sight: a finger only brings it back.
  await play.tap()
  await pause.waitFor()
  await gesture([hold], [[hold[0] - 20, hold[1] - 30]])
  await play.waitFor()
  const kept = await frame()
  if (!near(kept.x, pulled.x) || !near(kept.y, pulled.y)) throw new Error('a drag while it plays should not move the start of the path')
  await tile('终点').tap()
  await page.waitForFunction((y) => Math.abs(document.querySelector('.layout-selection__frame')!.getBoundingClientRect().y - y) > 5, pulled.y)
  const ends = await frame()
  if (near(ends.y, pulled.y, 5)) throw new Error('the end of the path should have stayed')
  await tile('起点').tap()
  await page.waitForFunction((y) => Math.abs(document.querySelector('.layout-selection__frame')!.getBoundingClientRect().y - y) < 3, pulled.y)
  await done.tap()
  await step('动画').tap()
  await tool('全部不动').tap()
  if (!(await play.isDisabled())) throw new Error('nothing should move any more')
  const stopped = await boxOf('.phone-editor [data-element^="text"]')
  if (!near(stopped.x, resting.x) || !near(stopped.y, resting.y)) throw new Error('what is stopped should stand in its place')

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

  // A page that opens says so, and its last picture stands in for it until it is drawn.
  await page.waitForFunction(() => Object.keys(localStorage).some((key) => key.includes('page-picture')), null, { timeout: 20_000 })
  let letGo = () => {}
  const fontsHeld = new Promise<void>((resolve) => (letGo = resolve))
  await page.route('**/fonts/**', async (route) => {
    await fontsHeld
    await route.continue()
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.locator('.layout-canvas__opening').waitFor()
  await page.getByText('正在打开').waitFor()
  // A hand on the page sees the page, not its picture.
  await gridButton.tap()
  await page.locator('.layout-canvas__opening').waitFor({ state: 'detached' })
  await lines.waitFor()
  letGo()
  await page.getByText('正在打开').waitFor({ state: 'detached', timeout: 30_000 })
  await page.unroute('**/fonts/**')

  // Back home the page is kept, under its words.
  await page.getByRole('link', { name: '返回目录' }).tap()
  await page.locator('.home__pages .home-tile__link', { hasText: '月光' }).waitFor()
  await noSidewaysScroll('index with a page')
  if (await page.locator('.home__library, .home__tools').count()) throw new Error('with a page kept, home should show the pages alone')

  // A link to a tool's old page opens in the editor too.
  await page.goto(`${url}#/tools/image-stretch?seed=2`)
  await page.waitForFunction(() => location.hash.startsWith('#/layout?'))
  await page.locator('.phone-editor [data-element="image-stretch"] image').waitFor({ timeout: 20_000 })
  await noSidewaysScroll('editor from a link')
  await page.getByRole('link', { name: '返回目录' }).tap()
  await page.locator('.home__pages').waitFor()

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
