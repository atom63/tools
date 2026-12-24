import type { ParameterValue } from '../engine/parameterSchema'
import { useI18n, type I18n } from '../i18n/context'
import type { ToolDefinition } from '../tools/types'
import { parseCamera } from '../tools/camera'
import { LAYOUT_PREFIX } from '../tools/layout/layer'
import {
  addTrack as withTrack,
  CAMERA_TRACK,
  defaultTimeline,
  frameCount,
  keyAt,
  pushInTrack,
  SEED_TRACK,
  seedGlideTrack,
  setKey,
  trackDefinition,
  type Track,
} from '../tools/timeline'
import { CameraControl } from './CameraControl'
import { TimelineView, type TimelineViewProps } from './TimelineView'

interface TimelineProps extends Omit<TimelineViewProps, 'rows' | 'still' | 'addable' | 'onAdd' | 'children'> {
  tool: ToolDefinition
  /** Seed, parameter and camera values at the playhead, for new keys. */
  current: { seed: number; parameters: Record<string, ParameterValue>; camera?: string }
  /** The unframed picture at the playhead, for the camera control; missing while it is not current. */
  picture?: string
  canvas: { width: number; height: number }
}

/** The add menu's example animation (`defaultTimeline`'s swing), not a parameter id. */
const EXAMPLE_TRACKS = '__example'

/** Seed first (it is the axis every tool has), then the camera, then parameters in the order they were added. */
function trackOrder(track: Track) {
  return track.target === SEED_TRACK ? 0 : track.target === CAMERA_TRACK ? 1 : 2
}

function formatValue(tr: I18n['t'], tool: ToolDefinition, target: string, value: ParameterValue) {
  if (target === SEED_TRACK) return tr('common.seedValue', { seed: String(value) })
  if (target === CAMERA_TRACK) {
    const camera = parseCamera(value)
    return `${camera.zoom.toFixed(2)}× @ ${Math.round(camera.cx * 100)}, ${Math.round(camera.cy * 100)}`
  }
  const definition = trackDefinition(tool, target)
  if (definition?.kind === 'range') return Number(Number(value).toFixed(definition.step >= 1 ? 0 : 2)).toString()
  if (definition?.kind === 'select') return definition.optionLabels?.[String(value)] ?? String(value)
  return value ? tr('common.on') : tr('common.off')
}

function trackLabel(tr: I18n['t'], tool: ToolDefinition, track: Track) {
  if (track.target === CAMERA_TRACK) return tr('timeline.camera')
  return track.target === SEED_TRACK ? tr('timeline.seedAxis') : (trackDefinition(tool, track.target)?.label ?? track.target)
}

/**
 * The animation axis of a tool. Each row keys one parameter, the camera or the seed. Change a keyed
 * control in the panel and the key at the playhead follows it (auto-key).
 */
export function Timeline({ tool, current, picture, canvas, ...view }: TimelineProps) {
  const { t: tr } = useI18n()
  const { timeline, frame, onChange } = view
  const t = frame / frameCount(timeline)
  const animated = new Set(timeline.tracks.map((track) => track.target))
  const addable = [
    // With nothing animated yet, the example swing comes first: one move that shows what a track does.
    ...(timeline.tracks.length === 0 ? [{ value: EXAMPLE_TRACKS, label: tr('timeline.addExample') }] : []),
    ...(animated.has(CAMERA_TRACK) ? [] : [{ value: CAMERA_TRACK, label: tr('timeline.addCamera') }]),
    ...(animated.has(SEED_TRACK) ? [] : [{ value: SEED_TRACK, label: tr('timeline.addSeed') }]),
    // Type is set in the layout editor, not on a tool's page.
    ...tool.parameters.filter((parameter) => !animated.has(parameter.id) && !parameter.id.startsWith(LAYOUT_PREFIX)).map((parameter) => ({ value: parameter.id, label: parameter.label })),
  ]
  const tracks = [...timeline.tracks].sort((a, b) => trackOrder(a) - trackOrder(b))
  const hasSeedTrack = animated.has(SEED_TRACK)

  function animateSeed() {
    onChange(withTrack(timeline, seedGlideTrack(current.seed)))
  }

  function addTrack(target: string) {
    if (target === EXAMPLE_TRACKS) {
      onChange({ ...timeline, tracks: defaultTimeline(tool, current.parameters).tracks })
      return
    }
    if (target === SEED_TRACK) {
      animateSeed()
      return
    }
    if (target === CAMERA_TRACK) {
      // A camera starts as a push-in from where it is: in, hold, back out, hold.
      onChange(withTrack(timeline, pushInTrack(timeline, current.camera ?? '', t)))
      return
    }
    const definition = trackDefinition(tool, target)
    if (!definition) return
    const value = current.parameters[target] ?? definition.defaultValue
    let next = setKey(timeline, target, t, value)
    // Ranges get a second key half a loop later at the far end of the range, so the new track moves at once.
    if (definition.kind === 'range') {
      const v = Number(value)
      next = setKey(next, target, (t + 0.5) % 1, v - definition.min > definition.max - v ? definition.min : definition.max)
    }
    onChange(next)
  }

  const valueNow = (target: string) => (target === SEED_TRACK ? current.seed : target === CAMERA_TRACK ? (current.camera ?? '') : current.parameters[target])
  return (
    <TimelineView
      {...view}
      rows={tracks.map((track) => ({
        track,
        label: trackLabel(tr, tool, track),
        value: valueNow(track.target),
        format: (value) => formatValue(tr, tool, track.target, value),
        keyLabels: track.target === SEED_TRACK,
      }))}
      still={hasSeedTrack ? undefined : { label: tr('timeline.seedAxis'), value: tr('timeline.seedStatic', { seed: current.seed }), animateLabel: tr('timeline.animateSeed'), onAnimate: animateSeed }}
      addable={addable}
      onAdd={addTrack}
    >
      {animated.has(CAMERA_TRACK) ? (
        <CameraControl
          camera={current.camera ?? ''}
          picture={picture}
          aspect={canvas}
          keyed={Boolean(keyAt(timeline, CAMERA_TRACK, t))}
          onChange={(camera) => onChange(setKey(timeline, CAMERA_TRACK, t, camera))}
        />
      ) : null}
    </TimelineView>
  )
}
