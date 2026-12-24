/**
 * Renders a tool's output variety as a video: no UI, no camera, one poster after another.
 * Each cell plays its boot animation (when the tool has one) and holds; a burst of seeds on one
 * subject shows the seed axis. Frames go through ffmpeg's concat demuxer, so a held poster is one PNG.
 *
 * Usage: tsx scripts/demo/variation-reel.ts <outDir> [--intro <ui.mp4>]   (writes <outDir>/micrographics-variations.mp4)
 *
 * With --intro (the `micrographics-intro` UI scene, 1920 x 1200), the reel opens on that UI clip for context and
 * the posters follow in the same frame, centred at full height on the studio's canvas ground.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright'
import { findTool } from '../../src/tools'
import { buildToolRequest } from '../../src/tools/request'
import { readToolAsset } from '../toolAssets'
import { loadAllSampleImages } from '../../src/tools/image/store'

type Params = Record<string, string | number>
interface Cell {
  subject: string
  params: Params
  seed: number
  /** Seconds on screen, boot included. */
  hold: number
  boot: boolean
}

const args = process.argv.slice(2)
const introAt = args.indexOf('--intro')
const intro = introAt >= 0 ? args[introAt + 1] : undefined
const outDir = args.find((arg, i) => !arg.startsWith('--') && i !== introAt + 1) ?? 'demos/reel'
const tool = findTool('micrographics')
if (!tool) throw new Error('micrographics tool missing')

const FPS = 30
// The poster's own frame (4:5); with an intro, the video takes the intro's frame and centres the poster in it.
const WIDTH = 1080
const HEIGHT = 1350
const VIDEO = intro ? { width: 1920, height: 1200, ground: '#111111' } : undefined
const HOLD = intro ? 1 : 1.3
const BOOT_FRAMES = 14

const p = (flavor: string, layout: string, image: string, script: string, palette: string, density = 0.6): Params => ({
  'micro.flavor': flavor,
  'micro.layout': layout,
  'micro.image': image,
  'micro.script': script,
  'micro.density': density,
  'palette.preset': palette,
})

// Every adjacent pair differs in subject and in at least two other axes.
const main: Array<[string, Params, number]> = [
  ['table-lamp', p('label', 'corners', 'photo', 'en', 'studio-white'), 3],
  ['lantern', p('hud', 'corners', 'photo', 'en', 'hud-phosphor', 0.8), 5],
  ['chair', p('label', 'both', 'photo', 'mix', 'paper-moss', 0.5), 2],
  ['camera', p('hud', 'corners', 'pixel', 'en', 'hud-phosphor', 0.7), 4],
  ['donut', p('label', 'corners', 'dither', 'mix', 'studio-white'), 7],
  ['pendant', p('hud', 'both', 'photo', 'zh', 'night-brass', 0.5), 1],
  ['headphones', p('label', 'widget', 'photo', 'en', 'studio-white', 0.3), 6],
  ['sneaker', p('label', 'strip', 'halftone', 'en', 'signal-blue'), 9],
  ['boombox', p('hud', 'widget', 'photo', 'en', 'hud-phosphor', 0.8), 3],
  ['monstera', p('label', 'corners', 'halftone', 'zh', 'paper-moss', 0.8), 11],
  ['tin-robot', p('hud', 'both', 'pixel', 'mix', 'hud-phosphor', 0.6), 8],
  ['moka-pot', p('label', 'both', 'photo', 'zh', 'studio-white', 0.7), 5],
]
const burst = { subject: 'helmet', params: p('hud', 'corners', 'photo', 'mix', 'signal-blue', 0.7), seeds: [12, 13, 14, 15, 16, 17] }
const tail: Array<[string, Params, number]> = [
  ['pineapple', p('hud', 'corners', 'dither', 'zh', 'night-brass', 0.6), 4],
  ['croissant', p('label', 'widget', 'photo', 'mix', 'paper-moss', 0.6), 2],
  ['power-drill', p('hud', 'strip', 'photo', 'en', 'signal-blue', 0.3), 6],
  ['onigiri', p('label', 'both', 'dither', 'zh', 'studio-white', 0.7), 10],
  ['watermelon-slice', p('hud', 'widget', 'photo', 'en', 'hud-phosphor', 0.5), 3],
  ['tote-bag', p('label', 'corners', 'pixel', 'mix', 'night-brass', 0.9), 8],
  ['red-pepper', p('hud', 'both', 'photo', 'zh', 'hud-phosphor', 0.6), 5],
  ['table-lamp', p('hud', 'corners', 'photo', 'zh', 'hud-phosphor', 0.7), 1],
]

