/**
 * Renders every sample cutout on dark and saturated grounds with zoomed edge crops, to check for a light fringe.
 * Usage: tsx scripts/halo-check.ts <outDir> [json inputs]
 */
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'
import { loadSampleImages, SAMPLE_IMAGES } from '../src/tools/image/store'
import { resolveSubject } from '../src/tools/mask'
import { readToolAsset } from './toolAssets'

const [outDir, extra] = process.argv.slice(2)
await loadSampleImages(readToolAsset)
await mkdir(outDir, { recursive: true })
const grounds = ['#111111', '#1d3cd6', '#e8452c']
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})
const page = await browser.newPage({ viewport: { width: 1800, height: 900 } })
for (const sample of SAMPLE_IMAGES.filter(({ scene }) => !scene)) {
  const inputs = { subject: sample.key, ...(extra ? JSON.parse(extra) : {}) }
  const subject = resolveSubject(inputs, 'subject')!
  const { image } = subject
  const href = subject.href
  const cells = grounds
    .map((g, i) => {
      const s = 600 / image.height
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${image.width * s}" height="600" viewBox="0 0 ${image.width} ${image.height}" style="background:${g}"><defs><clipPath id="c${i}"><path clip-rule="evenodd" d="${subject.path}"/></clipPath></defs><g clip-path="url(#c${i})"><image width="${image.width}" height="${image.height}" href="${href}"/></g></svg>`
    })
    .join('')
  await page.setContent(`<body style="margin:0;display:flex;gap:4px;background:#444">${cells}</body>`)
  await page.waitForTimeout(200)
  await page.screenshot({ path: `${outDir}/${sample.key.split(':')[1]}.png`, clip: { x: 0, y: 0, width: 1500, height: 600 } })
}
await browser.close()

// Zoomed edge crops at 2× native resolution, dark ground, before (no clean-up) vs after.
if (process.env.ZOOM) {
  const zoomBrowser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})
  const zoomPage = await zoomBrowser.newPage({ viewport: { width: 1600, height: 1200 }, deviceScaleFactor: 2 })
  const [key, cx, cy] = process.env.ZOOM.split(',')
  const variants = [
    { label: 'off', inputs: { 'subject.choke': '0', 'subject.defringe': '0' } },
    { label: 'on', inputs: {} },
  ]
  for (const variant of variants) {
    const subject = resolveSubject({ subject: `sample:${key}`, ...variant.inputs, ...(extra ? JSON.parse(extra) : {}) }, 'subject')!
    const { image } = subject
    await zoomPage.setContent(`<body style="margin:0;background:#111"><svg xmlns="http://www.w3.org/2000/svg" width="${image.width}" height="${image.height}"><defs><clipPath id="c"><path clip-rule="evenodd" d="${subject.path}"/></clipPath></defs><rect width="100%" height="100%" fill="#1d3cd6" x="${image.width / 2}"/><g clip-path="url(#c)"><image width="${image.width}" height="${image.height}" href="${subject.href}"/></g></svg></body>`)
    await zoomPage.waitForTimeout(200)
    await zoomPage.screenshot({ path: `${outDir}/zoom-${key}-${variant.label}.png`, clip: { x: Number(cx) - 150, y: Number(cy) - 100, width: 300, height: 200 } })
  }
  await zoomBrowser.close()
}
