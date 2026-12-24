/**
 * Render worker parity and responsiveness.
 *
 * 1. Every tool's presets, at several seeds, a seed blend and a non-default mask tolerance,
 *    render to byte-identical SVG in Node (`tool.run`), in the browser's render worker, and in
 *    the main-thread fallback. Exports use the worker's SVG, so this is export parity too.
 * 2. Outputs that carry a draw list (`scene`, which the stage draws on a canvas instead of the
 *    SVG) look the same as their SVG, with and without a camera: both are rasterised at half
 *    size and compared per pixel.
 * 3. While a worker computes a cold subject mask (the slowest task, ~0.8 s), the page keeps
 *    painting: no gap between animation frames above 100 ms.
 */
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { tools } from '../src/tools'
import { buildToolRequest, maskToleranceKey } from '../src/tools/request'
import type { ToolRunRequest } from '../src/tools/types'
import { readToolAsset } from './toolAssets'
import { loadSampleInputs } from '../src/tools/image/store'

interface Case {
  label: string
  toolId: string
  request: ToolRunRequest
}

const cases: Case[] = []
for (const tool of tools) {
  await tool.prepare?.(readToolAsset)
  for (const preset of tool.presets) {
    for (const seed of [1, 7]) {
      cases.push({ label: `${tool.id}/${preset.id}/seed ${seed}`, toolId: tool.id, request: buildToolRequest(tool, { seed, inputs: preset.inputs, parameters: preset.parameters }) })
    }
  }
  const first = tool.presets[0]
  cases.push({
    label: `${tool.id}/seed blend`,
    toolId: tool.id,
    request: buildToolRequest(tool, { seed: 3, seedBlend: { to: 4, amount: 0.4 }, inputs: first?.inputs, parameters: first?.parameters }),
  })
  const image = tool.inputs.find((input) => input.kind === 'image')
  if (image) {
    cases.push({
      label: `${tool.id}/mask tolerance 40`,
      toolId: tool.id,
      request: buildToolRequest(tool, { seed: 2, inputs: { ...first?.inputs, [maskToleranceKey(image.id)]: '40' }, parameters: first?.parameters }),
    })
  }
}

const expected = new Map<string, string>()
for (const item of cases) {
  const tool = tools.find((candidate) => candidate.id === item.toolId)!
  await tool.prepareFor?.(item.request.parameters, readToolAsset, item.request.inputs)
  await loadSampleInputs(item.request.inputs, readToolAsset)
  expected.set(item.label, tool.run(item.request).svg)
}

const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
await server.listen()
const url = server.resolvedUrls?.local[0]
if (!url) throw new Error('Unable to start the verification server')
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || process.env.PW_CHROMIUM || undefined })
const page = await browser.newPage()
const errors: string[] = []
page.on('pageerror', (error) => errors.push(error.message))
const failures: string[] = []

