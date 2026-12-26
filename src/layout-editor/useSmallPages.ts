import { useEffect, useRef } from 'react'
import { drawThrough } from '../effects/browser'
import type { EffectGlass } from '../effects/shader'
import { drawSvg } from '../engine/drawSvg'
import { effectPass } from '../page/effects'
import { pageDrawer } from '../page/render'
import type { ResolvedPage } from '../page/types'
import { getFace } from '../tools/layout/face'
import type { LayoutEditor } from './useLayoutEditor'

/** The small pages' long side in px, and how long the page rests before they are drawn again. */
const SMALL = 360
const REST = 200

export type Look = Pick<ResolvedPage, 'paper' | 'finish' | 'wear' | 'fold' | 'film'>

/** Draws the page small, once in every look; one canvas does them all, as a browser keeps only a few WebGL contexts. */
export function useSmallPages<K extends string>({ resolved, pictures, layers, dragging }: LayoutEditor, looks: Record<K, Look>) {
  const nodes = useRef<Partial<Record<K, HTMLCanvasElement | null>>>({})
  const glass = useRef<EffectGlass>(null)
  const { elements, palette, canvas, grid, overrides, effects, light, t } = resolved ?? {}
  const wanted = JSON.stringify(looks)
  useEffect(() => {
    if (!resolved || dragging) return
    let cancelled = false
    const timer = setTimeout(async () => {
      const page = { ...resolved, elements: resolved.elements.filter((element) => element.kind !== 'text' || getFace(element.text.face)) }
      const { print: svg, width, height, finishes, acrylics } = pageDrawer(page, pictures)(page.t)
      const raster = document.createElement('canvas')
      const scale = SMALL / Math.max(width, height)
      raster.width = Math.round(width * scale)
      raster.height = Math.round(height * scale)
      await drawSvg(raster.getContext('2d')!, svg, raster.width, raster.height)
      if (cancelled) return
      for (const [name, look] of Object.entries(JSON.parse(wanted)) as [K, Look][]) {
        const node = nodes.current[name]
        if (!node) continue
        const pass = effectPass({ ...page, paper: undefined, finish: undefined, wear: undefined, fold: undefined, film: undefined, ...look }, page.t, finishes, acrylics)
        const drawn = pass ? await drawThrough(raster, pass, () => (glass.current ??= document.createElement('canvas'))) : raster
        if (cancelled || !drawn) return
        node.width = raster.width
        node.height = raster.height
        node.getContext('2d')!.drawImage(drawn, 0, 0)
        node.dataset.drawn = 'true'
      }
      // Without WebGL the tiles stay empty and the panel says why.
    }, REST)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // `layers` stands for the faces, which live outside React; the page's own sheet counts only through `looks`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elements, palette, canvas, grid, overrides, effects, light, t, pictures, layers, dragging, wanted])
  return nodes
}
