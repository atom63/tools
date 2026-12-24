import { useEffect, useMemo, useRef, useState } from 'react'
import { cachedOutput, outputKey, renderOutput } from '../render/outputs'
import { isAbort, renderPool } from '../render/pool'
import { registerToolImageInfo } from '../tools/image/store'
import type { ToolOutput, ToolRunRequest } from '../tools/types'

function message(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Loads a tool's assets in the render worker (and tells this thread about its sample images).
 * Returns the id of the tool that is ready, and an error if its assets failed to load.
 */
export function useToolPrepare(toolId: string) {
  const [ready, setReady] = useState<{ toolId?: string; error?: string }>({})
  useEffect(() => {
    let cancelled = false
    renderPool()
      .run({ type: 'prepare', toolId }, { lane: 0 })
      .then(
        (infos) => {
          infos.forEach(registerToolImageInfo)
          if (!cancelled) setReady({ toolId })
        },
        (error: unknown) => {
          if (!cancelled) setReady({ error: message(error) })
        },
      )
    return () => {
      cancelled = true
    }
  }, [toolId])
  return ready
}

/**
 * The picture for a request, rendered off the main thread. Until a new picture arrives the
 * last one of the same tool stays up, so a slider drag never blanks the stage; requests that
 * were overtaken while waiting in the queue are dropped, so only the newest setting starts.
 * A render that was already running when it was overtaken still finishes, and its picture is
 * shown if nothing newer has arrived: during playback of a tool slower than the frame rate
 * the stage then keeps moving at the speed the worker manages, instead of freezing until a
 * frame happens to finish before the playhead moves on. Another tool's picture is never
 * shown: after a tool switch the stage is empty until the new tool's arrives.
 */
export function useToolOutput(toolId: string, request: ToolRunRequest, enabled: boolean) {
  const key = useMemo(() => (enabled ? outputKey(toolId, request) : undefined), [enabled, toolId, request])
  const [shown, setShown] = useState<{ key: string; toolId: string; output: ToolOutput; order: number }>()
  const [error, setError] = useState<string>()
  const asked = useRef(0)
  const hit = key ? cachedOutput(key) : undefined

  useEffect(() => {
    if (!key || hit) return
    const order = ++asked.current
    const controller = new AbortController()
    renderOutput(toolId, request, { lane: 0, signal: controller.signal, key }).then(
      (output) => {
        // An overtaken render still counts, unless a newer request's picture got here first.
        setShown((current) => (current && current.order > order ? current : { key, toolId, output, order }))
        if (!controller.signal.aborted) setError(undefined)
      },
      (caught: unknown) => {
        if (!controller.signal.aborted && !isAbort(caught)) setError(message(caught))
      },
    )
    return () => controller.abort()
    // The key describes toolId and request; hit only matters for the key it was read with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const kept = shown?.toolId === toolId ? shown : undefined
  return { output: hit ?? kept?.output, pending: Boolean(key) && !hit && kept?.key !== key, error }
}