const cells: Cell[] = [
  ...main.map(([subject, params, seed]) => ({ subject, params, seed, hold: HOLD, boot: true })),
  ...burst.seeds.map((seed) => ({ subject: burst.subject, params: burst.params, seed, hold: 0.5, boot: false })),
  ...tail.map(([subject, params, seed], i) => ({ subject, params, seed, hold: i === tail.length - 1 ? 1.6 : HOLD, boot: true })),
]

await tool.prepare?.(readToolAsset)
await loadAllSampleImages(readToolAsset)
await mkdir(`${outDir}/frames`, { recursive: true })

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})
const frameSize = VIDEO ?? { width: WIDTH, height: HEIGHT, ground: '#000' }
const shown = VIDEO ? { width: Math.round((VIDEO.height * WIDTH) / HEIGHT), height: VIDEO.height } : { width: WIDTH, height: HEIGHT }
const page = await browser.newPage({ viewport: { width: frameSize.width, height: frameSize.height } })
await page.setContent(
  `<html><body style="margin:0;overflow:hidden;background:${frameSize.ground};display:grid;place-items:center;height:100vh"><img id="f" style="display:block;width:${shown.width}px;height:${shown.height}px"></body></html>`,
)

let index = 0
const list: string[] = []
async function frame(svg: string, seconds: number) {
  const file = `frames/${String(index++).padStart(5, '0')}.png`
  await page.evaluate(
    (src) =>
      new Promise<void>((resolve) => {
        const img = document.getElementById('f') as HTMLImageElement
        img.onload = () => img.decode().then(() => resolve())
        img.src = src
      }),
    `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`,
  )
  await page.screenshot({ path: `${outDir}/${file}` })
  list.push(`file '${file}'`, `duration ${seconds.toFixed(4)}`)
}

const ease = (t: number) => 1 - Math.pow(1 - t, 3)
let total = 0
for (const cell of cells) {
  await tool.prepareFor?.(cell.params, readToolAsset)
  const render = (boot: number) =>
    tool.run(buildToolRequest(tool, { seed: cell.seed, inputs: { subject: `sample:${cell.subject}` }, parameters: { ...cell.params, 'micro.boot': boot } })).svg
  const bootFrames = cell.boot ? BOOT_FRAMES : 0
  for (let i = 1; i <= bootFrames; i++) await frame(render(ease(i / bootFrames) * 0.999), 1 / FPS)
  await frame(render(1), cell.hold - bootFrames / FPS)
  total += cell.hold
  console.log(`${cell.subject} seed ${cell.seed}: ${total.toFixed(2)} s`)
}
await browser.close()
// The concat demuxer drops the last entry's duration unless the file is listed once more.
list.push(list[list.length - 2])
await writeFile(`${outDir}/list.txt`, list.join('\n'))
const out = `${outDir}/micrographics-variations.mp4`
const encode = ['-c:v', 'libx264', '-crf', '16', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart']
if (intro) {
  // The UI clip, then the posters: both scaled to one frame and rate, joined by the concat filter.
  const reel = `${outDir}/reel-only.mp4`
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', `${outDir}/list.txt`, '-vf', `fps=${FPS},format=yuv420p`, ...encode, reel])
  const fit = `scale=${frameSize.width}:${frameSize.height},fps=${FPS},format=yuv420p,setsar=1`
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', intro, '-i', reel, '-filter_complex', `[0:v]${fit}[a];[1:v]${fit}[b];[a][b]concat=n=2:v=1:a=0[v]`, '-map', '[v]', ...encode, out])
} else {
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', `${outDir}/list.txt`, '-vf', `fps=${FPS},format=yuv420p`, ...encode, out])
}
console.log(`wrote ${out} (${total.toFixed(1)} s of posters${intro ? ' after the UI intro' : ''})`)
