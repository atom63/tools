import { useEffect, useState } from 'react'
import { resolvePage } from '../page/resolve'
import type { AxisPage } from '../page/types'
import { RATIO_SIZES } from '../tools/ratios'
import { tools } from '../tools'
import { drawPagePictures } from './sheetPictures'
import { pageCanvas } from './usePagePicture'

/** Long side of the drawing unless it is told, px: twice what a card in the conversation shows it at. */
const SIDE = 400

/** A small picture of a page, as its export draws it; its box has the page's shape before the drawing is in. */
export function PageThumb({ page, label, side = SIDE }: { page: AxisPage; label: string; side?: number }) {
  const [src, setSrc] = useState<string>()
  useEffect(() => {
    const controller = new AbortController()
    const resolved = resolvePage(page, tools)
    if (!('elements' in resolved)) return
    drawPagePictures(resolved, controller.signal)
      .then((pictures) => pageCanvas(resolved, pictures, side))
      .then(
        (canvas) => {
          if (!controller.signal.aborted) setSrc(canvas.toDataURL('image/jpeg', 0.85))
        },
        // No drawing: the box stays empty beside the words, which say the same.
        () => undefined,
      )
    return () => controller.abort()
  }, [page, side])
  const { width, height } = RATIO_SIZES[page.canvas ?? '4:5']
  return src ? <img className="page-thumb" src={src} alt={label} width={width} height={height} /> : <canvas className="page-thumb" width={width} height={height} role="img" aria-label={label} />
}
