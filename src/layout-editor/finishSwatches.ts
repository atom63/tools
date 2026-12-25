import { useEffect, useState } from 'react'
import { ACRYLIC_KINDS, type AcrylicKind } from '../acrylic/acrylic'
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

/** Type and a bar with the acrylic over most of them, so that what it does to them shows. */
function acrylicSwatch(kind: AcrylicKind): AxisPage {
  // Marks are fine: they show on black, on a sheet so large that a part of it fills the tile.
  const marked = kind === 'scratched' || kind === 'handled'
  const [from, across] = marked ? [-1300, 4200] : [300, 1100]
  const shape = (id: string, d: string, fill: ShapeColor, x: number, y: number, w: number, h: number): ShapeElement => ({ id, shape: [{ d, fill }], fit: 'stretch', frame: { x, y, w, h } })
  return {
    format: 'axis/2',
    canvas: '1:1',
    elements: [
      shape('ground', SQUARE, marked ? 'ink' : 'background', 0, 0, 1600, 1600),
      shape('disc', DISC, 'accent', 780, 120, 700, 700),
      ...[0, 1, 2].map((row) => shape(`bar-${row}`, SQUARE, marked ? 'background' : 'ink', 120, 880 + row * 210, [1200, 900, 1060][row], 90)),
      { ...shape('sheet', SQUARE, kind === 'tinted' ? '#1f9dff' : 'background', from, from, across, across), acrylic: { kind, ...(marked ? { scratches: kind === 'handled' ? 0.3 : 2, prints: kind === 'handled' ? 2 : 0 } : {}) } },
    ],
  }
}

async function draw<K extends string>(kinds: readonly K[], swatch: (kind: K) => AxisPage): Promise<Partial<Record<K, string>>> {
  const drawn: Partial<Record<K, string>> = {}
  const glass = document.createElement('canvas')
  for (const kind of kinds) {
    const page = resolvePage(swatch(kind), tools)
    if (!('elements' in page)) continue
    const { print, finishes, acrylics } = pageDrawer(page, {})(0)
    const raster = document.createElement('canvas')
    raster.width = raster.height = SIZE
    await drawSvg(raster.getContext('2d')!, print, SIZE, SIZE)
    const pass = effectPass(page, 0, finishes, acrylics)
    const done = pass && (await drawThrough(raster, pass, () => glass))
    // The drawing buffer is gone once this turn of the browser is over, so it is read at once.
    if (done) drawn[kind] = done.toDataURL('image/webp', 0.9)
  }
  glass.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext()
  return drawn
}

/** Small pictures of each kind, drawn by the page's own shader once and kept. */
function swatchesOf<K extends string>(kinds: readonly K[], swatch: (kind: K) => AxisPage) {
  let swatches: ReturnType<typeof draw<K>> | undefined
  return function useSwatches() {
    const [pictures, setPictures] = useState<Partial<Record<K, string>>>({})
    useEffect(() => {
      let gone = false
      swatches ??= draw(kinds, swatch)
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
}

export const useFinishSwatches = swatchesOf(Object.keys(FINISHES) as FinishKind[], swatch)
export const useAcrylicSwatches = swatchesOf(ACRYLIC_KINDS, acrylicSwatch)
