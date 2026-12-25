/**
 * Renders a tool's presets (or given parameter sets) to PNGs and a contact sheet, for visual checkpoints.
 * Usage: tsx scripts/render-tool-sheet.ts <toolId> <outDir> [seed] [json overrides per cell...]
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { findTool } from '../src/tools'
import { buildToolRequest } from '../src/tools/request'
import type { RatioId } from '../src/tools/ratios'
import { readToolAsset } from './toolAssets'
import { loadAllSampleImages } from '../src/tools/image/store'

const [toolId, outDir, seedArg, ...cellArgs] = process.argv.slice(2)
const tool = findTool(toolId)
if (!tool || !outDir) throw new Error('usage: render-tool-sheet <toolId> <outDir> [seed] [cells...]')
await tool.prepare?.(readToolAsset)
await loadAllSampleImages(readToolAsset)
await mkdir(outDir, { recursive: true })
const seed = Number(seedArg ?? 1)
const cells =
  cellArgs.length > 0
    ? cellArgs.map((arg, i) => {
        const value = JSON.parse(arg) as { ratio?: string; label?: string; preset?: string; inputs?: Record<string, string>; parameters?: Record<string, string | number>; seed?: number }
        const preset = tool.presets.find((p) => p.id === value.preset)
        return { ratio: value.ratio, label: value.label ?? `cell ${i + 1}`, seed: value.seed ?? seed, inputs: { ...preset?.inputs, ...value.inputs }, parameters: { ...preset?.parameters, ...value.parameters } }
      })
    : tool.presets.map((preset) => ({ label: preset.label, seed, inputs: preset.inputs, parameters: preset.parameters }))

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})
const page = await browser.newPage({ viewport: { width: 400, height: 400 } })
const svgs: string[] = []
for (const [i, cell] of cells.entries()) {
  await tool.prepareFor?.(cell.parameters ?? {}, readToolAsset, cell.inputs)
  const started = performance.now()
  const output = tool.run(buildToolRequest(tool, { seed: cell.seed, inputs: cell.inputs, parameters: cell.parameters, ratio: (cell as { ratio?: RatioId }).ratio }))
  console.log(`${cell.label}: ${Math.round(performance.now() - started)} ms`, JSON.stringify(output.stats))
  await writeFile(`${outDir}/${i + 1}.svg`, output.svg)
  svgs.push(output.svg)
}
const width = 520
const html = `<html><body style="margin:0;background:#888;display:flex;flex-wrap:wrap;gap:8px;padding:8px;width:${(width + 8) * Math.min(4, cells.length) + 8}px">${svgs
  .map((svg, i) => `<div style="width:${width}px"><img style="width:${width}px;display:block" src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}"><div style="font:14px sans-serif;color:#fff;padding:4px 0">${cells[i].label}</div></div>`)
  .join('')}</body></html>`
await page.setViewportSize({ width: (width + 8) * Math.min(4, cells.length) + 16, height: 400 })
await page.setContent(html)
await page.waitForTimeout(300)
await page.screenshot({ path: `${outDir}/sheet.png`, fullPage: true })
await browser.close()
