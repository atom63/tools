import { useEffect } from 'react'
import { applyEffects, effectsSupported } from '../effects/browser'
import { writePagePicture } from '../lib/keptPages'
import { effectPass } from '../page/effects'
import { pageSeparation } from '../page/plates'
import { renderPage, sideOf, type Picture } from '../page/render'
import type { ResolvedPage } from '../page/types'
import { rasterise } from '../render/rasterise'
import { separatedFrameSvg } from '../separation/browser'
import { backCanvas } from './sheetPictures'
import { framesAt } from './usePagePictures'
import type { LayoutEditor } from './useLayoutEditor'

/** Long side of a page's picture in the lists, px: about twice what the home page shows it at. */
const SIDE = 480
/** How long a page rests before its picture is drawn, ms. */
const REST = 500

/** The front of a page as its export draws it, `side` px long: its effects, paper and folds too. */
export async function pageCanvas(page: ResolvedPage, pictures: Record<string, Picture>, side = SIDE): Promise<HTMLCanvasElement> {
  const { print: svg, width, height, finishes, acrylics } = renderPage(sideOf(page, 'front'), pictures, { frames: await framesAt(page, page.t) })
  const scale = side / Math.max(width, height)
  const [w, h] = [Math.round(width * scale), Math.round(height * scale)]
  const separation = pageSeparation(page, scale)
  const canvas = await rasterise(separation ? await separatedFrameSvg(svg, w, h, separation) : svg, w, h)
  const pass = effectPass(page, page.t, finishes, acrylics)
  if (pass && effectsSupported()) await applyEffects(canvas, pass, page.fold && (await backCanvas(page, pictures, scale)))
  return canvas
}

/** Draws the page's small picture once it rests, for the list of pages, when it is `listed`; not while the editor is in one of its sheets. */
export function usePagePicture({ id, whole, inside, pictures, settled, dragging, previewing }: LayoutEditor, listed: boolean) {
  const resolved = listed && inside.element === undefined ? whole : undefined
  useEffect(() => {
    if (!resolved || !settled || dragging || previewing) return
    let stopped = false
    const timer = window.setTimeout(async () => {
      try {
        const canvas = await pageCanvas(resolved, pictures)
        if (!stopped) writePagePicture(id, canvas.toDataURL('image/jpeg', 0.7))
      } catch {
        // The list then keeps the picture it has.
      }
    }, REST)
    return () => {
      stopped = true
      window.clearTimeout(timer)
    }
  }, [id, resolved, pictures, settled, dragging, previewing])
}
