import { useEffect, useState } from 'react'
import { drawThrough } from '../effects/browser'
import { drawSvg } from '../engine/drawSvg'
import { FINISHES, type FinishKind } from '../finish/finish'
import { effectPass } from '../page/effects'
import { pageDrawer } from '../page/render'
import { resolvePage } from '../page/resolve'
import type { AxisPage, ShapeColor, ShapeElement } from '../page/types'
import { tools } from '../tools'

const SIZE = 160
const SQUARE = 'M0 0H100V100H0Z'
const DISC = 'M50 0A50 50 0 0 1 50 100A50 50 0 0 1 50 0Z'

/** A disc with the finish: on a printed ground, or on what the finish needs to show. */
function swatch(kind: FinishKind): AxisPage {
  const shape = (id: string, d: string, fill: ShapeColor, inset: number): ShapeElement => ({ id, shape: [{ d, fill }], fit: 'stretch', frame: { x: inset, y: inset, w: 1600 - inset * 2, h: 1600 - inset * 2 } })
  const disc = { ...shape('disc', DISC, kind === 'uv' ? 'ink' : 'background', 260), finish: { kind } }
  const bare = kind === 'emboss' || kind === 'white'
  return {
    format: 'axis/2',
    canvas: '1:1',
    ...(kind === 'emboss' ? { paper: { kind: 'cotton' as const } } : kind === 'white' ? { finish: { kind: 'board' as const } } : {}),
    elements: [...(bare ? [] : [shape('ground', SQUARE, 'ink', 0)]), disc],
  }
}

async function draw(): Promise<Partial<Record<FinishKind, string>>> {
  const drawn: Partial<Record<FinishKind, string>> = {}
  const glass = document.createElement('canvas')
  for (const kind of Object.keys(FINISHES) as FinishKind[]) {
    const page = resolvePage(swatch(kind), tools)
    if (!('elements' in page)) continue
    const { print, finishes } = pageDrawer(page, {})(0)
    const raster = document.createElement('canvas')
    raster.width = raster.height = SIZE
    await drawSvg(raster.getContext('2d')!, print, SIZE, SIZE)
    const pass = effectPass(page, 0, finishes)
    const done = pass && (await drawThrough(raster, pass, () => glass))
    // The drawing buffer is gone once this turn of the browser is over, so it is read at once.
    if (done) drawn[kind] = done.toDataURL('image/webp', 0.9)
  }
  glass.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext()
  return drawn
}

let swatches: ReturnType<typeof draw> | undefined

/** A small picture of each finish, drawn by the page's own shader once and kept. */
export function useFinishSwatches() {
  const [pictures, setPictures] = useState<Partial<Record<FinishKind, string>>>({})
  useEffect(() => {
    let gone = false
    swatches ??= draw()
    swatches.then(
      (drawn) => !gone && setPictures(drawn),
      () => (swatches = undefined),
    )
    return () => {
      gone = true
    }
  }, [])
  return pictures
}
