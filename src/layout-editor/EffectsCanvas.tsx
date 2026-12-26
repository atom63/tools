import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { drawThrough } from '../effects/browser'
import type { EffectGlass } from '../effects/shader'
import { drawSvg } from '../engine/drawSvg'
import { effectPass } from '../page/effects'
import { pageSeparation } from '../page/plates'
import { pageDrawer, type Frame, type Picture } from '../page/render'
import type { ResolvedPage } from '../page/types'
import { separatedPreview } from '../separation/browser'
import { getFace } from '../tools/layout/face'
import { frameCount } from '../tools/timeline'
import { backCanvas } from './sheetPictures'

interface EffectsCanvasProps {
  /** The side of the page in view. */
  page: ResolvedPage
  /** Both sides: what is on the back shows through the folds. */
  whole: ResolvedPage
  pictures: Record<string, Picture>
  /** The drawings, at this frame, of the pictures that change inside. */
  frames: Record<string, Frame>
  /** Changes when the page is placed again: more of its faces or pictures are in. */
  placed: unknown
  frame: number
  /** The sheet lies open although the page is folded: a hand is on it. */
  open: boolean
  playing: boolean
  /** A finger drags something: a phone draws fewer px, so that the page keeps up with it. */
  quick?: boolean
  /** Where the page lies on the canvas, screen px. */
  at: { x: number; y: number; w: number; h: number }
  /** It shows the page now, as it was `placed`, or cannot. */
  onShown: (shown: boolean, placed?: unknown) => void
}

/** The back of a page, drawn once at each scale. */
function drawnBack(page: ResolvedPage, pictures: Record<string, Picture>) {
  const drawn = new Map<number, ReturnType<typeof backCanvas>>()
  return (scale: number) => {
    const canvas = drawn.get(scale) ?? backCanvas(page, pictures, scale)
    drawn.set(scale, canvas)
    // One that failed, as when the graphics card is taken away, is drawn again.
    canvas.catch(() => drawn.delete(scale))
    return canvas
  }
}

/** Share of the page's own px while it plays or a finger drags; at rest it is drawn whole, as the export is, and the browser scales it. */
const PLAYING = 0.5

/** The page through its effects or as its plates print it, under the hand's marks. A frame that comes while one is drawn waits, and only the last one does. */
export function EffectsCanvas({ page, whole, pictures, frames, placed, frame, open, playing, quick, at, onShown }: EffectsCanvasProps) {
  const glass = useRef<EffectGlass>(null)
  const pump = useRef<{ next?: { draw: () => Promise<void>; placed: unknown }; busy: boolean; raster?: HTMLCanvasElement; drawn?: string }>({ busy: false })
  const [restored, setRestored] = useState(0)
  const draw = useMemo(
    () => pageDrawer({ ...page, elements: page.elements.filter((element) => element.kind !== 'text' || getFace(element.text.face)) }, pictures),
    // `placed` stands for the faces, which live outside React.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [page, pictures, placed],
  )

  /** The back stays as it is while the page folds, so it is drawn once. */
  const behind = useMemo(
    () => drawnBack(whole, pictures),
    // `placed` stands for the faces, which live outside React.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [whole, pictures, placed],
  )

  useEffect(() => {
    const state = pump.current
    const paint = async () => {
      const t = frame / frameCount(page.timeline)
      const { print: svg, width, height, finishes, acrylics } = draw(t, frames)
      const pass = effectPass(open ? { ...page, fold: undefined } : whole, t, finishes, acrylics)
      if (!glass.current) return
      const scale = playing || quick ? PLAYING : 1
      const separation = pageSeparation(page, scale)
      const wanted = `${scale}${separation ? JSON.stringify(separation) : ''}${svg}`
      const raster = (state.raster ??= document.createElement('canvas'))
      // Where only the effects move, the page under them is drawn once.
      if (state.drawn !== wanted) {
        state.drawn = undefined
        raster.width = Math.round(width * scale)
        raster.height = Math.round(height * scale)
        const context = raster.getContext('2d', { willReadFrequently: !!separation })!
        await drawSvg(context, svg, raster.width, raster.height)
        if (separation) {
          const { data } = await separatedPreview({ width: raster.width, height: raster.height, data: context.getImageData(0, 0, raster.width, raster.height).data }, separation)
          context.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, raster.width, raster.height), 0, 0)
        }
        state.drawn = wanted
      }
      if (!glass.current) return
      if (pass) await drawThrough(raster, pass, () => glass.current, open ? undefined : await behind(scale))
      else {
        glass.current.width = raster.width
        glass.current.height = raster.height
        glass.current.getContext('2d')!.drawImage(raster, 0, 0)
      }
    }
    state.next = { draw: paint, placed }
    async function run() {
      if (state.busy) return
      state.busy = true
      while (state.next) {
        const { next } = state
        state.next = undefined
        try {
          await next.draw()
          onShown(true, next.placed)
        } catch {
          onShown(false, next.placed)
        }
      }
      state.busy = false
    }
    void run()
  }, [draw, behind, page, whole, placed, frame, frames, open, playing, quick, restored, onShown])

  useEffect(() => {
    const node = glass.current
    const state = pump.current
    if (!node) return
    const lost = (event: Event) => event.preventDefault()
    const back = () => setRestored((count) => count + 1)
    node.addEventListener('webglcontextlost', lost)
    node.addEventListener('webglcontextrestored', back)
    return () => {
      state.next = undefined
      node.removeEventListener('webglcontextlost', lost)
      node.removeEventListener('webglcontextrestored', back)
      onShown(false)
    }
  }, [onShown])

  return (
    <canvas
      ref={glass}
      className="layout-canvas__effects"
      // Folding leaves the colours out itself; lying open, the page shows what will be left.
      data-mono={(open && page.mono) || undefined}
      // eslint-disable-next-line atom63/no-inline-style -- where the page lies changes with every zoom and pan
      style={{ '--page-x': `${at.x}px`, '--page-y': `${at.y}px`, '--page-w': `${at.w}px`, '--page-h': `${at.h}px` } as CSSProperties}
      aria-hidden
    />
  )
}
