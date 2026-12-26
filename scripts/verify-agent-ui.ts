import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, type Locator, type Page } from 'playwright'
import { createServer } from 'vite'
import { typeOnRoles } from './typeRoles'

/*
 * A page of the local workspace in a browser, with a stand-in for Claude Code: the bar at an element, its full
 * settings over the canvas, and the agent at work on the page. `npm run verify:agent-ui`; set AXIS_SHOTS to a folder
 * to keep a picture of each step.
 */

const root = mkdtempSync(join(tmpdir(), 'axis-agent-ui-'))
const file = join(root, 'leap.axis.json')
const start = {
  format: 'axis/2',
  canvas: '4:5',
  elements: [
    { id: 'title', text: 'Leap', size: 300, frame: { columns: [1, 12], rows: [2, 5] } },
    { id: 'line', text: 'Open class', size: 60, frame: { columns: [1, 6], rows: [8, 9] } },
    { id: 'small', text: 'Mondays', size: 40, frame: { columns: [1, 6], rows: [14, 15] } },
  ],
  overrides: { small: { locked: true } },
}
writeFileSync(file, `${JSON.stringify(start, null, 2)}\n`)
const onDisk = (path = file) => JSON.parse(readFileSync(path, 'utf8')) as typeof start
const second = join(root, 'second.axis.json')
writeFileSync(second, `${JSON.stringify(start, null, 2)}\n`)

// Makes the line larger, slowly enough to be watched, in the pieces Claude Code streams an Edit in.
const standIn = join(root, 'claude.mjs')
writeFileSync(
  standIn,
  `#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
if (process.argv[2] === 'auth') {
  console.log(JSON.stringify({ loggedIn: existsSync(process.env.AXIS_WORKSPACE + '/signed-in') }))
  process.exit()
}
let asked = ''
for await (const chunk of process.stdin) asked += chunk
const say = (value) => console.log(JSON.stringify(value))
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const event = (value) => say({ type: 'stream_event', event: { index: 0, ...value } })
if (asked.startsWith('limit')) {
  say({ type: 'result', is_error: true, result: "You've hit your limit · resets 3pm (America/Los_Angeles)" })
  process.exit(1)
}
if (asked.startsWith('trouble') && asked.includes('another arrangement') && !existsSync(process.env.AXIS_WORKSPACE + '/troubled')) {
  await wait(800)
  writeFileSync(process.env.AXIS_WORKSPACE + '/troubled', '')
  say({ type: 'result', is_error: true, result: 'It broke off' })
  process.exit(1)
}
const small = asked.startsWith('small')
if (small && readFileSync('page.axis.json', 'utf8').includes('"locked": true')) {
  say({ type: 'assistant', message: { content: [{ type: 'text', text: 'The small line is locked.\\nLOCKED: small' }] } })
  say({ type: 'result', is_error: false, result: '', session_id: 'one', total_cost_usd: 0.01, num_turns: 1 })
  process.exit()
}
const [before, after] = asked.includes('(This is one of') ? ['"size": 110', '"size": ' + (asked.includes('played out') ? 160 : asked.includes('another arrangement') ? 210 : 130)] : small ? ['"size": 40', '"size": 90'] : ['"size": 60', '"size": 110']
event({ type: 'message_start' })
event({ type: 'content_block_start', content_block: { type: 'tool_use', name: 'Edit' } })
event({ type: 'content_block_delta', delta: { type: 'input_json_delta', partial_json: '{"old_string":' + JSON.stringify(before) + ',' } })
await wait(1500)
event({ type: 'content_block_delta', delta: { type: 'input_json_delta', partial_json: '"new_string":' + JSON.stringify(after) + '}' } })
event({ type: 'content_block_stop' })
await wait(200)
writeFileSync('page.axis.json', readFileSync('page.axis.json', 'utf8').replace(before, after))
await wait(1500)
say({ type: 'assistant', message: { content: [{ type: 'text', text: asked.includes('(This is one of') ? 'The line runs ' + (asked.includes('played out') ? 'larger' : asked.includes('another arrangement') ? 'as large as it can get, over the whole width of the poster' : 'on other paper') : 'The line is larger.' }] } })
say({ type: 'result', is_error: false, result: '', session_id: 'one', total_cost_usd: 0.01, num_turns: 2 })
`,
)
chmodSync(standIn, 0o755)
process.env.AXIS_AGENT = standIn
process.env.AXIS_WORKSPACE = root
const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
await server.listen()
const url = server.resolvedUrls?.local[0]
if (!url) throw new Error('Unable to start the verification server')

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || process.env.PW_CHROMIUM || undefined })
const page: Page = await (await browser.newContext({ locale: process.env.AXIS_SHOTS_LOCALE ?? 'en-US', viewport: { width: 1440, height: 900 }, deviceScaleFactor: process.env.AXIS_SHOTS ? 2 : 1 })).newPage()
const errors: string[] = []
page.on('pageerror', (error) => errors.push(error.message))

