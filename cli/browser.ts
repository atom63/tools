import { chromium, type Browser, type Page } from 'playwright'
import { readToolAsset } from '../scripts/toolAssets'
import { UPLOAD_MAX_SIDE } from '../src/render/decodeImageFile'
import { rasterFingerprint } from '../src/tools/image/raster'
import { registerToolImage } from '../src/tools/image/store'
import { drawEffects, layEffects, type EffectGlass, type EffectMasks, type EffectPass, type EffectPlates } from '../src/effects/shader'
import type { Raster } from '../src/separation/separate'

/** One headless Chromium page that decodes photos and rasterizes SVG the way the browser studio does. */
export interface RenderSession {
  /** Decodes, fits to `UPLOAD_MAX_SIDE` and registers a photo, as a browser upload; returns its image key. */
  decodePhoto(bytes: Uint8Array, label: string, type: string): Promise<{ key: string }>
  /** PNG bytes of an SVG drawn at `width × height`, through the effects when there are any. */
  rasterize(svg: string, width: number, height: number, effects?: EffectPass, back?: PageBack): Promise<Uint8Array>
  /** RGBA pixels of an SVG drawn at `width × height`, the same draw as `rasterize`. */
  pixels(svg: string, width: number, height: number): Promise<Raster>
  /** PNG bytes of a raster, encoded by the browser's canvas. */
  encodePng(raster: Raster): Promise<Uint8Array>
  close(): Promise<void>
}

/** The other side of a folded page. */
export interface PageBack {
  svg: string
  effects?: EffectPass
}

interface Decoded {
  width: number
  height: number
  source: { width: number; height: number }
  data: string
  href: string
}

const toBase64 = (bytes: Uint8Array) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')

/** Raw pixels cross the page boundary in pieces this size, so a 4x export stays under the protocol's message limit. */
const CHUNK = 16 * 1024 * 1024

declare global {
  interface Window {
    __axisPixels?: Uint8ClampedArray<ArrayBuffer>
    __axisEffects?: { draw: typeof drawEffects; lay: typeof layEffects; kept: { glass?: EffectGlass }; plates: EffectPlates }
  }
}

/** Puts the effects into a page. `__name` is what the TypeScript runner wraps named functions in. */
export const EFFECTS = `globalThis.__name ??= (value) => value; window.__axisEffects ??= { draw: ${drawEffects.toString()}, lay: ${layEffects.toString()}, kept: {}, plates: {} }`

/** Puts the plates a pass reads into a page, each once. */
export async function givePlates(page: Page, { steps }: EffectPass) {
  for (const { plate } of steps) {
    if (!plate || (await page.evaluate((name) => !!window.__axisEffects!.plates[name], plate))) continue
    const base64 = toBase64(new Uint8Array(await readToolAsset(`materials/${plate}.jpg`)))
    await page.evaluate(
      async ({ plate, base64 }) => {
        window.__axisEffects!.plates[plate] = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'image/jpeg' }))
      },
      { plate, base64 },
    )
  }
}

/** The effects need WebGL; the flag lets Chromium draw it in software on a machine without a graphics card. */
export const openBrowser = (): Promise<Browser> => chromium.launch({ executablePath: process.env.CHROMIUM_PATH || process.env.PW_CHROMIUM || undefined, args: ['--enable-unsafe-swiftshader'] })

