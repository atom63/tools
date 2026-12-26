import { useEffect, useState } from 'react'
import { resolvePage } from '../page/resolve'
import type { AxisPage } from '../page/types'
import { RATIO_SIZES } from '../tools/ratios'
import { tools } from '../tools'
import { drawPagePictures } from './sheetPictures'
import { pageCanvas } from './usePagePicture'

/** Long side of the drawing unless it is told, px: twice what a card in the conversation shows it at. */
const SIDE = 400

interface Drawing {
  src: Promise<string>
  wanted: number
  stop: AbortController
}
/** Drawings by page and size: versions side by side begin as one and the same poster, which is drawn once. */
const drawings = new WeakMap<AxisPage, Map<number, Drawing>>()

/** The drawing of a page; it is given up when the last who wanted it has left before it was there. */
function drawing(page: AxisPage, side: number) {
  const sizes = drawings.get(page) ?? new Map<number, Drawing>()
  drawings.set(page, sizes)
  let entry = sizes.get(side)
  if (!entry) {
    const stop = new AbortController()
    const draw = async () => {
      const resolved = resolvePage(page, tools)
      if (!('elements' in resolved)) throw new Error('not a page')
      const canvas = await pageCanvas(resolved, await drawPagePictures(resolved, stop.signal), side)
      return canvas.toDataURL('image/jpeg', 0.85)
    }
    entry = { src: draw(), wanted: 0, stop }
    sizes.set(side, entry)
  }
  const mine = entry
  mine.wanted += 1
  return {
    src: mine.src,
    leave: () => {
      mine.wanted -= 1
      if (mine.wanted) return
      mine.stop.abort()
      sizes.delete(side)
    },
  }
}

/** A small picture of a page, as its export draws it; its box has the page's shape before the drawing is in, and a changed page keeps the last drawing (`data-late`) until its own is there. */
export function PageThumb({ page, label, side = SIDE }: { page: AxisPage; label: string; side?: number }) {
  const [drawn, setDrawn] = useState<{ page: AxisPage; src: string }>()
  useEffect(() => {
    let gone = false
    const { src, leave } = drawing(page, side)
    src.then(
      (src) => {
        if (!gone) setDrawn({ page, src })
      },
      // No drawing: the box stays empty beside the words, which say the same.
      () => {
        if (!gone) setDrawn(undefined)
      },
    )
    return () => {
      gone = true
      leave()
    }
  }, [page, side])
  const { width, height } = RATIO_SIZES[page.canvas ?? '4:5']
  return drawn ? <img className="page-thumb" data-late={drawn.page !== page || undefined} src={drawn.src} alt={label} width={width} height={height} /> : <canvas className="page-thumb" width={width} height={height} role="img" aria-label={label} />
}
