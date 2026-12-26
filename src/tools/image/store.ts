import type { ToolAssetLoader } from '../types'
import { bytesToBase64, decodeJpegBytes, downscale, type RasterImage } from './raster'

/** Long side used for analysis (mask extraction, coverage). Rendering uses `href` at full resolution. */
export const ANALYSIS_MAX_SIDE = 640

export interface ToolImage {
  key: string
  label: string
  /** Self-contained data URL embedded in SVG output, so exports and PNG rasterisation never need the network. */
  href: string
  /** Pixel size of `href`. */
  width: number
  height: number
  /** Downscaled pixels for analysis. */
  analysis: RasterImage
  /** Full-resolution pixels of `href`, for edge clean-up of cut-outs. */
  pixels: RasterImage
  /** The subject cut out beforehand, light on dark, at the size of `pixels`. Bundled samples only; anything else is cut live. */
  cutout?: RasterImage
  /** The file as it arrived, before the upload was fitted (and before any crop). */
  source: { width: number; height: number }
}

export interface ToolImageSample {
  key: string
  label: string
  path: string
  /** A 240 × 300 preview for the picker. */
  thumb: string
  /**
   * Core samples are decoded when a tool prepares (presets and defaults use them); the others
   * are decoded the first time a request names them, so a long sample library costs nothing
   * until it is used.
   */
  core?: boolean
  /** A whole scene, printed or cut as it is: it has no plain backdrop to take a subject from. */
  scene?: true
}

/**
 * Every bundled sample is a 1200 × 1500 baseline JPEG (see scripts/samples/PROMPTS.md). One that is not a scene has its cut-out
 * beside it, `samples/cutouts/<name>.jpg` (scripts/samples/cut_samples.py).
 */
export const SAMPLE_SIZE = { width: 1200, height: 1500 }

const sample = (name: string, label: string, options: { core?: boolean; scene?: true } = {}): ToolImageSample => ({ key: `sample:${name}`, label, path: `samples/${name}.jpg`, thumb: `samples/thumbs/${name}.jpg`, ...options })

export const SAMPLE_IMAGES: ToolImageSample[] = [
  sample('table-lamp', '台灯 Table lamp', { core: true }),
  sample('chair', '椅子 Chair', { core: true }),
  sample('pendant', '吊灯 Pendant', { core: true }),
  sample('side-table', '边几 Side table', { core: true }),
  sample('lantern', '灯笼 Lantern', { core: true }),
  // Objects, decoded on demand.
  sample('camera', '相机 Camera'),
  sample('headphones', '耳机 Headphones'),
  sample('sneaker', '球鞋 Sneaker'),
  sample('tote-bag', '托特包 Tote bag'),
  sample('soda-can', '易拉罐 Soda can'),
  sample('moka-pot', '摩卡壶 Moka pot'),
  sample('monstera', '龟背竹 Monstera'),
  sample('helmet', '头盔 Helmet'),
  sample('tin-robot', '铁皮机器人 Tin robot'),
  sample('boombox', '录音机 Boombox'),
  sample('power-drill', '电钻 Power drill'),
  sample('pineapple', '菠萝 Pineapple'),
  // Food and snacks, decoded on demand.
  sample('chips-bag', '薯片 Chips bag'),
  sample('donut', '甜甜圈 Donut'),
  sample('onigiri', '饭团 Onigiri'),
  sample('croissant', '可颂 Croissant'),
  sample('broccoli', '西兰花 Broccoli'),
  sample('red-pepper', '红椒 Red pepper'),
  sample('banana', '香蕉 Banana'),
  sample('watermelon-slice', '西瓜 Watermelon slice'),
  // Scenes for printing, decoded on demand.
  sample('dancer', '舞者 Dancer', { scene: true }),
  sample('swimmer', '游泳的人 Swimmer', { scene: true }),
  sample('stair', '楼梯 Stair', { scene: true }),
  sample('ridges', '山 Ridges', { scene: true }),
  sample('pebbles', '石头 Pebbles', { scene: true }),
  sample('cloth', '红布 Red cloth', { scene: true }),
  sample('night-boat', '夜里的船 Night boat', { scene: true }),
  sample('snow-umbrella', '雪里的伞 Umbrella in snow', { scene: true }),
  // Main pictures for a poster, decoded on demand.
  sample('horse', '黑马 Black horse'),
  sample('long-coat', '大衣背影 Long coat'),
  sample('phone-off', '没挂好的电话 Phone off the hook'),
  sample('tulip', '快谢的郁金香 Fading tulip'),
  sample('runner', '奔跑 Runner', { scene: true }),
  sample('wave', '浪 Wave', { scene: true }),
]

/** What the UI shows about an image without holding its pixels (they live with the renderer). */
export type ToolImageInfo = Pick<ToolImage, 'key' | 'label' | 'href' | 'width' | 'height' | 'source'>

const images = new Map<string, ToolImage>()
const infos = new Map<string, ToolImageInfo>()
const sampleLoads = new Map<string, Promise<void>>()

export function getToolImage(key: string | undefined) {
  return key ? images.get(key) : undefined
}