const shot = async (name: string) => {
  if (process.env.AXIS_SHOTS) await page.screenshot({ path: join(process.env.AXIS_SHOTS, `${name}.png`) })
}
async function check(name: string, body: () => Promise<void>) {
  await body()
  await typeOnRoles(page, name)
  console.log(`ok ${name}`)
}
const boxOf = async (locator: Locator) => {
  const box = await locator.boundingBox()
  if (!box) throw new Error(`${locator} is not on screen`)
  return box
}
const bar = page.locator('.element-bar')
const panel = page.locator('.floating-panel')
const talk = page.locator('.agent-panel')
const button = (within: Locator, zh: string, en: string) => within.getByRole('button', { name: new RegExp(`^(${zh}|${en})$`) })
/** Presses the middle of an element's ink. */
const press = async (id: string) => {
  const { x, y, width, height } = await boxOf(page.locator(`.layout-canvas__art [data-element="${id}"]`))
  await page.mouse.click(x + width / 2, y + height / 2)
}
/** Chooses an element in the layer list, where a locked one can be reached. */
const layer = (name: string) => page.locator('.library').getByText(name, { exact: true }).click()
const within = (inner: { x: number; y: number; width: number; height: number }, outer: { x: number; y: number; width: number; height: number }) =>
  inner.x >= outer.x - 1 && inner.y >= outer.y - 1 && inner.x + inner.width <= outer.x + outer.width + 1 && inner.y + inner.height <= outer.y + outer.height + 1

