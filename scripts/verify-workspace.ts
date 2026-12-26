import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, type Page } from 'playwright'
import { createServer } from 'vite'
import { typeOnRoles } from './typeRoles'
import { selectOption } from './selectOption'
import { tools } from '../src/tools'
import { defaultRatio, RATIO_SIZES, toolRatios } from '../src/tools/ratios'
import { loadConfig, renderSvg } from '../cli/load'

/*
 * The local workspace in a browser: the studio served on a temp folder of configurations, as
 * `npm run studio -- <folder>` serves it. Run with `npm run verify:workspace`; throws on the first failure.
 */

const root = mkdtempSync(join(tmpdir(), 'axis-studio-'))
const config = (value: Record<string, unknown>) => `${JSON.stringify({ format: 'axis/1', ...value }, null, 2)}\n`
const write = (path: string, value: Record<string, unknown> | string) => writeFileSync(join(root, path), typeof value === 'string' ? value : config(value))
mkdirSync(join(root, '作品'))
copyFileSync('public/samples/table-lamp.jpg', join(root, 'lamp.jpg'))
write('lamp.axis.json', { tool: 'contour', seed: 7, inputs: { subject: { file: 'lamp.jpg' } } })
write('作品/台灯 3.axis.json', { tool: 'image-stretch', preset: 'chair' })
write('broken.axis.json', '{')
write('ghost.axis.json', { tool: 'contour', inputs: { subject: { file: 'gone.jpg' } } })
write('sign.axis.json', { tool: 'sign-wall', preset: 'lamp-split' })
const age = (path: string, seconds: number) => {
  const when = new Date(Date.now() - seconds * 1000)
  utimesSync(join(root, path), when, when)
}
age('lamp.axis.json', 50)
age('作品/台灯 3.axis.json', 40)
age('broken.axis.json', 30)
age('ghost.axis.json', 20)

process.env.AXIS_WORKSPACE = root
const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
await server.listen()
const url = server.resolvedUrls?.local[0]
if (!url) throw new Error('Unable to start the workspace verification server')

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || process.env.PW_CHROMIUM || undefined })
const page: Page = await (await browser.newContext({ locale: 'en-US', viewport: { width: 1440, height: 980 } })).newPage()
const errors: string[] = []
page.on('pageerror', (error) => errors.push(error.message))

const list = () => page.getByRole('list', { name: 'Configurations' })
const tile = (name: string) => list().getByRole('listitem').filter({ has: page.getByText(name, { exact: true }) })
const names = () => list().getByRole('listitem').locator('.workspace-tile__name').allTextContents()

async function check(name: string, body: () => Promise<void>) {
  await body()
  await typeOnRoles(page, name)
  console.log(`ok ${name}`)
}

