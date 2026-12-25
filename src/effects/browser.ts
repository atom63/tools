import { fetchToolAsset } from '../tools/assets'
import { drawSvg } from '../engine/drawSvg'
import { drawEffects, layEffects, type EffectGlass, type EffectMasks, type EffectPass, type EffectPlates } from './shader'

/** One for all exports: a browser keeps only a few WebGL contexts. */
const kept: { glass?: EffectGlass } = {}

const plates: EffectPlates = {}
const loads: Record<string, Promise<void> | undefined> = {}

/** Loads the pictures a pass reads, each once. */
async function loadPlates({ steps }: EffectPass) {
  await Promise.all(
    steps.flatMap(({ plate }) =>
      !plate || plates[plate]
        ? []
        : (loads[plate] ??= fetchToolAsset(`materials/${plate}.jpg`)
            .then(async (bytes) => {
              plates[plate] = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }))
            })
            .finally(() => delete loads[plate])),
    ),
  )
}

/** The masks drawn last, by size and SVG: the page on the canvas, its small picture and the looks in a panel take turns. */
const drawn = new Map<string, HTMLCanvasElement>()
const DRAWN = 4
/** The most px of a mask that is kept: a large export draws its masks once and lets them go. */
const KEPT_PX = 6e6

/** Draws the masks a pass reads at the size of its picture. */
async function drawMasks({ steps }: EffectPass, { width, height }: HTMLCanvasElement): Promise<EffectMasks> {
  const masks: EffectMasks = {}
  for (const svg of steps.flatMap(({ mask, over }) => [mask?.svg, over])) {
    if (!svg || masks[svg]) continue
    const key = `${width} ${height} ${svg}`
    let canvas = drawn.get(key)
    if (!canvas) {
      canvas = Object.assign(document.createElement('canvas'), { width, height })
      await drawSvg(canvas.getContext('2d')!, svg, width, height)
    }
    drawn.delete(key)
    if (width * height <= KEPT_PX) drawn.set(key, canvas)
    masks[svg] = canvas
  }
  for (const key of [...drawn.keys()].slice(0, -DRAWN)) drawn.delete(key)
  return masks
}

/** Draws a picture through the effects onto a canvas of its own; `glass` is asked for once the plates are in, and may be gone by then. */
export async function drawThrough(source: HTMLCanvasElement, pass: EffectPass, glass: () => EffectGlass | null, back?: HTMLCanvasElement) {
  const [masks] = await Promise.all([drawMasks(pass, source), loadPlates(pass)])
  const onto = glass()
  return onto ? drawEffects(source, pass, onto, plates, masks, back) : undefined
}

/** Draws the effects over what is on a 2D canvas, in place; `back` is the other side of a page that folds. */
export async function applyEffects(canvas: HTMLCanvasElement, pass: EffectPass, back?: HTMLCanvasElement) {
  const [masks] = await Promise.all([drawMasks(pass, canvas), loadPlates(pass)])
  for (let tries = 0; tries < 3; tries += 1) if (layEffects(canvas, pass, kept, drawEffects, plates, masks, back)) return
  throw new Error('The browser took the graphics card away; try again.')
}

let supported: boolean | undefined
export function effectsSupported() {
  return (supported ??= !!document.createElement('canvas').getContext('webgl2'))
}
