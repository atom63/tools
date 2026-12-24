import type { DragEventHandler, ReactNode } from 'react'
import { svgDataUrl } from '../engine/render'
import type { ToolScene } from '../tools/types'
import { useI18n } from '../i18n/context'
import { SceneCanvas } from './SceneCanvas'

interface StageProps {
  svg: string
  /** The same picture as a draw list; when given, the stage draws it on a canvas instead of the SVG. */
  scene?: ToolScene
  /** The camera the scene is drawn through (the SVG already has it applied). */
  sceneCamera?: string
  seed: number
  requestedSeed: number
  /** The tool's name (or its loading or error line), for the picture's alt text. */
  name: string
  /** Actions at the end of the header, e.g. export. */
  actions?: ReactNode
  /** File drop onto the stage (Tools mode uploads a photo this way). */
  onDragOver?: DragEventHandler<HTMLElement>
  onDragLeave?: DragEventHandler<HTMLElement>
  onDrop?: DragEventHandler<HTMLElement>
  dropActive?: boolean
  /** An image laid exactly over the picture (the spot separation preview); the picture stays under it. */
  overlay?: string
}

export function Stage({ svg, scene, sceneCamera, seed, requestedSeed, name, actions, onDragOver, onDragLeave, onDrop, dropActive, overlay }: StageProps) {
  const { t } = useI18n()
  // The AppView frame owns the main landmark, so the stage is a named region inside it.
  return (
    <section
      aria-label={t('stage.canvas')}
      className="stage"
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDragOver ? onDrop : undefined}
      data-drop-active={dropActive || undefined}
    >
      {dropActive ? (
        <div className="stage__drop" aria-hidden>
          <span>{t('stage.drop')}</span>
        </div>
      ) : null}
      <div className="stage__header">
        {/* The start of the header row; the bar above already names the tool. */}
        <div />
        <div className="stage__stats">
          {actions}
        </div>
      </div>

      <div className="poster-frame">
        {scene ? (
          <SceneCanvas scene={scene} camera={sceneCamera} label={t('stage.alt', { name, seed })} requestedSeed={requestedSeed} seed={seed} />
        ) : (
          <img
            src={svgDataUrl(svg)}
            alt={t('stage.alt', { name, seed })}
            data-requested-seed={requestedSeed}
            data-resolved-seed={seed}
          />
        )}
        {overlay ? <img className="stage__separation" src={overlay} alt="" /> : null}
      </div>
    </section>
  )
}
