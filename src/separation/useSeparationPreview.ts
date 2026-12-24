import { useEffect, useRef, useState } from 'react'
import { encodePng, rasterizeSvg, separatedPreview } from './browser'
import type { SeparationOptions } from './separate'

/**
 * The overprint preview of `svg` at canvas size, as an object URL; undefined while separation is off.
 * The newest request wins: an older result that arrives late is dropped, and every replaced URL is revoked.
 */
export function useSeparationPreview(svg: string | undefined, width: number, height: number, options: SeparationOptions | null): string | undefined {
  const [url, setUrl] = useState<string>()
  const latest = useRef(0)
  useEffect(() => {
    if (!svg || !options) return
    const id = ++latest.current
    // A newer setting drops this one while it still waits in the queue, so a drag never piles up work ahead of the stage.
    const controller = new AbortController()
    void (async () => {
      const raster = await rasterizeSvg(svg, width, height)
      if (controller.signal.aborted) return
      // Separated in a render worker, so a slider drag stays smooth while the preview catches up.
      const preview = await separatedPreview(raster, options, controller.signal)
      if (id !== latest.current) return
      const blob = await encodePng(preview)
      if (id !== latest.current) return
      const next = URL.createObjectURL(blob)
      setUrl((previous) => {
        if (previous) URL.revokeObjectURL(previous)
        return next
      })
    })().catch(() => undefined)
    return () => controller.abort()
  }, [svg, width, height, options])
  useEffect(
    () => () => {
      latest.current += 1
      setUrl((previous) => {
        if (previous) URL.revokeObjectURL(previous)
        return undefined
      })
    },
    [],
  )
  return options ? url : undefined
}
