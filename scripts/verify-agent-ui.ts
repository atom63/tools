import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, type Locator, type Page } from 'playwright'
import { createServer } from 'vite'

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
const onDisk = () => JSON.parse(readFileSync(file, 'utf8')) as typeof start

// Makes the line larger, slowly enough to be watched, in the pieces Claude Code streams an Edit in.
const standIn = join(root, 'claude.mjs')
writeFileSync(
  standIn,
  `#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs'
for await (const _ of process.stdin);
const say = (value) => console.log(JSON.stringify(value))
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const event = (value) => say({ type: 'stream_event', event: { index: 0, ...value } })
const [before, after] = ['"size": 60', '"size": 110']
event({ type: 'message_start' })
event({ type: 'content_block_start', content_block: { type: 'tool_use', name: 'Edit' } })
event({ type: 'content_block_delta', delta: { type: 'input_json_delta', partial_json: '{"old_string":' + JSON.stringify(before) + ',' } })
await wait(1500)
event({ type: 'content_block_delta', delta: { type: 'input_json_delta', partial_json: '"new_string":' + JSON.stringify(after) + '}' } })
event({ type: 'content_block_stop' })
await wait(200)
writeFileSync('page.axis.json', readFileSync('page.axis.json', 'utf8').replace(before, after))
await wait(1500)
say({ type: 'assistant', message: { content: [{ type: 'text', text: 'The line is larger.' }] } })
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
const within = (inner: { x: number; y: number; width: number; height: number }, outer: { x: number; y: number; width: number; height: number }) =>
  inner.x >= outer.x - 1 && inner.y >= outer.y - 1 && inner.x + inner.width <= outer.x + outer.width + 1 && inner.y + inner.height <= outer.y + outer.height + 1

try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.getByText('leap', { exact: true }).first().click({ timeout: 30_000 })
  await page.locator('.layout-canvas__art [data-element="title"]').waitFor({ timeout: 30_000 })

  await check('the bar stands at each chosen element, whole within the canvas', async () => {
    for (const id of ['title', 'line']) {
      await press(id)
      await bar.waitFor()
      if (!within(await boxOf(bar), await boxOf(page.locator('.layout-canvas')))) throw new Error(`the bar at ${id} leaves the canvas`)
      await shot(`1-bar-${id}`)
    }
    if (!(await talk.isVisible())) throw new Error('the conversation gave way')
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
    await shot('3-pinned')
    await button(column, '关闭', 'Close').click()
  })

  await check('what is locked offers its lock alone, and unlocking gives the rest back', async () => {
    await press('line')
    await button(bar, '锁定', 'Lock').click()
    await button(bar, '解锁', 'Unlock').waitFor()
    if (await button(bar, '让 agent 改', 'Ask the agent').count()) throw new Error('the agent is offered for a locked element')
    await shot('4-locked')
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

  if (errors.length) throw new Error(errors.join('\n'))
} finally {
  await browser.close()
  await server.close()
  rmSync(root, { recursive: true, force: true })
}
process.exit(0)
