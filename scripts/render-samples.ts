/**
 * Draws the pictures of the sample pages for the home page into `public/pages/`, one a language, with the
 * CLI's own renderer. Run it after a sample or its words change: `npm run render:samples`.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { run } from '../cli/main'
import { format } from '../src/i18n/format'
import { LOCALES } from '../src/i18n/locale'
import { MESSAGES } from '../src/i18n/messages'
import { pageSample, SAMPLE_AT, SAMPLE_WIDTH, samplePicture } from '../src/layout-editor/samples'
import { PAGE_SAMPLES } from '../src/lib/pageSamples'

const folder = mkdtempSync(join(tmpdir(), 'samples-'))
const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM })
const page = await browser.newPage()
mkdirSync('public/pages', { recursive: true })
try {
  for (const locale of LOCALES)
    for (const id of PAGE_SAMPLES) {
      const file = join(folder, `${id}-${locale}.axis.json`)
      writeFileSync(file, JSON.stringify({ ...pageSample(id, (key, vars) => format(MESSAGES[locale][key], vars)), t: SAMPLE_AT[id] }))
      const code = await run(['render', file, '--png', '--out', folder], { cwd: process.cwd(), stdout: () => undefined, stderr: (text) => process.stderr.write(text) })
      if (code) throw new Error(`${id} (${locale}) did not render`)
      const png = readFileSync(join(folder, `${id}-${locale}.png`)).toString('base64')
      const webp = await page.evaluate(
        async ([source, width]) => {
          const image = new Image()
          image.src = `data:image/png;base64,${source}`
          await image.decode()
          const canvas = document.createElement('canvas')
          canvas.width = width
          canvas.height = Math.round((width * image.naturalHeight) / image.naturalWidth)
          const context = canvas.getContext('2d')!
          context.imageSmoothingQuality = 'high'
          context.drawImage(image, 0, 0, canvas.width, canvas.height)
          return canvas.toDataURL('image/webp', 0.85).split(',')[1]
        },
        [png, SAMPLE_WIDTH] as const,
      )
      writeFileSync(join('public', samplePicture(id, locale)), Buffer.from(webp, 'base64'))
      console.log(samplePicture(id, locale))
    }
} finally {
  await browser.close()
  rmSync(folder, { recursive: true, force: true })
}
