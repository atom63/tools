import type { ToolOutput, ToolRunRequest } from '../tools/types'
import { isAbort, renderPool, type RenderLane, type RenderTicket } from './pool'

/**
 * Tool outputs by request, shared by the stage, playback, the loop export and the grids.
 * A frame played once is a cache hit the next time round the loop, and an export of a
 * loop that was just played reuses its frames. Bounded by SVG size.
 */

const MAX_CACHED_CHARS = 96 * 1024 * 1024

const cache = new Map<string, ToolOutput>()
const running = new Map<string, RenderTicket<ToolOutput>>()
let cachedChars = 0

/** Rough size of an output in SVG characters: a draw list costs about as much as its numbers. */
function weight(output: ToolOutput) {
  return output.svg.length + (output.scene?.glyphs.length ?? 0) * 8
}

export function outputKey(toolId: string, request: ToolRunRequest) {
  return `${toolId}|${JSON.stringify(request)}`
}

export function cachedOutput(key: string) {
  const hit = cache.get(key)
  if (hit) {
    // Most recently used goes last, so eviction drops the oldest.
    cache.delete(key)
    cache.set(key, hit)
  }
  return hit
}

function remember(key: string, output: ToolOutput) {
  if (cache.has(key)) return
  cache.set(key, output)
  cachedChars += weight(output)
  for (const [oldKey, old] of cache) {
    if (cachedChars <= MAX_CACHED_CHARS) break
    cache.delete(oldKey)
    cachedChars -= weight(old)
  }
}

/**
 * The output for a request: from the cache, from a render already on its way (moved up to
 * `lane` if that is more urgent), or from a new render.
 */
export function renderOutput(toolId: string, request: ToolRunRequest, options: { lane: RenderLane; signal?: AbortSignal; key?: string }): Promise<ToolOutput> {
  const key = options.key ?? outputKey(toolId, request)
  const hit = cachedOutput(key)
  if (hit) return Promise.resolve(hit)
  const pending = running.get(key)
  if (pending) {
    // A more urgent caller takes the render over: the first caller's signal no longer drops it.
    pending.promote(options.lane)
    // If the first caller still drops it, this caller asks again on its own account.
    return pending.promise.catch((error: unknown) => {
      if (isAbort(error) && !options.signal?.aborted) return renderOutput(toolId, request, options)
      throw error
    })
  }
  const ticket = renderPool().schedule({ type: 'run', toolId, request }, { lane: options.lane, signal: options.signal })
  running.set(key, ticket)
  ticket.promise.then(
    (output) => {
      running.delete(key)
      remember(key, output)
    },
    () => running.delete(key),
  )
  return ticket.promise
}
