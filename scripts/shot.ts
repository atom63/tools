/**
 * Screenshot one studio page for a before and after.
 * Usage: npm run shot -- <path or url> <out.png> [--width 1440] [--height 980] [--scale 2] [--root <checkout>]
 * A path ("/", "/#glyph-fill") is served by a fresh Vite server from --root (default: this checkout), so a
 * "before" shot points --root at a checkout of the old version.
 */
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const args = process.argv.slice(2)
const flag = (name: string, fallback: string) => {
  const at = args.indexOf(`--${name}`)
  if (at === -1) return fallback
  const [, value] = args.splice(at, 2)
  return value
}
const width = Number(flag('width', '1440'))
const height = Number(flag('height', '980'))
const scale = Number(flag('scale', '2'))
const root = resolve(flag('root', process.cwd()))
const [target, out] = args
if (!target || !out) throw new Error('usage: npm run shot -- <path or url> <out.png> [--width] [--height] [--scale] [--root]')

const server = /^https?:/.test(target)
  ? undefined
  : await createServer({ root, configFile: resolve(root, 'vite.config.ts'), server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
let url = target
if (server) {
  await server.listen()
  const address = server.httpServer?.address()
  if (!address || typeof address === 'string') throw new Error('vite did not report a port')
  url = `http://127.0.0.1:${address.port}${target.startsWith('/') ? target : `/${target}`}`
}
const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})
try {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale })
  await page.goto(url, { waitUntil: 'networkidle' })
  await page.waitForTimeout(800)
  await page.screenshot({ path: resolve(out) })
  console.log(`${resolve(out)} (${url}, ${width}x${height} @${scale}x)`)
} finally {
  await browser.close()
  await server?.close()
}
