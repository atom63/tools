import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { tools } from '../src/tools'
import { loadAllSampleImages } from '../src/tools/image/store'
import { makeToolCanvas } from '../src/tools/canvas'
import { defaultRatio, RATIO_SIZES } from '../src/tools/ratios'
import { buildToolRequest } from '../src/tools/request'
import { LAYOUT_PREFIX } from '../src/tools/layout/layer'
import { readToolAsset } from './toolAssets'
import jpeg from 'jpeg-js'
import { croppedToolImage } from '../src/tools/image/crop'
import { encodeJpeg } from '../src/tools/image/jpeg'
import { defringe } from '../src/tools/mask/defringe'
import { DEFAULT_MASK_OPTIONS, extractSubjectMask } from '../src/tools/mask/extract'

// Every preset of every tool at its default ratio draws exactly what the fixture recorded.
const FIXTURE = new URL('./fixtures/tool-default-svg.json', import.meta.url)
await loadAllSampleImages(readToolAsset)
const hashes: Record<string, string> = {}
for (const tool of tools) {
  await tool.prepare?.(readToolAsset)
  const presets = tool.presets.length > 0 ? tool.presets : [{ id: 'defaults', inputs: {}, parameters: {} }]
  for (const preset of presets) await tool.prepareFor?.(preset.parameters ?? {}, readToolAsset, preset.inputs)
  for (const preset of presets) {
    for (const seed of [1, 2]) {
      const svg = tool.run(buildToolRequest(tool, { seed, inputs: preset.inputs, parameters: preset.parameters })).svg
      hashes[`${tool.id}/${preset.id}/${seed}`] = createHash('sha256').update(svg).digest('hex')
    }
  }
  // The type layout in avoid flow on the first preset, with two solvers: a saved file can ask for it on any procedure.
  if (!tool.parameters.some((parameter) => parameter.id.startsWith(LAYOUT_PREFIX))) continue
  const base = presets[0]
  for (const solver of ['grid', 'split']) {
    const parameters = { ...base.parameters, 'layout.mode': 'avoid', 'layout.solver': solver }
    await tool.prepareFor?.(parameters, readToolAsset)
    for (const seed of [1, 2, 3]) {
      const svg = tool.run(buildToolRequest(tool, { seed, inputs: base.inputs, parameters })).svg
      hashes[`${tool.id}/layout-avoid-${solver}/${seed}`] = createHash('sha256').update(svg).digest('hex')
      // Scaled down at the default ratio (a workspace thumbnail is 480 wide): the same composition as full size.
      const full = RATIO_SIZES[defaultRatio(tool)]
      const canvas = makeToolCanvas(480, Math.round((480 * full.height) / full.width), tool.canvas?.marginRatio ?? 0.08)
      const small = tool.run(buildToolRequest(tool, { seed, inputs: base.inputs, parameters, canvas })).svg
      hashes[`${tool.id}/layout-avoid-${solver}/${seed}/480`] = createHash('sha256').update(small).digest('hex')
    }
  }
}
if (process.argv.includes('--write')) {
  const sorted = Object.fromEntries(Object.keys(hashes).sort().map((key) => [key, hashes[key]]))
  await writeFile(FIXTURE, `${JSON.stringify(sorted, null, 2)}\n`)
  console.log(`Wrote ${Object.keys(sorted).length} default-ratio SVG hashes.`)
} else {
  const expected = JSON.parse(await readFile(FIXTURE, 'utf8')) as Record<string, string>
  for (const key of new Set([...Object.keys(expected), ...Object.keys(hashes)])) {
    if (expected[key] !== hashes[key]) throw new Error(`default-ratio SVG changed: ${key}`)
  }
}

// The cut-out encoder writes jpeg-js's bytes, whole or reusing the photo's unchanged blocks.
for (const key of ['sample:chair', 'sample:table-lamp', 'sample:monstera']) {
  const image = croppedToolImage(key, '')
  if (!image) throw new Error(`missing ${key}`)
  const mask = extractSubjectMask(image.analysis, { ...DEFAULT_MASK_OPTIONS, tolerance: 14 })
  const cleaned = defringe(image.pixels, mask, { strength: 1, scale: image.width / mask.width })
  for (const quality of [92, 40]) {
    const expected = Buffer.from(jpeg.encode(cleaned, quality).data)
    if (!expected.equals(Buffer.from(encodeJpeg(cleaned, quality)))) throw new Error(`jpeg encoder differs from jpeg-js: ${key} q${quality}`)
    if (!expected.equals(Buffer.from(encodeJpeg(cleaned, quality, image.pixels)))) throw new Error(`jpeg block reuse differs from jpeg-js: ${key} q${quality}`)
  }
}
const odd = { width: 13, height: 21, data: new Uint8ClampedArray(13 * 21 * 4).map((_, i) => (i * 37) % 256) }
if (!Buffer.from(jpeg.encode(odd, 92).data).equals(Buffer.from(encodeJpeg(odd, 92)))) throw new Error('jpeg encoder differs from jpeg-js on a 13 × 21 image')

console.log('Determinism verification passed.')