try {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  // Strings, so the bundler adds no helpers to the page functions.
  await page.evaluate(`import('/src/render/pool.ts').then((module) => {
    window.__pools = { worker: new module.RenderPool(), inline: new module.RenderPool({ inline: true }) }
  })`)
  if (!(await page.evaluate('window.__pools.worker.usesWorkers'))) failures.push('the pool did not start workers')

  for (const mode of ['worker', 'inline'] as const) {
    const svgs = (await page.evaluate(
      `Promise.all(${JSON.stringify(cases)}.map((item) => window.__pools.${mode}.run({ type: 'run', toolId: item.toolId, request: item.request }, { lane: 1 }).then((output) => output.svg)))`,
    )) as string[]
    cases.forEach((item, index) => {
      const want = expected.get(item.label)!
      if (svgs[index] !== want) failures.push(`${mode}: ${item.label} differs from Node (${svgs[index]?.length} vs ${want.length} chars)`)
    })
    console.log(`${mode}: ${cases.length} renders compared with Node`)
  }

  // Draw lists match their SVG: the stage shows the one, export writes the other.
  const sceneDiffs = (await page.evaluate(`Promise.all([import('/src/render/drawScene.ts'), import('/src/tools/camera.ts')]).then(([module, camera]) => Promise.all(${JSON.stringify(cases)}.map(async (item, index) => {
    const output = await window.__pools.worker.run({ type: 'run', toolId: item.toolId, request: item.request }, { lane: 1 })
    if (!output.scene) return undefined
    // Every other case through a pushed-in camera, as the stage draws it during a camera move.
    const shot = index % 2 ? '2.2|0.42|0.58' : ''
    const scale = 0.5
    const drawn = document.createElement('canvas')
    module.drawScene(drawn, output.scene, scale, shot ? camera.cameraRect(camera.parseCamera(shot)) : undefined)
    const img = new Image()
    img.src = URL.createObjectURL(new Blob([camera.applyCamera(output.svg, shot)], { type: 'image/svg+xml' }))
    await img.decode()
    const svg = document.createElement('canvas')
    svg.width = drawn.width
    svg.height = drawn.height
    svg.getContext('2d').drawImage(img, 0, 0, svg.width, svg.height)
    URL.revokeObjectURL(img.src)
    const a = drawn.getContext('2d').getImageData(0, 0, drawn.width, drawn.height).data
    const b = svg.getContext('2d').getImageData(0, 0, svg.width, svg.height).data
    let sum = 0
    let far = 0
    for (let i = 0; i < a.length; i += 4) {
      const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]))
      sum += d
      if (d > 96) far += 1
    }
    const pixels = a.length / 4
    return { mean: sum / pixels, far: far / pixels }
  })))`)) as ({ mean: number; far: number } | undefined)[]
  let scenes = 0
  cases.forEach((item, index) => {
    const diff = sceneDiffs[index]
    if (!diff) return
    scenes += 1
    // Antialiasing differs along glyph edges; a wrong transform, colour or order differs everywhere.
    if (diff.mean > 0.5 || diff.far > 0.002) failures.push(`${item.label}: canvas drawing differs from the SVG (mean ${diff.mean.toFixed(2)}, ${(diff.far * 100).toFixed(2)}% far off)`)
  })
  console.log(`draw lists: ${scenes} canvas drawings match their SVG`)
  if (scenes === 0) failures.push('no output carried a draw list')

  // Responsiveness: a fresh worker computes a cold mask while the page counts frame gaps.
  const subject = tools.find((tool) => tool.id === 'subject-mask')!
  const cold = buildToolRequest(subject, { seed: 1, inputs: { ...subject.presets[0]?.inputs, [maskToleranceKey('subject')]: '55' } })
  const gaps = (await page.evaluate(`import('/src/render/pool.ts').then(async (module) => {
    const pool = new module.RenderPool({ workers: 1 })
    let last = performance.now()
    let worst = 0
    let running = true
    const tick = (now) => { worst = Math.max(worst, now - last); last = now; if (running) requestAnimationFrame(tick) }
    requestAnimationFrame(tick)
    const started = performance.now()
    await pool.run({ type: 'run', toolId: 'subject-mask', request: ${JSON.stringify(cold)} }, { lane: 0 })
    running = false
    pool.dispose()
    return { worst, took: performance.now() - started }
  })`)) as { worst: number; took: number }
  console.log(`cold mask in a worker: ${gaps.took.toFixed(0)} ms, longest frame gap ${gaps.worst.toFixed(0)} ms`)
  if (gaps.worst > 100) failures.push(`main thread stalled ${gaps.worst.toFixed(0)} ms while the worker rendered`)

  // A separation never runs on the stage's worker, so a fresh pool starts one that may take it: a lone job,
  // and one queued right after the stage worker went idle, both finish.
  const contour = tools.find((tool) => tool.id === 'contour')!
  const separation = (await page.evaluate(`import('/src/render/pool.ts').then(async (module) => {
    const raster = () => ({ width: 8, height: 8, data: new Uint8ClampedArray(8 * 8 * 4).fill(255) })
    const options = { palette: { background: '#FFFFFF', ink: '#000000', accent: '#FF0000', secondary: '#0000FF' }, settings: { inks: { ink: 'palette', accent: 'palette', secondary: 'palette' }, paper: 'palette', misregistration: 0, grain: 0, halftone: null }, seed: 1, scale: 1 }
    const within = (promise) => Promise.race([promise.then(() => 'done'), new Promise((resolve) => setTimeout(() => resolve('stuck'), 5000))])
    const lone = new module.RenderPool({ workers: 3 })
    const first = await within(lone.run({ type: 'separate', raster: raster(), options }, { lane: 1 }))
    lone.dispose()
    const after = new module.RenderPool({ workers: 3 })
    await after.run({ type: 'run', toolId: 'contour', request: ${JSON.stringify(buildToolRequest(contour, { seed: 1 }))} }, { lane: 0 })
    const second = await within(after.run({ type: 'separate', raster: raster(), options }, { lane: 1 }))
    after.dispose()
    return { first, second }
  })`)) as { first: string; second: string }
  console.log(`separation on a fresh pool: lone ${separation.first}, after a stage render ${separation.second}`)
  if (separation.first !== 'done' || separation.second !== 'done') failures.push('a separation waited for a worker that never started')
} finally {
  await browser.close()
  await server.close()
}

failures.push(...errors.map((error) => `page error: ${error}`))
if (failures.length > 0) {
  console.error(failures.join('\n'))
  process.exit(1)
}
console.log('render worker: parity and responsiveness OK')
