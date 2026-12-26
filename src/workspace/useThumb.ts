import { useEffect, useState } from 'react'
import { svgDataUrl } from '../engine/render'
import { drawPagePictures } from '../layout-editor/sheetPictures'
import { pageCanvas } from '../layout-editor/usePagePicture'
import { resolvePage } from '../page/resolve'
import { tools } from '../tools'
import { makeToolCanvas } from '../tools/canvas'
import { RATIO_SIZES } from '../tools/ratios'
import { onWorkspaceChange, type WorkspaceEntry } from './api'
import { openWorkspaceConfig, renderStill } from './load'
import { readPageFile } from './pageFile'

const THUMB_WIDTH = 480

export type Thumb = { src: string; missing: boolean } | { error: string }

/** A page's still at thumbnail size, as its export draws it. */
async function pageThumb(path: string, signal: AbortSignal): Promise<Thumb> {
  const { page, missing } = await readPageFile(path)
  const resolved = resolvePage(page, tools)
  if (!('elements' in resolved)) throw new Error('cannot be drawn')
  const canvas = await pageCanvas(resolved, await drawPagePictures(resolved, signal), THUMB_WIDTH)
  return { src: canvas.toDataURL('image/jpeg', 0.8), missing: missing.length > 0 }
}

async function toolThumb(path: string, signal: AbortSignal): Promise<Thumb> {
  const opened = await openWorkspaceConfig(path)
  const full = RATIO_SIZES[opened.ratio]
  const height = Math.round((THUMB_WIDTH * full.height) / full.width)
  const still = await renderStill(opened, { canvas: makeToolCanvas(THUMB_WIDTH, height, opened.tool.canvas?.marginRatio ?? 0.08), lane: 2, signal })
  return { src: svgDataUrl(still.svg), missing: opened.missing.length > 0 }
}

/** The last still of each configuration, so that a list of them is there at once when it is opened again. */
const drawnThumbs = new Map<string, { thumb: Thumb; of: number; stale?: true }>()
let listening = false

/** Any file may be a photo, or a picture's source, of the others: once one changes they are drawn again when next shown. */
function listen() {
  if (listening) return
  listening = true
  onWorkspaceChange(() => {
    for (const [path, drawn] of drawnThumbs) drawnThumbs.set(path, { ...drawn, stale: true })
  })
}

/** One configuration's still at thumbnail size; re-rendered when the file changes (its `mtime`). */
export function useThumb(entry: WorkspaceEntry): { thumb?: Thumb; of?: number } {
  const [drawnThumb, setDrawnThumb] = useState<{ thumb?: Thumb; of?: number }>(() => drawnThumbs.get(entry.path) ?? {})
  useEffect(() => {
    if (entry.error) return
    listen()
    const drawn = drawnThumbs.get(entry.path)
    if (drawn?.of === entry.mtime && !drawn.stale) return
    const controller = new AbortController()
    const setThumb = (thumb: Thumb) => setDrawnThumb({ thumb, of: entry.mtime })
    ;(entry.page ? pageThumb : toolThumb)(entry.path, controller.signal)
      .then((drawn) => {
        if (controller.signal.aborted) return
        // One without its photo is drawn again: the photo may be there by then.
        if ('src' in drawn && !drawn.missing) drawnThumbs.set(entry.path, { thumb: drawn, of: entry.mtime })
        setThumb(drawn)
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) setThumb({ error: caught instanceof Error ? caught.message : String(caught) })
      })
    return () => controller.abort()
  }, [entry.path, entry.mtime, entry.error, entry.page])
  return entry.error ? { thumb: { error: entry.error } } : drawnThumb
}
