import { Button, Progress } from '@atom63/ui-react'
import { Clapperboard, X } from 'lucide-react'
import { frameCount, type Timeline } from '../tools/timeline'
import { useI18n } from '../i18n/context'
import { SelectField } from './fields'

interface LoopExportProps {
  timeline: Timeline
  /** The picture alone or inside the studio's panel; a page has only the first. */
  frameStyle?: LoopFrameStyle
  /** Something moves without a track. */
  moves?: boolean
  progress?: { done: number; total: number }
  supported: boolean
  message?: string
  onFrameStyleChange?: (style: LoopFrameStyle) => void
  onExport: () => void
  onCancel: () => void
}

/** `ui-dark` is the studio's own look and comes first; `ui` is the light variant. */
export type LoopFrameStyle = 'clean' | 'ui-dark' | 'ui'

/** Encodes the timeline under the stage as a seamless loop video. */
export function LoopExport({ timeline, moves = false, frameStyle, onFrameStyleChange, progress, supported, message, onExport, onCancel }: LoopExportProps) {
  const { t } = useI18n()
  const frames = frameCount(timeline)
  const busy = Boolean(progress)

  return (
    <section className="loop-export" aria-label={t('loop.label')}>
      <p className="meta-label">{t('loop.title')}</p>
      {frameStyle ? <SelectField
        id="loop-frame"
        label={t('loop.frame')}
        value={frameStyle}
        disabled={busy}
        options={[
          { value: 'clean', label: t('loop.frameClean') },
          { value: 'ui-dark', label: t('loop.frameUiDark', { size: '1080 x 1350' }) },
          { value: 'ui', label: t('loop.frameUiLight', { size: '1080 x 1350' }) },
        ]}
        onChange={(value) => onFrameStyleChange?.(value as LoopFrameStyle)}
      /> : null}

      <p className="tool-description">
        {timeline.tracks.length === 0 && !moves ? t('loop.noTracks') : t('loop.summary', { tracks: timeline.tracks.length, frames, seconds: timeline.seconds, fps: timeline.fps })}
      </p>

      <div className="control-stack loop-export__actions">
        {busy ? (
          <>
            <Progress className="loop-export__progress" tone="neutral" value={progress!.done} max={progress!.total} aria-label={t('loop.progress')} />
            <Button variant="secondary" onClick={onCancel}><X size={15} />
              {t('loop.rendering', { done: progress!.done, total: progress!.total })}
            </Button>
          </>
        ) : (
          <Button variant="secondary" onClick={onExport} disabled={!supported || (timeline.tracks.length === 0 && !moves)}><Clapperboard size={15} />
            {t('loop.export')}
          </Button>
        )}
      </div>
      {!supported ? <p className="tool-warning">{t('loop.unsupported')}</p> : null}
      {message ? <p className="tool-description loop-export__message">{message}</p> : null}
    </section>
  )
}
