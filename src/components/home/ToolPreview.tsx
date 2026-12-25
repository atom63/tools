import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../../i18n/context'
import { renderOutput } from '../../render/outputs'
import { renderPool } from '../../render/pool'
import { rasterise } from '../../render/rasterise'
import { makeToolCanvas } from '../../tools/canvas'
import { startOf, type ToolCatalogEntry } from '../../tools/catalog'
import { buildToolRequest, defaultToolParameters } from '../../tools/request'
import { evaluateTimeline, type Timeline } from '../../tools/timeline'
import type { ToolDefinition } from '../../tools/types'
import { FPS, type Frames } from './loop'
import { LoopCanvas } from './LoopCanvas'

/** Preview loops: small frames, rendered once per tool and kept for the visit. */
const WIDTH = 480
const FRAMES = 24
const cache = new Map<string, Frames>()

const frameCount = (entry: ToolCatalogEntry) => (entry.preview ? FRAMES : 1)

function previewTimeline(entry: ToolCatalogEntry, parameters: ReturnType<typeof defaultToolParameters>): Timeline {
  const { preview } = entry
  if (!preview) return { seconds: 2, fps: FPS, tracks: [] }
  return {
    seconds: 2,
    fps: FPS,
    tracks: [
      {
        target: preview.parameterId,
        keys: [
          { t: 0, value: parameters[preview.parameterId] ?? 0, ease: 'smooth' },
          { t: 0.5, value: preview.to, ease: 'smooth' },
        ],
      },
    ],
  }
}

/**
 * Renders the first `count` frames of a tool's loop as it starts, at a small canvas. Every frame is
 * an ordinary tool run, so the preview is what the tool makes, not a recording. Frames render in the worker
 * pool a few at a time and land in order; the first one is the tool's still.
 */
async function renderFrames(tool: ToolDefinition, entry: ToolCatalogEntry, count: number, signal: AbortSignal, onFrame: (state: Frames) => void) {
  const { preset, inputs } = startOf(tool)
  const parameters = { ...defaultToolParameters(tool), ...preset?.parameters }
  const timeline = previewTimeline(entry, parameters)
  const full = tool.canvas ?? { width: 1600, height: 1600, marginRatio: 0.08 }
  const height = Math.round((WIDTH * full.height) / full.width)
  const canvas = makeToolCanvas(WIDTH, height, full.marginRatio ?? 0.08)
  const start = cache.get(tool.id)?.frames.length ?? 0
  const frame = (index: number) => {
    const at = evaluateTimeline(tool, timeline, { seed: 1, parameters }, index / frameCount(entry))
    return renderOutput(tool.id, buildToolRequest(tool, { seed: at.seed, inputs: { ...preset?.inputs, ...inputs }, parameters: at.parameters, canvas }), { lane: 2, signal })
  }
  const ahead = renderPool().parallelism * 2
  const queued = new Map<number, ReturnType<typeof frame>>()
  for (let index = start; index < count; index += 1) {
    for (let next = index; next < Math.min(count, index + ahead); next += 1) {
      if (queued.has(next)) continue
      const pending = frame(next)
      pending.catch(() => undefined)
      queued.set(next, pending)
    }
    const { svg } = await queued.get(index)!
    const bitmap = await createImageBitmap(await rasterise(svg, WIDTH, height))
    if (signal.aborted) return
    const state = { frames: [...(cache.get(tool.id)?.frames ?? []), bitmap], width: WIDTH, height }
    cache.set(tool.id, state)
    onFrame(state)
  }
}

/** What a tool starts from as a picture, drawn once it is near the screen. `playing` runs its loop, rendered the first time it is asked for. */
export function ToolPreview({ tool, entry, playing = false }: { tool: ToolDefinition; entry: ToolCatalogEntry; playing?: boolean }) {
  const { t } = useI18n()
  const root = useRef<HTMLSpanElement>(null)
  const [state, setState] = useState(() => cache.get(tool.id))
  const [near, setNear] = useState(false)
  const [error, setError] = useState<string>()
  const total = frameCount(entry)
  const moving = playing && total > 1 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const wanted = moving ? total : near ? 1 : 0

  useEffect(() => {
    const node = root.current
    if (!node || near) return
    const observer = new IntersectionObserver((items) => items.some((item) => item.isIntersecting) && setNear(true), { rootMargin: '200px' })
    observer.observe(node)
    return () => observer.disconnect()
  }, [near])

  useEffect(() => {
    if ((cache.get(tool.id)?.frames.length ?? 0) >= wanted) return
    const controller = new AbortController()
    renderFrames(tool, entry, wanted, controller.signal, setState).catch((caught: unknown) => {
      if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : String(caught))
    })
    return () => controller.abort()
  }, [tool, entry, wanted])

  const drawn = state?.frames.length ?? 0
  return (
    <span ref={root} className="tool-preview" data-loading={drawn < Math.max(1, wanted) || undefined} data-playing={(moving && drawn === total) || undefined}>
      {state ? <LoopCanvas {...state} total={total} moving={moving} /> : null}
      {error && !drawn ? <span className="tool-warning">{t('index.previewFailed', { error })}</span> : null}
    </span>
  )
}
