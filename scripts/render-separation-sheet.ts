import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { run } from '../cli/main'
import { findTool } from '../src/tools'

/*
 * Contact sheet for spot separation, to look at before a merge: three procedures (line work, a photo
 * mapped to the palette, micrographics), each off · on · on with halftone · the halftone plates.
 * Run with `npx tsx scripts/render-separation-sheet.ts`; writes into renders/spot-separation/ (git-ignored).
 */

const root = resolve('renders/spot-separation')
const configs = join(root, 'configs')
await mkdir(configs, { recursive: true })

const inks = { ink: 'blue', accent: 'fluorescent-pink', secondary: 'yellow' }
const on = { inks, paper: '#F2EEE3' }
const rows = [
  { name: 'contour', label: '等高线 · 默认', config: { tool: 'contour' } },
  { name: 'chair', label: '主体蒙版 · 红椅子（先映射到配色）', config: { tool: 'subject-mask', preset: 'map-chair' } },
  { name: 'micro', label: `微缩图形 · ${findTool('micrographics')!.presets[0].label}`, config: { tool: 'micrographics', preset: findTool('micrographics')!.presets[0].id } },
]
const columns = [
  { suffix: 'off', label: '分版关', separation: undefined },
  { suffix: 'on', label: '叠印预览 · 蓝 / 荧光粉 / 黄 · 本白纸', separation: on },
  { suffix: 'dots', label: '加网点', separation: { ...on, halftone: true } },
]

const io = { cwd: root, stdout: (s: string) => process.stdout.write(s), stderr: (s: string) => process.stderr.write(s) }
for (const row of rows) {
  for (const column of columns) {
    const file = join(configs, `${row.name}-${column.suffix}.axis.json`)
    const output = { png: { scale: 1 }, ...(column.separation ? { separation: column.separation } : {}) }
    await writeFile(file, `${JSON.stringify({ format: 'axis/1', ...row.config, output }, null, 2)}\n`)
    if ((await run(['render', file, '--png'], io)) !== 0) throw new Error(`render failed: ${file}`)
  }
}

const out = join(configs, 'out')
const files = await readdir(out)
const png = async (name: string) => `data:image/png;base64,${(await readFile(join(out, name))).toString('base64')}`
const cells = []
for (const row of rows) {
  const plates = files.filter((name) => name.startsWith(`${row.name}-dots.plate-`)).sort((a, b) => ['ink', 'accent', 'secondary'].findIndex((r) => a.includes(r)) - ['ink', 'accent', 'secondary'].findIndex((r) => b.includes(r)))
  cells.push({
    label: row.label,
    pictures: await Promise.all(columns.map(async (column) => ({ label: column.label, src: await png(`${row.name}-${column.suffix}.png`) }))),
    plates: await Promise.all(plates.map(async (name) => ({ label: name.replace(/^.*plate-|\.png$/g, ''), src: await png(name) }))),
  })
}

const roleLabel: Record<string, string> = { ink: '墨色版 45°', accent: '强调色版 75°', secondary: '辅助色版 15°' }
const html = `<!doctype html><meta charset="utf-8"><style>
body { margin: 0; padding: 32px; background: #e9e7e1; font: 14px/1.4 "PingFang SC", sans-serif; color: #16181b; }
.row { display: grid; grid-template-columns: repeat(3, 360px) 360px; gap: 16px; margin-block-end: 32px; align-items: start; }
h2 { grid-column: 1 / -1; margin: 0; font-size: 16px; }
figure { margin: 0; } img { display: block; width: 100%; background: #fff; } figcaption { margin-block-start: 6px; color: #555; }
.plates { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
</style>${cells
  .map(
    (cell) => `<div class="row"><h2>${cell.label}</h2>${cell.pictures.map((p) => `<figure><img src="${p.src}"><figcaption>${p.label}</figcaption></figure>`).join('')}<div class="plates">${cell.plates
      .map((p) => `<figure><img src="${p.src}"><figcaption>${roleLabel[p.label] ?? p.label}</figcaption></figure>`)
      .join('')}</div></div>`,
  )
  .join('')}`

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || process.env.PW_CHROMIUM || undefined })
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 800 }, deviceScaleFactor: 2 })
  await page.setContent(html, { waitUntil: 'load' })
  const sheet = join(root, 'sheet.png')
  await page.screenshot({ path: sheet, fullPage: true })
  console.log(sheet)
} finally {
  await browser.close()
}
