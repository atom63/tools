import { aspectStyle, rectStyle } from '../lib/cropStyle'
import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { svgDataUrl } from '../engine/render'
import { cameraRect, formatCamera, isWide, MAX_CAMERA_ZOOM, parseCamera, type CameraFrame } from '../tools/camera'
import { useI18n } from '../i18n/context'
import { SliderField } from './fields'

interface CameraControlProps {
  /** The camera at the playhead. */
  camera: string
  /** The picture the camera frames, unframed. Held while it is missing (during playback). */
  picture?: string
  aspect: { width: number; height: number }
  keyed: boolean
  /** A new camera for the playhead: the timeline keys it there. */
  onChange: (camera: string) => void
}

/**
 * The camera of a camera track: the whole picture with the view drawn on it. Drag the view to
 * pan, set the zoom with the slider; every change keys the playhead, and the keys ease from one
 * to the next, so a loop becomes a set of point-to-point camera moves.
 */
export function CameraControl({ camera, picture, aspect, keyed, onChange }: CameraControlProps) {
  const { t } = useI18n()
  const frame = parseCamera(camera)
  const rect = cameraRect(frame)
  const drag = useRef<{ x: number; y: number; frame: CameraFrame; box: DOMRect } | undefined>(undefined)
  // Playback does not repaint the thumbnail every frame: it keeps the last still picture.
  const [held, setHeld] = useState<string>()
  if (picture && picture !== held) setHeld(picture)
  const shown = picture ?? held

  function move(next: CameraFrame) {
    onChange(formatCamera(next))
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (isWide(frame)) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { x: event.clientX, y: event.clientY, frame, box: event.currentTarget.getBoundingClientRect() }
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const start = drag.current
    if (!start) return
    move({ ...start.frame, cx: start.frame.cx + (event.clientX - start.x) / start.box.width, cy: start.frame.cy + (event.clientY - start.y) / start.box.height })
  }

  function onPointerUp() {
    drag.current = undefined
  }

  return (
    <div className="camera-control">
      <div
        className="crop-control__preview camera-control__preview"
        // eslint-disable-next-line atom63/no-inline-style -- runtime crop geometry as custom properties
        style={aspectStyle(aspect.width, aspect.height)}
        data-active={!isWide(frame) || undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {shown ? <img src={svgDataUrl(shown)} alt="" draggable={false} /> : null}
        {!isWide(frame) ? (
          <div
            className="crop-control__rect"
            role="slider"
            tabIndex={0}
            aria-label={t('camera.position')}
            aria-valuetext={`${Math.round(frame.cx * 100)}% ${Math.round(frame.cy * 100)}%`}
            // eslint-disable-next-line atom63/no-inline-style -- runtime crop geometry as custom properties
            style={rectStyle(rect)}
            onKeyDown={(event) => {
              const step = event.shiftKey ? 0.1 : 0.02
              const keys: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
              const delta = keys[event.key]
              if (!delta) return
              event.preventDefault()
              move({ ...frame, cx: frame.cx + delta[0], cy: frame.cy + delta[1] })
            }}
          />
        ) : null}
      </div>
      <SliderField
        id="camera-zoom"
        label={t('camera.zoom')}
        name={t('camera.zoomName')}
        min={1}
        max={MAX_CAMERA_ZOOM}
        step={0.05}
        value={frame.zoom}
        format={(value) => `${value.toFixed(2)}×`}
        onChange={(zoom) => move({ ...frame, zoom })}
        description={keyed ? t('camera.keyed') : t('camera.between')}
      />
    </div>
  )
}