export function toolImageInfo(image: ToolImageInfo): ToolImageInfo {
  return { key: image.key, label: image.label, href: image.href, width: image.width, height: image.height, source: image.source }
}

/** Info of an image this thread knows: one it decoded, or one the render worker told it about. */
export function getToolImageInfo(key: string | undefined): ToolImageInfo | undefined {
  if (!key) return undefined
  const known = images.get(key) ?? infos.get(key)
  if (known) return known
  // A sample the renderer has not decoded yet: everything the UI shows is known in advance.
  const listed = SAMPLE_IMAGES.find((item) => item.key === key)
  return listed ? { key, label: listed.label, href: listed.thumb, ...SAMPLE_SIZE, source: SAMPLE_SIZE } : undefined
}

export function registerToolImageInfo(info: ToolImageInfo) {
  infos.set(info.key, toolImageInfo(info))
}

/** Every full image this thread holds (samples, uploads and crops). */
export function listToolImages() {
  return [...images.values()]
}

export function registerToolImage(image: Omit<ToolImage, 'analysis' | 'source'> & { source?: ToolImage['source'] }) {
  const entry: ToolImage = {
    ...image,
    source: image.source ?? { width: image.width, height: image.height },
    analysis: downscale(image.pixels, ANALYSIS_MAX_SIDE),
  }
  images.set(entry.key, entry)
  return entry
}

/** Pixel size from a JPEG's frame header, without decoding it; undefined when there is none. */
export function jpegSize(bytes: Uint8Array): { width: number; height: number } | undefined {
  let at = 2
  while (at + 9 < bytes.length) {
    if (bytes[at] !== 0xff) return undefined
    const marker = bytes[at + 1]
    if (marker === 0xff) {
      at += 1
      continue
    }
    const length = (bytes[at + 2] << 8) | bytes[at + 3]
    // SOF0..SOF15, except DHT (C4), JPG (C8) and DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: (bytes[at + 5] << 8) | bytes[at + 6], width: (bytes[at + 7] << 8) | bytes[at + 8] }
    }
    at += 2 + length
  }
  return undefined
}

/**
 * A sample whose JPEG is decoded the first time a tool reads its pixels. Preparing a tool fetches
 * every core sample, but a render decodes only the photo it draws (about 0.15 s each), so the first
 * picture of a tool no longer waits for the samples it does not use.
 */
function lazySample(item: ToolImageSample, file: ArrayBuffer, cutoutFile?: ArrayBuffer): ToolImage {
  const bytes = new Uint8Array(file)
  let pixels: RasterImage | undefined
  let analysis: RasterImage | undefined
  let cutout: RasterImage | undefined
  const decode = () => (pixels ??= decodeJpegBytes(file))
  const size = jpegSize(bytes) ?? decode()
  return {
    key: item.key,
    label: item.label,
    href: `data:image/jpeg;base64,${bytesToBase64(bytes)}`,
    width: size.width,
    height: size.height,
    source: { width: size.width, height: size.height },
    get pixels() {
      return decode()
    },
    get analysis() {
      return (analysis ??= downscale(decode(), ANALYSIS_MAX_SIDE))
    },
    get cutout() {
      return cutoutFile && (cutout ??= decodeJpegBytes(cutoutFile))
    },
  }
}

const cutoutPath = ({ path }: ToolImageSample) => path.replace('samples/', 'samples/cutouts/')

function loadSample(item: ToolImageSample, loadAsset: ToolAssetLoader) {
  let pending = sampleLoads.get(item.key)
  if (!pending) {
    pending = Promise.all([loadAsset(item.path), item.scene ? undefined : loadAsset(cutoutPath(item))]).then(
      ([bytes, cutout]) => {
        images.set(item.key, lazySample(item, bytes, cutout))
      },
      (error: unknown) => {
        sampleLoads.delete(item.key)
        throw error
      },
    )
    sampleLoads.set(item.key, pending)
  }
  return pending
}

/** Loads the core samples once; each is decoded when first drawn (pure-JS JPEG decode, identical on every platform). */
export function loadSampleImages(loadAsset: ToolAssetLoader) {
  return Promise.all(SAMPLE_IMAGES.filter((item) => item.core).map((item) => loadSample(item, loadAsset))).then(() => undefined)
}

/** Loads every bundled sample (checks and scripts that sweep the whole library). */
export function loadAllSampleImages(loadAsset: ToolAssetLoader) {
  return Promise.all(SAMPLE_IMAGES.map((item) => loadSample(item, loadAsset))).then(() => undefined)
}

/** Loads the samples a request's inputs name and this thread has not decoded; undefined when there are none. */
export function loadSampleInputs(inputs: Record<string, string>, loadAsset: ToolAssetLoader): Promise<void> | undefined {
  const missing = SAMPLE_IMAGES.filter((item) => !images.has(item.key) && Object.values(inputs).includes(item.key))
  if (!missing.length) return undefined
  return Promise.all(missing.map((item) => loadSample(item, loadAsset))).then(() => undefined)
}
