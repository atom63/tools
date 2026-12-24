import { useEffect, useState } from 'react'
import { useI18n } from '../../i18n/context'
import { pageSample, SAMPLE_AT, SAMPLE_WIDTH, samplePicture } from '../../layout-editor/samples'
import type { PageSample } from '../../lib/pageSamples'
import type { Frames } from './loop'
import { LoopCanvas } from './LoopCanvas'

const cache = new Map<string, Promise<Frames | undefined>>()

/** A sample page as its picture. The folded one opens and closes while `playing`; its frames and its fonts load the first time. */
export function SamplePreview({ sample, playing }: { sample: PageSample; playing: boolean }) {
  const { t, locale } = useI18n()
  const [film, setFilm] = useState<{ key: string; frames: Frames }>()
  const key = `${sample}-${locale}`
  const moving = playing && sample === 'folded' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  useEffect(() => {
    if (!moving) return
    let stopped = false
    const frames = cache.get(key) ?? import('./foldedFrames').then((module) => module.foldedFrames(pageSample(sample, t), SAMPLE_WIDTH)).catch(() => undefined)
    cache.set(key, frames)
    void frames.then((made) => {
      if (!stopped && made) setFilm({ key, frames: made })
    })
    return () => {
      stopped = true
    }
  }, [moving, key, sample, t])
  const total = film?.frames.frames.length ?? 0
  // The picture is the loop at one moment, so the loop goes on from there.
  if (moving && film?.key === key) return <LoopCanvas {...film.frames} total={total} from={Math.round(total * (SAMPLE_AT[sample] ?? 0))} moving />
  return <img src={`${import.meta.env.BASE_URL}${samplePicture(sample, locale)}`} alt="" loading="lazy" draggable={false} />
}
