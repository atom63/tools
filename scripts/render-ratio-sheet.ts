/**
 * Contact sheet of presets across canvas ratios, for the artwork QA a ratio passes before it opens.
 * Usage: npm run render:ratio-sheet -- [--tools a,b] [--ratios offered|all] [--seeds 1,2,3] [--out <dir>]
 * One row per preset × seed, one column per ratio (a ratio not rendered is an empty cell, "—").
 * Writes <out>/<tool>/*.svg, <out>/<tool>.png and every tool sheet stacked in <out>/sheet.png.
 */
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { findTool, tools } from '../src/tools'
import { loadAllSampleImages } from '../src/tools/image/store'
import { RATIO_IDS, RATIO_SIZES, toolRatios, type RatioId } from '../src/tools/ratios'
import { buildToolRequest } from '../src/tools/request'
import type { ToolDefinition } from '../src/tools/types'
import { readToolAsset } from './toolAssets'

const CELL_HEIGHT = 320

function flag(name: string) {
  const at = process.argv.indexOf(`--${name}`)
  return at >= 0 ? process.argv[at + 1] : undefined
}

const chosen: ToolDefinition[] = flag('tools')
  ? flag('tools')!.split(',').map((id) => findTool(id) ?? (() => { throw new Error(`unknown tool ${id}`) })())
  : tools.filter((tool) => toolRatios(tool).length > 1)
const allRatios = flag('ratios') === 'all'
const seeds = (flag('seeds') ?? '1').split(',').map(Number)
const out = resolve(flag('out') ?? 'renders/canvas-ratios')
const columnWidth = (ratio: RatioId) => Math.round((CELL_HEIGHT * RATIO_SIZES[ratio].width) / RATIO_SIZES[ratio].height)
const fileRatio = (ratio: RatioId) => ratio.replace(':', 'x')

await loadAllSampleImages(readToolAsset)
await mkdir(out, { recursive: true })
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})
const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })

async function shoot(html: string, path: string, width: number) {
  const file = `${path}.html`
  await writeFile(file, html)
  await page.setViewportSize({ width, height: 800 })
  await page.goto(pathToFileURL(file).href)
  await page.waitForLoadState('load')
  await page.screenshot({ path, fullPage: true })
  await rm(file)
}

const sheetWidth = RATIO_IDS.reduce((sum, ratio) => sum + columnWidth(ratio) + 8, 8)
const css = `body{margin:0;background:#777;font:13px/1.3 -apple-system,sans-serif;color:#fff;width:${sheetWidth}px}
.row{display:flex;gap:8px;padding:8px 8px 0}
.cell{flex:none}.cell img,.cell .empty{display:block;height:${CELL_HEIGHT}px}
.empty{display:flex;align-items:center;justify-content:center;background:#6a6a6a;font-size:32px}
.label{padding:4px 0 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
h1{font-size:28px;margin:0;padding:24px 8px 8px}`

const sheets: { id: string; png: string }[] = []
for (const tool of chosen) {
  await tool.prepare?.(readToolAsset)
  const offered = toolRatios(tool)
  const ratios = RATIO_IDS.filter((ratio) => allRatios || offered.includes(ratio))
  const presets = tool.presets.length > 0 ? tool.presets : [{ id: 'defaults', label: 'defaults', inputs: {}, parameters: {} }]
  const dir = `${out}/${tool.id}`
  await mkdir(dir, { recursive: true })
  const rows: string[] = []
  for (const preset of presets) {
    await tool.prepareFor?.(preset.parameters ?? {}, readToolAsset)
    for (const seed of seeds) {
      const cells: string[] = []
      for (const ratio of RATIO_IDS) {
        const width = columnWidth(ratio)
        const label = `${preset.label} · seed ${seed} · ${ratio}`
        if (!ratios.includes(ratio)) {
          cells.push(`<div class="cell" style="width:${width}px"><div class="empty" style="width:${width}px">—</div><div class="label">${ratio}</div></div>`)
          continue
        }
        const name = `${preset.id}--${fileRatio(ratio)}--s${seed}.svg`
        await writeFile(`${dir}/${name}`, tool.run(buildToolRequest(tool, { seed, inputs: preset.inputs, parameters: preset.parameters, ratio })).svg)
        cells.push(`<div class="cell" style="width:${width}px"><img src="${tool.id}/${name}" style="width:${width}px"><div class="label">${label}</div></div>`)
      }
      rows.push(`<div class="row">${cells.join('')}</div>`)
    }
  }
  const png = `${out}/${tool.id}.png`
  await shoot(`<html><head><style>${css}</style></head><body>${rows.join('')}<div style="height:8px"></div></body></html>`, png, sheetWidth)
  sheets.push({ id: tool.id, png })
  console.log(`${tool.id}: ${presets.length} presets × ${seeds.length} seeds × ${ratios.length} ratios → ${png}`)
}

const sheet = `${out}/sheet.png`
await shoot(
  `<html><head><style>${css}</style></head><body>${sheets.map(({ id }) => `<h1>${id}</h1><img src="${id}.png" style="display:block;width:${sheetWidth}px">`).join('')}</body></html>`,
  sheet,
  sheetWidth,
)
await browser.close()
console.log(`sheet → ${sheet}`)