try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.getByRole('link', { name: /^leap/ }).click({ timeout: 30_000 })
  await page.locator('.layout-canvas__art [data-element="title"]').waitFor({ timeout: 30_000 })

  await check('without a sign-in the conversation says so, and goes on once there is one', async () => {
    await talk.getByText(/Claude Code 还没登录|Claude Code is not signed in/).waitFor()
    await shot('0-signed-out')
    writeFileSync(join(root, 'signed-in'), '')
    await button(talk, '登录好了，再试', 'Signed in, try again').click()
    await talk.getByText(/说一句要改什么|Say what to change, and/).waitFor()
  })

  await check('the bar stands at each chosen element, whole within the canvas', async () => {
    for (const id of ['title', 'line']) {
      await press(id)
      await bar.waitFor()
      if (!within(await boxOf(bar), await boxOf(page.locator('.layout-canvas')))) throw new Error(`the bar at ${id} leaves the canvas`)
      const at = await boxOf(bar)
      await shot(`1-bar-${id}`)
      for (const other of ['title', 'line', 'small'].filter((one) => one !== id)) {
        const ink = await boxOf(page.locator(`.layout-canvas__art [data-element="${other}"]`))
        const middle = { x: ink.x + ink.width / 2, y: ink.y + ink.height / 2 }
        if (middle.x > at.x && middle.x < at.x + at.width && middle.y > at.y && middle.y < at.y + at.height) throw new Error(`the bar at ${id} hides ${other}`)
      }
      await shot(`1-bar-${id}`)
    }
    if (!(await talk.isVisible())) throw new Error('the conversation gave way')
    if ((await boxOf(bar)).height > 48) throw new Error('the bar is not one row')
  })

  await check('all settings lie over the canvas, are dragged by their bar, and pin beside the conversation', async () => {
    await button(bar, '全部参数', 'All settings').click()
    await panel.waitFor()
    if (await bar.count()) throw new Error('the bar lies under the settings')
    await shot('2-settings')
    const from = await boxOf(panel)
    await page.mouse.move(from.x + 60, from.y + 20)
    await page.mouse.down()
    await page.mouse.move(from.x - 140, from.y + 60, { steps: 4 })
    await page.mouse.up()
    const to = await boxOf(panel)
    if (Math.round(to.x - from.x) !== -200) throw new Error(`dragged by ${to.x - from.x}, not -200`)
    await page.mouse.move(to.x + 60, to.y + 20)
    await page.mouse.down()
    await page.mouse.move(-500, -500, { steps: 4 })
    await page.mouse.up()
    if (!within(await boxOf(panel), await boxOf(page.locator('.layout-view')))) throw new Error('the settings were dragged out of the canvas')
    await button(panel, '钉在对话旁边', 'Pin beside the conversation').click()
    await panel.waitFor({ state: 'detached' })
    const column = page.getByRole('region', { name: /^(设置|Settings)$/ })
    if (!(await column.isVisible()) || !(await talk.isVisible())) throw new Error('the pinned settings and the conversation are not both there')
    const [left, right] = [await boxOf(column), await boxOf(talk)]
    if (left.x + left.width > right.x + 1 || Math.abs(left.y - right.y) > 1) throw new Error('the pinned settings do not stand beside the conversation')
    await shot('3-pinned')
    await button(column, '关闭', 'Close').click()
  })

  await check('what is locked offers its lock alone, and unlocking gives the rest back', async () => {
    await press('line')
    await button(bar, '锁定', 'Lock').click()
    await button(bar, '解锁', 'Unlock').waitFor()
    if (await button(bar, '让 agent 改', 'Ask the agent').count()) throw new Error('the agent is offered for a locked element')
    await shot('4-locked')
    // The bar's own buttons leave the editor's keys alone.
    await page.keyboard.press('Escape')
    await bar.waitFor({ state: 'detached', timeout: 3000 })
    await layer('Open class')
    await button(bar, '解锁', 'Unlock').click()
    await button(bar, '让 agent 改', 'Ask the agent').waitFor()
  })

  await check('a word at the element goes to the agent, who is seen at it, and the change comes in', async () => {
    await button(bar, '让 agent 改', 'Ask the agent').click()
    const field = bar.getByRole('textbox')
    await field.fill('larger')
    await shot('5-ask')
    await field.press('Enter')
    const mark = page.locator('.agent-marks[data-phase="edit"] .agent-marks__label')
    await mark.waitFor({ timeout: 15_000 })
    if (await bar.count()) throw new Error('the bar stands in the way of the agent')
    const [at, ink] = [await boxOf(page.locator('.agent-marks__box')), await boxOf(page.locator('.layout-canvas__art [data-element="line"]'))]
    if (!within(ink, { x: at.x - 4, y: at.y - 4, width: at.width + 8, height: at.height + 8 })) throw new Error('the mark is not about the line')
    await shot('6-at-work')
    await page.locator('.agent-marks[data-phase="done"]').waitFor({ timeout: 60_000 })
    if (onDisk().elements[1].size !== 110) throw new Error('the change is not in the file')
    await shot('7-done')
  })

  await check('the change is a row with its picture, and is taken back and brought back there', async () => {
    const card = talk.locator('.agent-row')
    await card.getByText(/60.*110/).waitFor()
    await card.locator('img.page-thumb').waitFor({ timeout: 15_000 })
    await shot('8-card')
    await button(card, '撤回', 'Take back').click()
    await button(talk, '恢复', 'Bring back').click()
    await card.waitFor()
    await page.waitForTimeout(800)
    if (onDisk().elements[1].size !== 110) throw new Error('what was brought back is not in the file')
  })

  await check('a lock set since does not keep a change from being taken back', async () => {
    await press('line')
    await button(bar, '锁定', 'Lock').click()
    const card = talk.locator('.agent-row')
    await page.waitForTimeout(300)
    await button(card, '撤回', 'Take back').click()
    await talk.getByText(/^(撤回了|Taken back)$/).waitFor()
    await page.waitForTimeout(800)
    if (onDisk().elements[1].size !== 60) throw new Error('the change is still there')
    await button(talk, '恢复', 'Bring back').click()
    await page.keyboard.press('Escape')
    await page.waitForTimeout(800)
    if (onDisk().elements[1].size !== 110) throw new Error('the change did not come back')
    if ((onDisk().overrides as Record<string, unknown>).line) {
      await layer('Open class')
      await button(bar, '解锁', 'Unlock').click()
    }
  })

  await check('what is locked waits for a yes, and then changes', async () => {
    const field = talk.getByRole('textbox')
    await field.fill('small text larger')
    await field.press('Enter')
    const yes = button(talk, '解开，接着改', 'Unlock and change')
    await yes.waitFor({ timeout: 30_000 })
    if (await talk.getByText(/LOCKED:/).count()) throw new Error('the line for the studio is read out')
    await shot('9-locked')
    await yes.click()
    await talk.getByText(/40.*90/).waitFor({ timeout: 60_000 })
    if (onDisk().elements[2].size !== 90) throw new Error('the unlocked change is not in the file')
    await page.waitForTimeout(600)
    const [end, below] = [await boxOf(button(talk, '撤回', 'Take back')), await boxOf(field)]
    if (end.y + end.height > below.y) throw new Error('the new card is not scrolled into view')
    if ((await talk.getByText('small text larger').count()) !== 1) throw new Error('the request is said twice')
    if (await page.locator('[data-slot="toast"]').count()) throw new Error('the agent’s own change is announced as a surprise')
    await shot('10-unlocked')
  })

  await check('three versions stand side by side, and one becomes the poster and can be taken back', async () => {
    const before = onDisk()
    await button(talk, '出三版', 'Three versions').click()
    const field = talk.getByRole('textbox')
    await field.fill('version')
    await field.press('Enter')
    const board = page.locator('.versions-board')
    await board.locator('.versions-board__version').nth(2).waitFor({ timeout: 15_000 })
    await page.waitForTimeout(2500)
    await shot('12-versions-at-work')
    const loops = () => page.evaluate(() => document.getAnimations().filter((one) => one.playState === 'running' && one.effect?.getTiming().iterations === Infinity).length)
    if ((await loops()) !== 1) throw new Error(`${await loops()} things move without end while the agent works, not one`)
    if ((await page.evaluate(() => document.getAnimations().filter((one) => one.playState === 'running' && one.effect?.getTiming().iterations === Infinity).map((one) => (one as CSSAnimation).animationName)))[0] !== 'board-light') throw new Error('the light does not go over the pictures')
    for (const way of [/放开演|Played out/, /换构图|Another layout/, /换配色|Other colours/]) await board.getByText(way).waitFor({ timeout: 100 })
    await button(board, '回到海报', 'Back to the poster').click()
    await page.waitForTimeout(100)
    if ((await loops()) !== 1) throw new Error('with the pictures put away the words do not show that the agent works')
    await button(talk, '并排看三版', 'Three versions side by side').click()
    await page.emulateMedia({ reducedMotion: 'reduce' })
    if (await loops()) throw new Error('something moves without end though less motion is asked for')
    await page.emulateMedia({ reducedMotion: null })
    await button(board, '用第 3 版', 'Use version 3').waitFor({ timeout: 60_000 })
    await button(board, '用第 1 版', 'Use version 1').waitFor({ timeout: 60_000 })
    await page.waitForTimeout(500)
    await shot('13-versions')
    if (await loops()) throw new Error('something still moves when the agent is done')
    const tops = await board.locator('.page-thumb').evaluateAll((all) => all.map((one) => one.getBoundingClientRect().top))
    if (tops.length !== 3 || new Set(tops.map(Math.round)).size !== 1) throw new Error('the versions are not side by side')
    if (JSON.stringify(onDisk()) !== JSON.stringify(before)) throw new Error('making versions changed the poster')
    await board.getByText('The line runs larger').waitFor()
    if (await talk.locator('.agent-row__versions').count()) throw new Error('the versions are shown twice')
    await page.locator('body').press('Delete')
    await page.waitForTimeout(300)
    if (JSON.stringify(onDisk()) !== JSON.stringify(before)) throw new Error('a key changed the poster under the versions')
    const second = button(board, '用第 2 版', 'Use version 2')
    await second.hover()
    await page.waitForTimeout(400)
    await shot('13-versions-hover')
    // The canvas gives room to the layers without a flash of the poster at another size.
    // As a string: tsx's names for functions are not known in the page.
    await page.evaluate(`(() => {
      const zoom = () => Math.round(document.querySelector('.layout-canvas__svg').getScreenCTM().a * 1000) / 1000
      window.zooms = []
      window.zoom = zoom
      // Told after the canvas is, in the same frame and before it is painted.
      new ResizeObserver(() => !document.querySelector('.layout-canvas__svg') || document.querySelector('.versions-board') || window.zooms.push(zoom())).observe(document.querySelector('.layout-canvas'))
    })()`)
    await second.click()
    await board.waitFor({ state: 'detached' })
    await page.waitForTimeout(800)
    const zooms = await page.evaluate<number[]>('[...new Set([...window.zooms, window.zoom()])]')
    if (zooms.length !== 1) throw new Error(`the poster changed size after it was chosen: ${zooms.join(', ')}`)
    if (JSON.stringify(onDisk().elements) !== JSON.stringify((JSON.parse(readFileSync(join(root, 'leap-v2.axis.json'), 'utf8')) as typeof start).elements)) throw new Error('the chosen version is not the poster')
    await shot('14-picked')
    await button(talk, '撤回', 'Take back').click()
    await page.waitForTimeout(800)
    if (JSON.stringify(onDisk().elements) !== JSON.stringify(before.elements)) throw new Error('the poster did not come back')
    // It was for that one request.
    if ((await button(talk, '出三版', 'Three versions').getAttribute('aria-pressed')) !== 'false') throw new Error('the next request would make three versions again')
  })

  await check('a version that fails is made again in its own place, while the others go on', async () => {
    await button(talk, '出三版', 'Three versions').click()
    const field = talk.getByRole('textbox')
    await field.fill('trouble')
    await field.press('Enter')
    const board = page.locator('.versions-board')
    const again = button(board, '再试第 2 版', 'Try version 2 again')
    await again.waitFor({ timeout: 15_000 })
    if ((await board.locator('[data-state="running"]').count()) !== 2) throw new Error('one that failed stopped the others')
    await shot('15-one-failed')
    await again.click()
    await page.waitForTimeout(300)
    if ((await board.locator('[data-state="running"]').count()) !== 3) throw new Error('it is not at work again beside the others')
    for (const number of [1, 2, 3]) await button(board, `用第 ${number} 版`, `Use version ${number}`).waitFor({ timeout: 60_000 })
    await talk.getByText(/三版做好了|Three versions are ready/).last().waitFor()
    await page.waitForTimeout(800)
    if (await page.locator('.agent-work').count()) throw new Error('the request does not end')
    await button(board, '回到海报', 'Back to the poster').click()
  })

  await check('what is set on the whole poster stands at its foot, clear of it', async () => {
    const foot = page.locator('.page-bar')
    const poster = await page.evaluate<{ bottom: number }>("(() => { const svg = document.querySelector('.layout-canvas__svg'); const at = svg.getScreenCTM(); return { bottom: 1350 * at.d + at.f } })()")
    const at = await boxOf(foot)
    if (at.y < poster.bottom || !within(at, await boxOf(page.locator('.layout-view')))) throw new Error('the bar lies over the poster or leaves the canvas')
    if (await page.locator('.context-bar').count()) throw new Error('the page has two bars')
    await shot('16-foot')
    await button(foot, '纸张', 'Paper').click()
    const papers = page.locator('.page-bar__panel')
    await papers.waitFor()
    await page.waitForTimeout(1500)
    await shot('17-foot-paper')
    await papers.getByRole('button', { name: /^(复印|Photocopy|Copier)/ }).first().click()
    await page.waitForTimeout(1000)
    if (!('paper' in onDisk())) throw new Error('the paper is not in the file')
    await page.keyboard.press('Escape')
    await papers.waitFor({ state: 'detached' })
    // The focus is back at the bar, which leaves the editor's keys alone.
    await page.keyboard.press('ControlOrMeta+z')
    await page.waitForTimeout(1000)
    if ('paper' in onDisk()) throw new Error('a key does not undo what the bar changed')
    await button(foot, '动画时间轴', 'Timeline').click()
    await page.locator('.page-timeline').waitFor()
    await shot('18-foot-timeline')
    await button(foot, '动画时间轴', 'Timeline').click()
    await page.locator('.page-timeline').waitFor({ state: 'detached' })
  })

  await check('the agent works on at a poster that is left, and what it did is there on the way back', async () => {
    await page.getByRole('button', { name: /^(画面|Pages)$/ }).click()
    const list = page.locator('.folder')
    const row = (name: string) => list.getByRole('link', { name: new RegExp(`^${name}`) })
    await row('second').click()
    await page.waitForFunction("document.querySelector('.folder [aria-current=page]')?.textContent.startsWith('second')")
    if (await talk.locator('.agent-answer').count()) throw new Error('the conversation about another poster is shown')
    const field = talk.getByRole('textbox')
    await field.fill('larger')
    await field.press('Enter')
    await page.locator('.page-bar').getByRole('button', { name: /停下，我来改|Stop, I'll do it/ }).waitFor()
    await page.waitForTimeout(600)
    await shot('19-foot-at-work')
    await row('leap').first().click()
    await talk.getByText(/3pm|trouble/).first().waitFor()
    if (!(await list.isVisible())) throw new Error('the list is gone after another poster is chosen')
    await row('second').getByText(/在改|Working/).waitFor({ timeout: 2000 })
    await shot('20-left')
    await row('second').getByText(/有新改动|Changed/).waitFor({ timeout: 30_000 })
    if (onDisk(second).elements[1].size !== 110) throw new Error('the change is not in the file of the poster that was left')
    if (await page.locator('.agent-marks').count()) throw new Error('the change is marked on another poster')
    await row('second').click()
    const card = talk.locator('.agent-row')
    await card.getByText(/60.*110/).waitFor({ timeout: 10_000 })
    await shot('21-back')
    await button(card, '撤回', 'Take back').click()
    await page.waitForTimeout(900)
    if (onDisk(second).elements[1].size !== 60) throw new Error('the change made meanwhile cannot be taken back')

    // Left and opened again before it is done.
    await field.fill('larger once more')
    await field.press('Enter')
    await page.locator('.agent-marks').waitFor()
    await row('leap').first().click()
    await page.locator('.agent-marks').waitFor({ state: 'detached' })
    await row('second').click()
    await page.locator('.agent-marks').waitFor({ timeout: 3000 })
    await talk.locator('.agent-row').getByText(/60.*110/).last().waitFor({ timeout: 30_000 })
    await page.waitForTimeout(500)
    if (onDisk(second).elements[1].size !== 110) throw new Error('the change is not in the file')

    await field.fill('small text larger')
    await field.press('Enter')
    await row('leap').first().click()
    await row('second').getByText(/等你答应|Waits for your yes/).waitFor({ timeout: 30_000 })
    await shot('22-asks')
  })

  await check('the first poster comes back though the choice between versions went on after it was left', async () => {
    const row = (name: string) => page.locator('.folder').getByRole('link', { name: new RegExp(`^${name}`) }).first()
    await row('leap').click()
    await talk.locator('.agent-panel__talk').getByText(/trouble/).waitFor()
    const before = onDisk()
    const board = page.locator('.versions-board')
    const open = () => button(talk, '并排看三版', 'Three versions side by side').last().click()
    await open()
    await button(board, '用第 1 版', 'Use version 1').click()
    await page.waitForTimeout(1000)
    const field = talk.getByRole('textbox')
    await field.fill('not sent yet')
    await row('second').click()
    await page.waitForFunction("document.querySelector('.folder [aria-current=page]')?.textContent.startsWith('second')")
    await row('leap').click()
    await talk.locator('.agent-panel__talk').getByText(/trouble/).waitFor()
    if ((await field.inputValue()) !== 'not sent yet') throw new Error('what was typed is lost')
    await field.fill('')
    await open()
    await button(board, '用第 3 版', 'Use version 3').click()
    await page.waitForTimeout(1000)
    if (JSON.stringify(onDisk().elements) === JSON.stringify(before.elements)) throw new Error('the version is not the poster')
    await button(talk, '撤回', 'Take back').last().click()
    await page.waitForTimeout(1000)
    if (JSON.stringify(onDisk().elements) !== JSON.stringify(before.elements)) throw new Error('taking back gives another version and not the poster as it was')
  })

  await check('of many posters at once a few are worked on, and the others after them', async () => {
    const row = (name: string) => page.locator('.folder').getByRole('link', { name: new RegExp(`^${name}`) }).first()
    let [out, most, all] = [0, 0, 0]
    const agent = (request: { url: () => string; method: () => string }) => request.method() === 'POST' && request.url().includes('/__axis/agent')
    // The news of an end may come after that of the next: counted a moment later.
    page.on('request', (request) => agent(request) && ((out += 1), (all += 1), setTimeout(() => (most = Math.max(most, out)), 200)))
    page.on('requestfinished', (request) => agent(request) && (out -= 1))
    for (const name of ['v1', 'v2', 'v3', 'v4', 'v5']) {
      await row(name).click()
      await page.waitForFunction(`document.querySelector('.folder [aria-current=page]')?.textContent.startsWith('${name}')`)
      await page.waitForFunction("!document.querySelector('.agent-panel .agent-answer')")
      await talk.getByRole('textbox').fill('larger')
      await talk.getByRole('textbox').press('Enter')
      await talk.locator('.agent-answer').waitFor()
    }
    await shot('23-many')
    const working = page.locator('.folder [data-state="working"]')
    if ((await working.count()) < 2) throw new Error('the list does not say which are worked on')
    const lights = await working.locator('.folder-poster__note').evaluateAll((notes) => notes.map((note) => note.getAnimations().map((light) => light.playState === 'running' && light.startTime)))
    if (lights.some((light) => light.length !== 1 || light[0] !== 0)) throw new Error(`the light does not go over them together: ${JSON.stringify(lights)}`)
    await page.waitForFunction("!document.querySelector('.folder [data-state=working]')", undefined, { timeout: 60_000 })
    if (all !== 5 || most > 3) throw new Error(`${all} requests, ${most} at once`)
    await row('leap').click()
    await talk.locator('.agent-panel__talk').getByText(/trouble/).waitFor()
  })

  await check('a used-up limit says when it ends', async () => {
    const field = talk.getByRole('textbox')
    await field.fill('limit')
    await field.press('Enter')
    await talk.getByText(/3pm/).waitFor({ timeout: 30_000 })
    await shot('11-limit')
  })

  if (errors.length) throw new Error(errors.join('\n'))
} finally {
  await browser.close()
  await server.close()
  rmSync(root, { recursive: true, force: true })
}
process.exit(0)