try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })

  await check('home lists the folder newest first', async () => {
    await list().waitFor({ timeout: 30_000 })
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="Configurations"] li').length === 5)
    const listed = await names()
    if (listed.join('|') !== ['sign', 'ghost', 'broken', '台灯 3', 'lamp'].join('|')) throw new Error(`home order: ${listed.join(', ')}`)
  })

  await check('thumbnails render; broken and missing-photo files say so', async () => {
    for (const name of ['sign', 'ghost', '台灯 3', 'lamp']) {
      await tile(name).locator('img').first().waitFor({ timeout: 30_000 })
      await page.waitForFunction((label) => {
        const item = [...document.querySelectorAll('[aria-label="Configurations"] li')].find((li) => li.querySelector('.workspace-tile__name')?.textContent === label)
        const image = item?.querySelector('img')
        return !!image && image.complete && image.naturalWidth > 0
      }, name, { timeout: 30_000 })
    }
    await tile('broken').getByText('Cannot open').waitFor()
    await tile('ghost').getByText('Photo missing').waitFor({ timeout: 30_000 })
  })

  await check('each version gets its own verdict, a no its reasons; the filter keeps what is judged under it', async () => {
    const stored = (name: string) => {
      const file = join(root, '.axis', `${name}.verdict.json`)
      return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as { verdict: string; reasons?: string[] }) : undefined
    }
    const until = async (what: string, test: () => boolean) => {
      for (let i = 0; i < 50 && !test(); i += 1) await page.waitForTimeout(100)
      if (!test()) throw new Error(`not so after 5 s: ${what}`)
    }
    const press = (name: string, button: string) => tile(name).getByRole('button', { name: button, exact: true }).click()
    if (await tile('broken').getByRole('button').count()) throw new Error('a file that cannot open can be judged')
    await page.getByRole('button', { name: 'Not judged 4' }).click()
    await press('sign', 'Yes')
    await press('lamp', 'No')
    await press('lamp', 'Picture')
    await press('lamp', 'Paper')
    await until('both verdicts are stored', () => stored('sign')?.verdict === 'yes' && stored('lamp')?.reasons?.join() === 'picture,paper')
    await page.getByRole('button', { name: 'Yes 1' }).click()
    if ((await names()).join() !== 'sign') throw new Error(`the yes filter shows ${(await names()).join()}`)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await tile('lamp').getByRole('button', { name: 'Paper', exact: true, pressed: true }).waitFor({ timeout: 30_000 })
    await press('lamp', 'No')
    await until('a no pressed again is taken back', () => !stored('lamp'))
    await press('sign', 'Yes')
    await until('a yes pressed again is taken back', () => !stored('sign'))
    await page.getByRole('button', { name: 'Not judged 4' }).waitFor()
  })

  await check('every file is marked changed until opened; a rewrite marks it again', async () => {
    for (const name of await names()) if ((await tile(name).getAttribute('data-changed')) === null) throw new Error(`${name} should be marked changed on a first visit`)
    await tile('lamp').getByRole('link').click()
    await page.waitForURL(/#\/work\?path=lamp\.axis\.json/)
    await page.goBack()
    await list().waitFor()
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="Configurations"] li').length === 5)
    if ((await tile('lamp').getAttribute('data-changed')) !== null) throw new Error('lamp should not be marked once opened')
    write('lamp.axis.json', { tool: 'contour', seed: 8, inputs: { subject: { file: 'lamp.jpg' } } })
    await page.waitForFunction(() => {
      const item = [...document.querySelectorAll('[aria-label="Configurations"] li')].find((li) => li.querySelector('.workspace-tile__name')?.textContent === 'lamp')
      return item?.hasAttribute('data-changed')
    }, undefined, { timeout: 5000 })
  })

  await check('a new file appears and a deleted one leaves, without a reload', async () => {
    write('new.axis.json', { tool: 'contour' })
    await tile('new').waitFor({ timeout: 5000 })
    rmSync(join(root, 'new.axis.json'))
    await tile('new').waitFor({ state: 'detached', timeout: 5000 })
  })

  await check('versions of one page stand together, in the order they came from each other', async () => {
    const files = ['leap-v2-v1', 'leap-v10', 'leap-v2', 'leap'].map((name) => `${name}.axis.json`)
    for (const file of files) write(file, { tool: 'contour' })
    const group = page.getByRole('list', { name: 'leap', exact: true })
    await group.getByRole('listitem').nth(3).waitFor({ timeout: 5000 })
    const shown = await group.locator('.workspace-tile__name').allTextContents()
    if (shown.join() !== 'leap,v2,v2 › v1,v10') throw new Error(`the group shows ${shown.join()}`)
    if ((await names()).length !== 5) throw new Error('the others are not in a list of their own')
    for (const file of files) rmSync(join(root, file))
    await group.waitFor({ state: 'detached', timeout: 5000 })
  })

  await check('the Tools link opens the tool index', async () => {
    await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Tools' }).click()
    await page.waitForURL(/#\/tools-index/)
    await page.waitForSelector('.home__tools .home-tile__link', { timeout: 15_000 })
    const rows = await page.locator('.home__tools .home-tile__link').count()
    if (rows !== 26) throw new Error(`tool index should list 26 tools, got ${rows}`)
    const hrefs = await page.locator('.home__tools .home-tile__link').evaluateAll((links) => links.map((link) => link.getAttribute('href') ?? ''))
    if (!hrefs.every((href) => href.startsWith('#/tools/'))) throw new Error(`in a workspace a tool opens its own page, got ${hrefs}`)
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await list().waitFor()
  })

  const onDisk = () => JSON.parse(readFileSync(join(root, 'lamp.axis.json'), 'utf8')) as Record<string, unknown>
  const seedField = page.locator('.seed-bar__field input')
  const setSeedField = async (value: number) => {
    // The field puts the caret at the end on focus, so select its text from the keyboard.
    await seedField.focus()
    await seedField.press('ControlOrMeta+a')
    await seedField.pressSequentially(String(value))
    await seedField.press('Enter')
    await page.waitForFunction((seed) => (document.querySelector('.seed-bar__field input') as HTMLInputElement | null)?.value === seed, String(value), { timeout: 2000 })
  }
  const until = async (what: string, test: () => boolean, ms = 2000) => {
    const end = Date.now() + ms
    while (Date.now() < end) {
      if (test()) return
      await page.waitForTimeout(100)
    }
    throw new Error(`within ${ms} ms: ${what}`)
  }
  const reloadedToasts = () => page.getByText(/changed on disk; reloaded\./).count()

  await check('opening a configuration shows it and writes nothing', async () => {
    write('lamp.axis.json', { tool: 'contour', seed: 7, inputs: { subject: { file: 'lamp.jpg' } } })
    const before = readFileSync(join(root, 'lamp.axis.json'), 'utf8')
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await tile('lamp').getByRole('link').click()
    await page.waitForURL(/#\/work\?path=lamp\.axis\.json/)
    await page.locator('.poster-frame img').first().waitFor({ timeout: 30_000 })
    await page.waitForFunction(() => (document.querySelector('.seed-bar__field input') as HTMLInputElement | null)?.value === '7', undefined, { timeout: 20_000 })
    await page.locator('.workspace-crumb').getByText('lamp', { exact: true }).waitFor()
    if (await page.locator('.tool-crumb').count()) throw new Error('the tool picker should be gone while editing a file')
    await page.waitForTimeout(2000)
    if (readFileSync(join(root, 'lamp.axis.json'), 'utf8') !== before) throw new Error('opening lamp rewrote it')
  })

  await check('a missing photo keeps its reference when the file is saved', async () => {
    await page.goto(`${url}#/work?path=ghost.axis.json`, { waitUntil: 'domcontentloaded' })
    await page.getByText('Photo missing').first().waitFor({ timeout: 30_000 })
    await page.locator('.poster-frame img').first().waitFor({ timeout: 30_000 })
    await setSeedField(8)
    const ghost = () => JSON.parse(readFileSync(join(root, 'ghost.axis.json'), 'utf8')) as { seed?: number; inputs?: { subject?: unknown } }
    await until('ghost saved with seed 8', () => ghost().seed === 8)
    if (JSON.stringify(ghost().inputs?.subject) !== JSON.stringify({ file: 'gone.jpg' })) throw new Error(`ghost lost its photo: ${JSON.stringify(ghost().inputs)}`)
  })

  await check('a slider change saves the sparse configuration in key order', async () => {
    await page.goto(`${url}#/work?path=lamp.axis.json`, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => (document.querySelector('.seed-bar__field input') as HTMLInputElement | null)?.value === '7', undefined, { timeout: 20_000 })
    const levels = page.getByRole('slider', { name: /^Levels/ })
    await levels.focus()
    await levels.press('End')
    await until('levels saved at 48', () => (onDisk().parameters as Record<string, unknown> | undefined)?.['contour.levels'] === 48)
    const saved = onDisk()
    if (JSON.stringify(saved.inputs) !== JSON.stringify({ subject: { file: 'lamp.jpg' } })) throw new Error(`lamp's photo changed: ${JSON.stringify(saved.inputs)}`)
    if (Object.keys(saved).join(',') !== 'format,tool,seed,inputs,parameters') throw new Error(`key order: ${Object.keys(saved).join(',')}`)
  })

  await check('a change on disk reloads the editor once, without an echo', async () => {
    const shown = await reloadedToasts()
    write('lamp.axis.json', { tool: 'contour', seed: 12, inputs: { subject: { file: 'lamp.jpg' } } })
    await page.waitForFunction(() => (document.querySelector('.seed-bar__field input') as HTMLInputElement | null)?.value === '12', undefined, { timeout: 2000 })
    await page.waitForTimeout(500)
    if ((await reloadedToasts()) !== shown + 1) throw new Error(`expected one reload toast, got ${(await reloadedToasts()) - shown}`)
    await page.waitForTimeout(2000)
    if (onDisk().seed !== 12) throw new Error(`the editor wrote over the disk: seed ${String(onDisk().seed)}`)
  })

  await check('the disk wins over a save still pending', async () => {
    const levels = page.getByRole('slider', { name: /^Levels/ })
    await levels.focus()
    await levels.press('Home')
    write('lamp.axis.json', { tool: 'contour', seed: 13, inputs: { subject: { file: 'lamp.jpg' } } })
    await page.waitForTimeout(2000)
    if (onDisk().seed !== 13) throw new Error(`a pending save overwrote the agent: seed ${String(onDisk().seed)}`)
    if ((await seedField.inputValue()) !== '13') throw new Error(`the editor shows seed ${await seedField.inputValue()}, not 13`)
  })

  await check('a nested file with spaces and Chinese opens and saves', async () => {
    await page.goto(`${url}#/work?path=${encodeURIComponent('作品/台灯 3.axis.json')}`, { waitUntil: 'domcontentloaded' })
    await page.locator('.poster-frame img').first().waitFor({ timeout: 30_000 })
    await page.locator('.workspace-crumb').getByText('台灯 3', { exact: true }).waitFor()
    await setSeedField(5)
    await until('台灯 3 saved with seed 5', () => (JSON.parse(readFileSync(join(root, '作品', '台灯 3.axis.json'), 'utf8')) as { seed?: number }).seed === 5)
  })

  const downloads: string[] = []
  page.on('download', (download) => downloads.push(download.suggestedFilename()))
  const pngWidth = (file: string) => readFileSync(file).readUInt32BE(16)
  const exportStill = async () => {
    await page.locator('.tool-export__trigger').click()
    await page.getByRole('button', { name: 'Save to out/' }).click()
  }

  await check('an uploaded photo is stored in the folder and named by the file', async () => {
    await page.goto(`${url}#/work?path=lamp.axis.json`, { waitUntil: 'domcontentloaded' })
    await page.locator('.poster-frame img').first().waitFor({ timeout: 30_000 })
    await page.waitForFunction(() => (document.querySelector('.seed-bar__field input') as HTMLInputElement | null)?.value === '13', undefined, { timeout: 20_000 })
    await page.locator('#tool-input-subject').setInputFiles('public/samples/chair.jpg')
    await until('lamp saved with chair.jpg', () => JSON.stringify((onDisk().inputs as Record<string, unknown> | undefined)?.subject) === JSON.stringify({ file: 'chair.jpg' }), 10_000)
    if (!existsSync(join(root, 'chair.jpg'))) throw new Error('chair.jpg was not written into the folder')
    await page.locator('#tool-input-subject').setInputFiles('public/samples/chair.jpg')
    await page.waitForTimeout(1500)
    if (existsSync(join(root, 'chair-2.jpg'))) throw new Error('the same photo uploaded twice made chair-2.jpg')
  })

  await check('a still export lands in out/ beside the file, with no JSON', async () => {
    await exportStill()
    await until('out/lamp.png and out/lamp.svg', () => existsSync(join(root, 'out', 'lamp.png')) && existsSync(join(root, 'out', 'lamp.svg')), 20_000)
    if (pngWidth(join(root, 'out', 'lamp.png')) !== 3200) throw new Error(`out/lamp.png is ${pngWidth(join(root, 'out', 'lamp.png'))} px wide, not 1600 × 2`)
    await page.getByText(/Saved out\/lamp\.png/).first().waitFor({ timeout: 5000 })
    if (downloads.length) throw new Error(`the export downloaded ${downloads.join(', ')}`)
    await page.keyboard.press('Escape')
    await page.goto(`${url}#/work?path=${encodeURIComponent('作品/台灯 3.axis.json')}`, { waitUntil: 'domcontentloaded' })
    await page.locator('.poster-frame img').first().waitFor({ timeout: 30_000 })
    await page.locator('.workspace-crumb').getByText('台灯 3', { exact: true }).waitFor()
    await page.waitForTimeout(500)
    await exportStill()
    await until('作品/out/台灯 3.png', () => existsSync(join(root, '作品', 'out', '台灯 3.png')), 20_000)
  })

  await check('a still export that cannot be written says so', async () => {
    // A file named out/ where the folder should be: the export cannot be written.
    mkdirSync(join(root, 'blocked'))
    write('blocked/stuck.axis.json', { tool: 'contour', seed: 7 })
    writeFileSync(join(root, 'blocked', 'out'), 'not a folder')
    await page.goto(`${url}#/work?path=${encodeURIComponent('blocked/stuck.axis.json')}`, { waitUntil: 'domcontentloaded' })
    await page.locator('.poster-frame img').first().waitFor({ timeout: 30_000 })
    await page.waitForTimeout(500)
    await exportStill()
    await page.getByText(/Could not export stuck/).first().waitFor({ timeout: 15_000 })
    await page.keyboard.press('Escape')
  })

  const stageSrc = () => page.locator('.poster-frame img').first().getAttribute('src')
  const readJson = (path: string) => JSON.parse(readFileSync(join(root, path), 'utf8')) as { inputs?: Record<string, unknown> }

  await check('another configuration can be the input, and the file names it', async () => {
    await page.goto(`${url}#/work?path=sign.axis.json`, { waitUntil: 'domcontentloaded' })
    await page.locator('.poster-frame img').first().waitFor({ timeout: 30_000 })
    await page.waitForTimeout(1000)
    const before = await stageSrc()
    await page.getByText('From a configuration').first().waitFor()
    await selectOption(page, 'workspace-from-subject', 'lamp.axis.json')
    await until('sign takes lamp as input', () => JSON.stringify(readJson('sign.axis.json').inputs?.subject) === JSON.stringify({ from: 'lamp.axis.json' }), 10_000)
    await page.waitForFunction((old) => document.querySelector('.poster-frame img')?.getAttribute('src') !== old, before, { timeout: 15_000 })
  })

  await check('an upstream change re-renders the input without rewriting the file', async () => {
    await page.waitForTimeout(1500)
    const before = await stageSrc()
    const text = readFileSync(join(root, 'sign.axis.json'), 'utf8')
    write('lamp.axis.json', { tool: 'contour', seed: 20, inputs: { subject: { file: 'chair.jpg' } } })
    // The upstream renders again at full size before the input changes: slow on a CI runner.
    await page.waitForFunction((old) => document.querySelector('.poster-frame img')?.getAttribute('src') !== old, before, { timeout: 15_000 })
    await page.waitForTimeout(1500)
    if (readFileSync(join(root, 'sign.axis.json'), 'utf8') !== text) throw new Error('an upstream change rewrote sign.axis.json')
  })

  await check('a configuration that renders from this one is not offered (no cycles)', async () => {
    await page.goto(`${url}#/work?path=lamp.axis.json`, { waitUntil: 'domcontentloaded' })
    await page.locator('.poster-frame img').first().waitFor({ timeout: 30_000 })
    await page.locator('#workspace-from-subject').click()
    await page.locator("[role='option'][data-value='ghost.axis.json']:visible").waitFor()
    if (await page.locator("[role='option'][data-value='sign.axis.json']:visible").count()) throw new Error('lamp offers sign, which renders from lamp')
    if (await page.locator("[role='option'][data-value='lamp.axis.json']:visible").count()) throw new Error('lamp offers itself')
    await page.keyboard.press('Escape')
  })

  await check('a nested file names the input relative to itself', async () => {
    await page.goto(`${url}#/work?path=${encodeURIComponent('作品/台灯 3.axis.json')}`, { waitUntil: 'domcontentloaded' })
    await page.locator('.poster-frame img').first().waitFor({ timeout: 30_000 })
    await page.locator('.workspace-crumb').getByText('台灯 3', { exact: true }).waitFor()
    await page.waitForTimeout(500)
    await selectOption(page, 'workspace-from-subject', 'lamp.axis.json')
    await until('台灯 3 takes ../lamp.axis.json', () => JSON.stringify(readJson('作品/台灯 3.axis.json').inputs?.subject) === JSON.stringify({ from: '../lamp.axis.json' }), 10_000)
  })

  const fileSeed = (name: string) => existsSync(join(root, name)) ? (JSON.parse(readFileSync(join(root, name), 'utf8')) as { seed?: number }).seed ?? 1 : undefined
  const openFile = async (name: string, seed: number) => {
    await page.goto(`${url}#/work?path=${encodeURIComponent(name)}`, { waitUntil: 'domcontentloaded' })
    await page.locator('.poster-frame img').first().waitFor({ timeout: 30_000 })
    await page.waitForFunction((value) => (document.querySelector('.seed-bar__field input') as HTMLInputElement | null)?.value === value, String(seed), { timeout: 20_000 })
    await page.waitForTimeout(300)
  }

  await check('an agent write just before a save still wins', async () => {
    write('race.axis.json', { tool: 'contour', seed: 7 })
    await openFile('race.axis.json', 7)
    const levels = page.getByRole('slider', { name: /^Levels/ })
    await levels.focus()
    await levels.press('End')
    await page.waitForTimeout(560)
    write('race.axis.json', { tool: 'contour', seed: 30 })
    await page.waitForTimeout(2500)
    if (fileSeed('race.axis.json') !== 30) throw new Error(`the save overwrote the agent: seed ${String(fileSeed('race.axis.json'))}`)
    if ((await seedField.inputValue()) !== '30') throw new Error(`the editor shows ${await seedField.inputValue()}, not the agent's 30`)
  })

  await check('undoing a change before it saves writes nothing', async () => {
    write('undo.axis.json', { tool: 'contour', seed: 7 })
    const before = readFileSync(join(root, 'undo.axis.json'), 'utf8')
    await openFile('undo.axis.json', 7)
    await setSeedField(8)
    await setSeedField(7)
    await page.waitForTimeout(2000)
    if (readFileSync(join(root, 'undo.axis.json'), 'utf8') !== before) throw new Error(`an undone change was saved: seed ${String(fileSeed('undo.axis.json'))}`)
  })

  await check('after a reload that changes nothing on screen, the next change still saves', async () => {
    write('fmt.axis.json', { tool: 'contour', seed: 7 })
    await openFile('fmt.axis.json', 7)
    writeFileSync(join(root, 'fmt.axis.json'), JSON.stringify({ format: 'axis/1', tool: 'contour', seed: 7 }))
    await page.waitForTimeout(1500)
    await setSeedField(9)
    await until('fmt saved with seed 9', () => fileSeed('fmt.axis.json') === 9)
  })

  await check('leaving the editor saves the last change', async () => {
    write('leave.axis.json', { tool: 'contour', seed: 7 })
    await openFile('leave.axis.json', 7)
    await setSeedField(11)
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await until('leave saved with seed 11', () => fileSeed('leave.axis.json') === 11)
  })

  await check('search offers no other tool while a file is open', async () => {
    write('palette.axis.json', { tool: 'contour', seed: 7 })
    await openFile('palette.axis.json', 7)
    await page.keyboard.press('ControlOrMeta+k')
    const palette = page.getByRole('dialog')
    await palette.waitFor()
    await palette.getByRole('combobox').fill('Sign Wall')
    await page.waitForTimeout(300)
    if (await palette.getByText('Sign Wall', { exact: true }).count()) throw new Error('search offers Sign Wall while contour file is open')
    await page.keyboard.press('Escape')
  })

  await check('a file deleted while open is not written again', async () => {
    write('doomed.axis.json', { tool: 'contour', seed: 7 })
    await openFile('doomed.axis.json', 7)
    rmSync(join(root, 'doomed.axis.json'))
    await page.getByText(/doomed was deleted on disk/).first().waitFor({ timeout: 3000 })
    await setSeedField(9).catch(() => undefined)
    await page.waitForTimeout(1500)
    if (existsSync(join(root, 'doomed.axis.json'))) throw new Error('the editor recreated doomed.axis.json')
  })

  await check('a file that cannot open shows why instead of an editor', async () => {
    await page.goto(`${url}#/work?path=broken.axis.json`, { waitUntil: 'domcontentloaded' })
    await page.locator('.workspace-open-error').getByText(/Cannot open broken/).waitFor({ timeout: 15_000 })
    if (await page.locator('.poster-frame').count()) throw new Error('a broken file still shows an editor')
    if (await page.locator('.workspace-crumb__tool').count()) throw new Error('the crumb shows an empty tool name')
  })

  await check('separation saved', async () => {
    write('saved.axis.json', { tool: 'contour' })
    await openFile('saved.axis.json', 1)
    const saved = () => JSON.parse(readFileSync(join(root, 'saved.axis.json'), 'utf8')) as Record<string, unknown>
    await page.getByRole('switch', { name: 'Spot separation' }).click()
    await until('saved has output.separation', () => JSON.stringify(saved().output) === JSON.stringify({ separation: {} }))
    await page.getByRole('switch', { name: 'Spot separation' }).click()
    await until('saved lost output.separation', () => saved().output === undefined)
    rmSync(join(root, 'saved.axis.json'))
  })

  await check('separation keeps other output keys', async () => {
    write('keep.axis.json', { tool: 'contour', output: { png: { scale: 4 }, video: { format: 'mp4' } } })
    await openFile('keep.axis.json', 1)
    const kept = () => JSON.parse(readFileSync(join(root, 'keep.axis.json'), 'utf8')).output as Record<string, unknown>
    await page.getByRole('switch', { name: 'Spot separation' }).click()
    await until('keep has output.separation', () => kept().separation !== undefined)
    await page.getByRole('switch', { name: 'Spot separation' }).click()
    await until('keep lost output.separation', () => kept().separation === undefined)
    if (JSON.stringify(kept()) !== JSON.stringify({ png: { scale: 4 }, video: { format: 'mp4' } })) throw new Error(`keep's output changed: ${JSON.stringify(kept())}`)
    rmSync(join(root, 'keep.axis.json'))
  })

  await check('separation paper reads any hex case', async () => {
    write('paper.axis.json', { tool: 'contour', output: { separation: { paper: '#f2eee3' } } })
    await openFile('paper.axis.json', 1)
    const shown = await page.locator('#separation-paper').textContent()
    if (!shown?.includes('Natural')) throw new Error(`paper #f2eee3 shows ${shown}`)
    rmSync(join(root, 'paper.axis.json'))
  })

  await check('separation export', async () => {
    write('spot.axis.json', { tool: 'contour', output: { separation: { inks: { ink: 'blue' } } } })
    const before = readFileSync(join(root, 'spot.axis.json'), 'utf8')
    await openFile('spot.axis.json', 1)
    await exportStill()
    await until('out/spot.png and out/spot.plate-ink.png', () => existsSync(join(root, 'out', 'spot.png')) && existsSync(join(root, 'out', 'spot.plate-ink.png')), 30_000)
    await page.getByText(/Saved out\/spot\.png/).first().waitFor({ timeout: 10_000 })
    await page.keyboard.press('Escape')
    if (readFileSync(join(root, 'spot.axis.json'), 'utf8') !== before) throw new Error('opening spot rewrote it')
  })

  await check('studio and CLI agree', async () => {
    const cliOut = join(root, 'cli')
    execFileSync(process.execPath, ['bin/axis.mjs', 'render', join(root, 'spot.axis.json'), '--png', '--out', cliOut], { stdio: 'pipe' })
    const studioFiles = readdirSync(join(root, 'out')).filter((name) => name.startsWith('spot.') && name.endsWith('.png')).sort()
    const cliFiles = readdirSync(cliOut).sort()
    if (studioFiles.join('|') !== cliFiles.join('|')) throw new Error(`studio wrote ${studioFiles.join(', ')}, CLI ${cliFiles.join(', ')}`)
    /** SHA-256 of a PNG's decoded RGBA pixels, in the page. */
    const pixelHash = (file: string) =>
      page.evaluate(async (base64) => {
        const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'image/png' }))
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
        const context = canvas.getContext('2d')!
        context.drawImage(bitmap, 0, 0)
        const digest = await crypto.subtle.digest('SHA-256', context.getImageData(0, 0, bitmap.width, bitmap.height).data)
        return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
      }, readFileSync(file).toString('base64'))
    for (const name of studioFiles) {
      if ((await pixelHash(join(root, 'out', name))) !== (await pixelHash(join(cliOut, name)))) throw new Error(`${name}: studio and CLI pixels differ`)
    }
    rmSync(join(root, 'spot.axis.json'))
  })

  // Canvas ratios: a file names its canvas; home, stage, saves and exports keep it.
  const T = tools.find((item) => toolRatios(item).length > 1)
  if (!T) throw new Error('no procedure offers a second ratio yet (Task 6)')
  const r = toolRatios(T).find((ratio) => ratio !== defaultRatio(T))!
  const size = RATIO_SIZES[r]
  const chainTool = tools.find((item) => item.id !== T.id && defaultRatio(item) === '4:5' && item.inputs.some((input) => input.kind === 'image'))!
  const chainInput = chainTool.inputs.find((input) => input.kind === 'image')!.id
  const wide = () => JSON.parse(readFileSync(join(root, 'wide.axis.json'), 'utf8')) as Record<string, unknown>
  const fieldReads = (ratio: string) =>
    page.waitForFunction((label) => document.querySelector('#output-ratio')?.textContent?.startsWith(label), `${ratio} ·`, { timeout: 20_000 })

  await check("a configuration's ratio shows on home and on stage", async () => {
    write('wide.axis.json', { tool: T.id, canvas: size })
    write('chain.axis.json', { tool: chainTool.id, inputs: { [chainInput]: { from: 'wide.axis.json' } } })
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await list().waitFor()
    await tile('wide').locator('img').first().waitFor({ timeout: 30_000 })
    const aspect = await tile('wide').locator('img').first().evaluate((img: HTMLImageElement) => img.decode().then(() => img.naturalWidth / img.naturalHeight))
    if (Math.abs(aspect / (size.width / size.height) - 1) > 0.01) throw new Error(`wide thumbnail aspect ${aspect.toFixed(3)}, expected ${(size.width / size.height).toFixed(3)}`)
    const before = readFileSync(join(root, 'wide.axis.json'), 'utf8')
    await openFile('wide.axis.json', 1)
    await fieldReads(r)
    await page.waitForFunction(([w, h]) => {
      const img = document.querySelector<HTMLImageElement>('.poster-frame img')
      return Boolean(img && img.complete && img.naturalWidth === w && img.naturalHeight === h)
    }, [size.width, size.height], { timeout: 20_000 })
    await page.waitForTimeout(2000)
    if (readFileSync(join(root, 'wide.axis.json'), 'utf8') !== before) throw new Error('opening wide rewrote it')
  })

  await check('a save keeps the canvas', async () => {
    await setSeedField(5)
    await until('wide saved with seed 5', () => wide().seed === 5, 5000)
    if (JSON.stringify(wide().canvas) !== JSON.stringify(size)) throw new Error(`wide lost its canvas: ${JSON.stringify(wide())}`)
    await selectOption(page, 'output-ratio', defaultRatio(T))
    await until('wide saved without canvas', () => !('canvas' in wide()), 5000)
    await selectOption(page, 'output-ratio', r)
    await until('wide saved with its canvas again', () => JSON.stringify(wide().canvas) === JSON.stringify(size), 5000)
  })

  await check('the studio draws what the CLI draws', async () => {
    await page.waitForTimeout(500)
    await exportStill()
    await until('out/wide.svg', () => existsSync(join(root, 'out', 'wide.svg')), 20_000)
    await page.keyboard.press('Escape')
    const loaded = await loadConfig(join(root, 'wide.axis.json'))
    if (readFileSync(join(root, 'out', 'wide.svg'), 'utf8') !== (await renderSvg(loaded.resolved, loaded.inputs))) throw new Error('the studio and the CLI drew wide differently')
  })

  await check('separation plates at the chosen ratio', async () => {
    // The export's success toast lies over the switch for a few seconds and takes the click.
    await page.locator('[data-sonner-toast]').first().waitFor({ state: 'detached', timeout: 15_000 }).catch(() => undefined)
    await page.getByRole('switch', { name: 'Spot separation' }).click()
    await until('wide saved with output.separation', () => (wide().output as Record<string, unknown> | undefined)?.separation !== undefined, 5000)
    await page.waitForTimeout(500)
    await exportStill()
    const plates = () => readdirSync(join(root, 'out')).filter((name) => name.startsWith('wide.plate-'))
    await until('out/wide.plate-*.png', () => plates().length > 0, 30_000)
    await page.getByText(/Saved out\/wide\.png/).first().waitFor({ timeout: 10_000 })
    await page.keyboard.press('Escape')
    for (const name of ['wide.png', ...plates()]) {
      const png = readFileSync(join(root, 'out', name))
      const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)]
      if (w % size.width !== 0 || w / size.width !== h / size.height) throw new Error(`${name} is ${w}×${h}, not a multiple of ${size.width}×${size.height}`)
    }
    await page.getByRole('switch', { name: 'Spot separation' }).click()
    await until('wide saved without output.separation', () => wide().output === undefined, 5000)
  })

  await check('a chain across ratios', async () => {
    await page.goto(`${url}#/work?path=chain.axis.json`, { waitUntil: 'domcontentloaded' })
    await page.locator('.poster-frame img').first().waitFor({ timeout: 30_000 })
    const line = await page.locator('[data-testid="preprocess-line"]').first().textContent({ timeout: 20_000 })
    const decoded = /→ (\d+)×(\d+)/.exec(line ?? '') ?? /(\d+)×(\d+)/.exec(line ?? '')
    const long = Math.max(size.width, size.height)
    const expected = [Math.round((size.width * 1800) / long), Math.round((size.height * 1800) / long)]
    if (!decoded || Math.abs(Number(decoded[1]) - expected[0]) > 1 || Math.abs(Number(decoded[2]) - expected[1]) > 1) throw new Error(`chain input decoded as ${line}, expected about ${expected.join('×')}`)
    rmSync(join(root, 'chain.axis.json'))
    rmSync(join(root, 'wide.axis.json'))
  })

  // A page (axis/2) opens in the layout editor and is edited in place.
  const poster = {
    format: 'axis/2',
    elements: [
      { id: 'lamp', tool: 'subject-mask', inputs: { subject: { file: 'lamp.jpg' } }, frame: { columns: [1, 12], rows: [4, 15] } },
      { id: 'title', text: 'LAMP', size: 200, frame: { columns: [1, 6], rows: [1, 2] } },
    ],
  }
  type Poster = { elements: { id: string; text?: string; size?: number; inputs?: Record<string, { file?: string }> }[] }
  const posterText = JSON.stringify(poster)
  const posterNow = () => readFileSync(join(root, 'poster.axis.json'), 'utf8')
  const elementNow = (id: string) => (JSON.parse(posterNow()) as Poster).elements.find((element) => element.id === id)

  await check('a page has its still on home and opens in the layout editor, which writes nothing', async () => {
    write('poster.axis.json', posterText)
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await tile('poster').locator('img').first().waitFor({ timeout: 30_000 })
    if (await tile('poster').getByText(/Photo missing|Cannot open/).count()) throw new Error('the still of the page says something is wrong')
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'workspace-home.png') })
    await tile('poster').getByRole('link').click()
    await page.locator('[data-element="lamp"] image').waitFor({ timeout: 30_000 })
    await page.locator('.page-name').getByText('poster', { exact: true }).waitFor()
    await page.waitForTimeout(1500)
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'workspace-page.png') })
    if (posterNow() !== posterText) throw new Error('opening the page rewrote it')
    if (existsSync(join(root, '.axis', 'poster.axis.json'))) throw new Error('opening the page kept an original')
  })

  await check("a change to a page is saved, its photo stays a file and the agent's version is kept", async () => {
    await page.locator('[data-element="title"]').first().click()
    await page.keyboard.press('ArrowDown')
    await until('the title moved on disk', () => posterNow() !== posterText, 5000)
    if (elementNow('lamp')?.inputs?.subject.file !== 'lamp.jpg') throw new Error(`the photo is named ${JSON.stringify(elementNow('lamp')?.inputs)}`)
    if (JSON.stringify(elementNow('lamp')) !== JSON.stringify(poster.elements[0])) throw new Error('an element nobody touched changed')
    if (readFileSync(join(root, '.axis', 'poster.axis.json'), 'utf8') !== posterText) throw new Error("the kept original is not the agent's file")
    if (await page.evaluate(() => Object.keys(localStorage).some((key) => key.startsWith('axis-studio:page:')))) throw new Error('a workspace page was kept in the browser too')
  })

  await check("the agent's next version shows, and undo brings the hand's back", async () => {
    const byHand = JSON.stringify((JSON.parse(posterNow()) as Poster).elements)
    write('poster.axis.json', JSON.stringify({ ...poster, elements: [poster.elements[0], { ...poster.elements[1], text: 'NIGHT' }] }))
    await page.getByText(/poster changed on disk; reloaded\./).first().waitFor({ timeout: 5000 })
    await page.waitForTimeout(1200)
    if (elementNow('title')?.text !== 'NIGHT') throw new Error('the editor wrote over the new version')
    await page.getByRole('button', { name: 'Undo', exact: true }).first().click()
    await until("the hand's version is back on disk", () => JSON.stringify((JSON.parse(posterNow()) as Poster).elements) === byHand, 5000)
    if (!readFileSync(join(root, '.axis', 'poster.axis.json'), 'utf8').includes('NIGHT')) throw new Error("the agent's second version was not kept")
  })

  await check('a photo added to a page is stored beside it, and an export goes to out/', async () => {
    await page.locator('[data-element="lamp"]').first().click()
    await page.locator('[data-rail], .studio-rail').getByRole('button', { name: 'Photos' }).click()
    await page.locator('.library input[type=file]').setInputFiles({ name: 'mug.jpg', mimeType: 'image/jpeg', buffer: readFileSync('public/samples/banana.jpg') })
    await until('the new photo is in the page', () => elementNow('lamp')?.inputs?.subject.file === 'mug.jpg', 15_000)
    if (!readFileSync(join(root, 'mug.jpg')).equals(readFileSync('public/samples/banana.jpg'))) throw new Error('the stored photo is not the one chosen')
    await page.waitForTimeout(1500)
    await page.locator('.tool-export__trigger').click()
    await page.locator('.tool-export').getByRole('button').filter({ hasText: 'Save to out/' }).click()
    await until('out/poster.png and .svg', () => ['png', 'svg'].every((type) => existsSync(join(root, 'out', `poster.${type}`))), 30_000)
  })

  await check('a page written again as it was still saves the next change', async () => {
    const before = posterNow()
    write('poster.axis.json', before)
    await page.waitForTimeout(500)
    await page.locator('[data-element="title"]').first().click()
    await page.keyboard.press('ArrowDown')
    await until('the change is on disk', () => posterNow() !== before, 5000)
  })

  await check('a photo that changes on disk is drawn anew and drops no waiting change; undone, the old one is stored again', async () => {
    const before = posterNow()
    const drawn = () => page.locator('[data-element="lamp"] image').first().getAttribute('href')
    const banana = await drawn()
    await page.locator('[data-element="title"]').first().click()
    await page.keyboard.press('ArrowDown')
    copyFileSync('public/samples/table-lamp.jpg', join(root, 'mug.jpg'))
    await until('the waiting change is on disk', () => posterNow() !== before, 5000)
    const moved = posterNow()
    await page.waitForFunction((was) => document.querySelector('[data-element="lamp"] image')?.getAttribute('href') !== was, banana, { timeout: 15_000 })
    await page.waitForTimeout(1200)
    if (posterNow() !== moved) throw new Error('the new photo rewrote the page')
    await page.getByRole('button', { name: 'Undo', exact: true }).first().click()
    await until('the old photo has a file of its own', () => elementNow('lamp')?.inputs?.subject.file === 'mug-2.jpg', 5000)
    if (!readFileSync(join(root, 'mug-2.jpg')).equals(readFileSync('public/samples/banana.jpg'))) throw new Error('the file of the old photo has other bytes')
  })

  await check('a version that arrives during a drag is not written over by it', async () => {
    const box = (await page.locator('[data-element="lamp"]').first().boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 60, { steps: 4 })
    const next = posterNow().replace('NIGHT', 'DRAGGED').replace('LAMP', 'DRAGGED')
    write('poster.axis.json', next)
    await page.locator('[data-element="title"]').getByText('DRAGGED').or(page.getByText(/poster changed on disk/).last()).first().waitFor({ timeout: 5000 })
    await page.waitForTimeout(500)
    await page.mouse.move(box.x + box.width / 2 + 90, box.y + box.height / 2 + 90, { steps: 2 })
    await page.mouse.up()
    await page.waitForTimeout(1200)
    if (posterNow() !== next) throw new Error('the drag wrote over the new version')
  })

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  console.log('Workspace verification passed.')
} finally {
  await browser.close()
  await server.close()
  rmSync(root, { recursive: true, force: true })
}
process.exit(0)