export async function openSession(): Promise<RenderSession> {
  const browser = await openBrowser()
  const page: Page = await browser.newPage()
  const session: RenderSession = {
    async decodePhoto(bytes, label, type) {
      // The same steps as `decodeImageFile`, run in Chromium so the pixels match a browser upload.
      const decoded = await page.evaluate(
        async ({ base64, type, maxSide }): Promise<Decoded | string> => {
          try {
            const blob = new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type })
            const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' })
            const source = { width: bitmap.width, height: bitmap.height }
            const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
            const width = Math.max(1, Math.round(bitmap.width * scale))
            const height = Math.max(1, Math.round(bitmap.height * scale))
            const canvas = new OffscreenCanvas(width, height)
            const context = canvas.getContext('2d', { willReadFrequently: true })!
            context.drawImage(bitmap, 0, 0, width, height)
            bitmap.close()
            const pixels = context.getImageData(0, 0, width, height)
            let translucent = false
            for (let i = 3; i < pixels.data.length; i += 4) {
              if (pixels.data[i] < 250) {
                translucent = true
                break
              }
            }
            const encoded = await canvas.convertToBlob(translucent ? { type: 'image/png' } : { type: 'image/jpeg', quality: 0.9 })
            const href = await new Promise<string>((resolve) => {
              const reader = new FileReader()
              reader.onload = () => resolve(String(reader.result))
              reader.readAsDataURL(encoded)
            })
            let binary = ''
            for (let i = 0; i < pixels.data.length; i += 0x8000) binary += String.fromCharCode(...pixels.data.subarray(i, i + 0x8000))
            return { width, height, source, data: btoa(binary), href }
          } catch (error) {
            return String(error)
          }
        },
        { base64: toBase64(bytes), type, maxSide: UPLOAD_MAX_SIDE },
      )
      if (typeof decoded === 'string') throw new Error(`${label}: cannot be decoded as an image (${decoded})`)
      const pixels = { width: decoded.width, height: decoded.height, data: new Uint8ClampedArray(Buffer.from(decoded.data, 'base64')) }
      const key = `upload:${rasterFingerprint(pixels)}`
      registerToolImage({ key, label, href: decoded.href, width: decoded.width, height: decoded.height, pixels, source: decoded.source })
      return { key }
    },
    async rasterize(svg, width, height, effects, back) {
      const other = back && toBase64(await session.rasterize(back.svg, width, height, back.effects))
      if (effects) {
        await page.evaluate(EFFECTS)
        await givePlates(page, effects)
      }
      // The same steps as `svgToPngBlob`.
      const base64 = await page.evaluate(
        async ({ svg, width, height, effects, other }) => {
          const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
          try {
            const img = new Image()
            img.decoding = 'async'
            await new Promise<void>((resolve, reject) => {
              img.onload = () => resolve()
              img.onerror = () => reject(new Error('Unable to rasterize SVG'))
              img.src = url
            })
            const canvas = document.createElement('canvas')
            canvas.width = width
            canvas.height = height
            const context = canvas.getContext('2d')!
            context.drawImage(img, 0, 0, width, height)
            if (effects) {
              const { draw, lay, kept, plates } = window.__axisEffects!
              const masks: EffectMasks = {}
              for (const svg of effects.steps.flatMap(({ mask, over }) => [mask?.svg, over])) {
                if (!svg || masks[svg]) continue
                const drawn = new Image()
                drawn.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
                await drawn.decode()
                masks[svg] = Object.assign(document.createElement('canvas'), { width, height })
                masks[svg].getContext('2d')!.drawImage(drawn, 0, 0, width, height)
                URL.revokeObjectURL(drawn.src)
              }
              // After a graphics process went down the browser needs a moment to give a new context.
              const behind = other ? await createImageBitmap(new Blob([Uint8Array.from(atob(other), (c) => c.charCodeAt(0))], { type: 'image/png' })) : undefined
              for (let tries = 1; !lay(canvas, effects, kept, draw, plates, masks, behind); tries += 1) {
                if (tries === 5) throw new Error('Chromium lost its WebGL context five times over')
                await new Promise((resolve) => setTimeout(resolve, 200 * tries))
              }
            }
            const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG export failed'))), 'image/png'))
            const bytes = new Uint8Array(await blob.arrayBuffer())
            let binary = ''
            for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
            return btoa(binary)
          } finally {
            URL.revokeObjectURL(url)
          }
        },
        { svg, width, height, effects, other },
      )
      return new Uint8Array(Buffer.from(base64, 'base64'))
    },
    async pixels(svg, width, height) {
      // The same draw as `rasterize`; the pixels stay in the page until read back in chunks.
      // A handle of its own, not a global: two pictures can be read at once.
      const held = await page.evaluateHandle(
        async ({ svg, width, height }) => {
          const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
          try {
            const img = new Image()
            img.decoding = 'async'
            await new Promise<void>((resolve, reject) => {
              img.onload = () => resolve()
              img.onerror = () => reject(new Error('Unable to rasterize SVG'))
              img.src = url
            })
            const canvas = document.createElement('canvas')
            canvas.width = width
            canvas.height = height
            const context = canvas.getContext('2d', { willReadFrequently: true })!
            context.drawImage(img, 0, 0, width, height)
            return context.getImageData(0, 0, width, height).data
          } finally {
            URL.revokeObjectURL(url)
          }
        },
        { svg, width, height },
      )
      const data = new Uint8ClampedArray(width * height * 4)
      for (let start = 0; start < data.length; start += CHUNK) {
        const base64 = await held.evaluate(
          (pixels, { start, end }) => {
            const bytes = pixels.subarray(start, end)
            let binary = ''
            for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
            return btoa(binary)
          },
          { start, end: Math.min(data.length, start + CHUNK) },
        )
        data.set(Buffer.from(base64, 'base64'), start)
      }
      await held.dispose()
      return { width, height, data }
    },
    async encodePng(raster) {
      await page.evaluate((length) => {
        window.__axisPixels = new Uint8ClampedArray(length)
      }, raster.data.length)
      for (let start = 0; start < raster.data.length; start += CHUNK) {
        await page.evaluate(
          ({ start, base64 }) => window.__axisPixels!.set(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)), start),
          { start, base64: toBase64(raster.data.subarray(start, start + CHUNK) as unknown as Uint8Array) },
        )
      }
      const base64 = await page.evaluate(
        async ({ width, height }) => {
          const canvas = document.createElement('canvas')
          canvas.width = width
          canvas.height = height
          canvas.getContext('2d')!.putImageData(new ImageData(window.__axisPixels!, width, height), 0, 0)
          delete window.__axisPixels
          const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG export failed'))), 'image/png'))
          const bytes = new Uint8Array(await blob.arrayBuffer())
          let binary = ''
          for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
          return btoa(binary)
        },
        { width: raster.width, height: raster.height },
      )
      return new Uint8Array(Buffer.from(base64, 'base64'))
    },
    close: () => browser.close(),
  }
  return session
}

/** Opens Chromium only when something needs it, and only once. */
export function lazySession() {
  let opened: Promise<RenderSession> | undefined
  return {
    get: () => (opened ??= openSession()),
    close: async () => {
      if (opened) await (await opened).close()
    },
  }
}
