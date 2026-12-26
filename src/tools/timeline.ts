import type { ParameterDefinition, ParameterValue } from '../engine/parameterSchema'
import { applyEase, applyFade, type Ease } from '../motion/curves'
import type { LetterStyle } from '../motion/letters'
import { cameraBetween, formatCamera, MAX_CAMERA_ZOOM, parseCamera } from './camera'
import type { SeedBlend } from './seed'
import type { ToolDefinition } from './types'

/**
 * The animation axis. A timeline is one closed loop of `seconds`; each track keys one
 * parameter (or the seed) at points `t` in [0, 1). Between keys a value eases from one key
 * to the next, and after the last key it eases back to the first across the loop seam, so
 * every timeline loops without a jump.
 *
 * Every frame is still a plain tool run (seed, seed blend, parameters): a timeline is as
 * deterministic as a still, and frame 0 of a default timeline is the still you were looking at.
 */

export { applyEase, type Ease }

/** The eases a tool's own timeline offers, in menu order; their names are the `ease.<value>` UI strings. A page has all of `CURVES`. */
export const EASES: { value: 'smooth' | 'linear' | 'in' | 'out' | 'step' }[] = [{ value: 'smooth' }, { value: 'linear' }, { value: 'in' }, { value: 'out' }, { value: 'step' }]

export interface Keyframe {
  /** Position in the loop, 0..1. */
  t: number
  value: ParameterValue
  /** How the value travels from this key to the next one. */
  ease: Ease
}

/** Track target for the seed axis; any other target is a parameter id. */
export const SEED_TRACK = '__seed'

/**
 * Track target for the camera: keys hold camera frames ("zoom|cx|cy", see `camera.ts`) that
 * frame the finished picture, so a loop can push in, pull out and pan.
 */
export const CAMERA_TRACK = '__camera'

export interface Track {
  target: string
  keys: Keyframe[]
  /** A muted track keeps its keys but does not move anything, in the preview or the export. */
  muted?: boolean
  /** How text comes and goes, on a page's track of a text's letters. */
  in?: LetterStyle
  out?: LetterStyle
}

export interface Timeline {
  seconds: number
  fps: number
  tracks: Track[]
}

export interface TimelineFrame {
  seed: number
  seedBlend?: SeedBlend
  parameters: Record<string, ParameterValue>
  /** The camera at this frame, when the timeline has a camera track. */
  camera?: string
}

export const TIMELINE_FPS = 30
export const MAX_TIMELINE_FRAMES = 360
export const TIMELINE_SECONDS = [2, 3, 4, 6, 8, 12]

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

export function frameCount(timeline: Timeline) {
  return clamp(Math.round(timeline.seconds * timeline.fps), 2, MAX_TIMELINE_FRAMES)
}

/** Loop position of frame i: frame n would equal frame 0, so the loop closes without a duplicate. */
export function frameTime(timeline: Timeline, index: number) {
  const count = frameCount(timeline)
  return (((index % count) + count) % count) / count
}

/** Keys snap to whole frames so a key is always hit exactly by some frame. */
export function snapTime(timeline: Timeline, t: number) {
  const count = frameCount(timeline)
  return (((Math.round(t * count) % count) + count) % count) / count
}

export function sortedKeys(track: Track) {
  return [...track.keys].sort((a, b) => a.t - b.t)
}

/**
 * The segment a loop position falls in: the key before it (wrapping to the last key) and the
 * next key (wrapping to the first), with the eased progress between them; `fade` is that of an opacity and `x` the
 * progress before the curve.
 */
export function segmentAt(track: Track, t: number) {
  const keys = sortedKeys(track)
  if (keys.length === 0) return undefined
  if (keys.length === 1) return { from: keys[0], to: keys[0], x: 0, u: 0, fade: 0 }
  let index = keys.length - 1
  for (let i = 0; i < keys.length; i += 1) if (keys[i].t <= t) index = i
  const from = keys[index]
  const to = keys[(index + 1) % keys.length]
  const span = (to.t - from.t + 1) % 1 || 1
  const u = ((t - from.t + 1) % 1) / span
  return { from, to, x: u, u: applyEase(from.ease, u), fade: applyFade(from.ease, u) }
}

export function trackDefinition(tool: ToolDefinition, target: string) {
  return tool.parameters.find((parameter) => parameter.id === target)
}

/** Value of a parameter track at t. Selects and toggles hold each key until the next one. */
export function parameterValueAt(definition: ParameterDefinition, track: Track, t: number): ParameterValue | undefined {
  const at = segmentAt(track, t)
  if (!at) return undefined
  if (definition.kind !== 'range') return at.u >= 1 ? at.to.value : at.from.value
  const a = clamp(Number(at.from.value), definition.min, definition.max)
  const b = clamp(Number(at.to.value), definition.min, definition.max)
  return a + (b - a) * at.u
}

/** Point on the seed axis at t: between two keyed seeds, a seed blend. */
export function seedAt(track: Track, t: number): { seed: number; seedBlend?: SeedBlend } | undefined {
  const at = segmentAt(track, t)
  if (!at) return undefined
  const seed = Math.round(Number(at.from.value))
  const to = Math.round(Number(at.to.value))
  if (at.u <= 0 || to === seed) return { seed }
  if (at.u >= 1) return { seed: to }
  return { seed, seedBlend: { to, amount: at.u } }
}

/** Camera of a camera track at t: zoom glides geometrically, the centre in a straight line. */
export function cameraAt(track: Track, t: number): string | undefined {
  const at = segmentAt(track, t)
  if (!at) return undefined
  return formatCamera(cameraBetween(parseCamera(at.from.value), parseCamera(at.to.value), at.u))
}

/**
 * A camera track that moves point to point: from `camera` it pushes in `factor` times on the
 * same centre, holds, eases back out and holds, one move at a time. Starts at t.
 */
export function pushInTrack(timeline: Timeline, camera: string, t: number, factor = 1.6): Track {
  const from = parseCamera(camera)
  const to = formatCamera({ ...from, zoom: Math.min(MAX_CAMERA_ZOOM, from.zoom * factor) })
  const start = formatCamera(from)
  const keys = ([[0, start], [0.4, to], [0.5, to], [0.9, start]] as const).map(
    ([offset, value]): Keyframe => ({ t: snapTime(timeline, (t + offset) % 1), value, ease: 'smooth' }),
  )
  return { target: CAMERA_TRACK, keys: keys.sort((a, b) => a.t - b.t) }
}

/**
 * The tool run for loop position t: static parameters and seed, overridden by every track.
 * `seedOffset` shifts all keyed seeds (the Seed x Time matrix uses it to run one timeline from several seeds).
 */
export function evaluateTimeline(
  tool: ToolDefinition,
  timeline: Timeline,
  base: { seed: number; parameters: Record<string, ParameterValue> },
  t: number,
  seedOffset = 0,
): TimelineFrame {
  const parameters = { ...base.parameters }
  let seed = base.seed + seedOffset
  let seedBlend: SeedBlend | undefined
  let camera: string | undefined
  for (const track of timeline.tracks) {
    if (track.muted) continue
    if (track.target === SEED_TRACK) {
      const point = seedAt(track, t)
      if (point) {
        seed = point.seed + seedOffset
        seedBlend = point.seedBlend ? { to: point.seedBlend.to + seedOffset, amount: point.seedBlend.amount } : undefined
      }
      continue
    }
    if (track.target === CAMERA_TRACK) {
      camera = cameraAt(track, t)
      continue
    }
    const definition = trackDefinition(tool, track.target)
    if (!definition) continue
    const value = parameterValueAt(definition, track, t)
    if (value !== undefined) parameters[track.target] = value
  }
  return { seed, seedBlend, parameters, ...(camera !== undefined ? { camera } : {}) }
}

export function findTrack(timeline: Timeline, target: string) {
  return timeline.tracks.find((track) => track.target === target)
}

/** Adds or replaces the key at t (snapped to a frame) on a target's track, creating the track if needed. */
export function setKey(timeline: Timeline, target: string, t: number, value: ParameterValue, ease?: Ease): Timeline {
  const at = snapTime(timeline, t)
  const existing = findTrack(timeline, target)
  const defaultEase = timelineEase(timeline)
  if (!existing) return { ...timeline, tracks: [...timeline.tracks, { target, keys: [{ t: at, value, ease: ease ?? defaultEase }] }] }
  const near = existing.keys.find((key) => Math.abs(key.t - at) < 1e-6)
  const keys = near
    ? existing.keys.map((key) => (key === near ? { ...key, value, ease: ease ?? key.ease } : key))
    : [...existing.keys, { t: at, value, ease: ease ?? defaultEase }]
  return { ...timeline, tracks: timeline.tracks.map((track) => (track === existing ? { ...track, keys: keys.sort((a, b) => a.t - b.t) } : track)) }
}

export function keyAt(timeline: Timeline, target: string, t: number) {
  return findTrack(timeline, target)?.keys.find((key) => Math.abs(key.t - snapTime(timeline, t)) < 1e-6)
}

/** Whether a target moves, and has a key at t: what its keyframe button shows. */
export type KeyState = 'none' | 'animated' | 'keyed'
export const keyState = (timeline: Timeline, target: string, t: number): KeyState => (!findTrack(timeline, target) ? 'none' : keyAt(timeline, target, t) ? 'keyed' : 'animated')

/** Removes a key; a track left with no keys is removed too. */
export function removeKey(timeline: Timeline, target: string, keyT: number): Timeline {
  return {
    ...timeline,
    tracks: timeline.tracks
      .map((track) => (track.target === target ? { ...track, keys: track.keys.filter((key) => Math.abs(key.t - keyT) >= 1e-6) } : track))
      .filter((track) => track.keys.length > 0),
  }
}

/**
 * The timeline's one curve. Everything that moves at the same time eases the same way, so the
 * studio offers one ease for the whole timeline instead of one per key: it is the ease of the
 * first key, and `setTimelineEase` writes it to every key.
 */
export function timelineEase(timeline: Timeline): Ease {
  for (const track of timeline.tracks) for (const key of track.keys) return key.ease
  return 'smooth'
}

export function setTimelineEase(timeline: Timeline, ease: Ease): Timeline {
  return { ...timeline, tracks: timeline.tracks.map((track) => ({ ...track, keys: track.keys.map((key) => ({ ...key, ease })) })) }
}

/** Adds a track and gives its keys the timeline's ease. */
export function addTrack(timeline: Timeline, track: Track): Timeline {
  const ease = timelineEase(timeline)
  return { ...timeline, tracks: [...timeline.tracks, { ...track, keys: track.keys.map((key) => ({ ...key, ease })) }] }
}

/**
 * Moves a key to `toT` (snapped to a frame). Two keys never share a frame, so a move onto
 * another key (or of a key that is not there) returns the timeline unchanged.
 */
export function moveKey(timeline: Timeline, target: string, fromT: number, toT: number): Timeline {
  const at = snapTime(timeline, toT)
  const track = findTrack(timeline, target)
  const key = track?.keys.find((item) => Math.abs(item.t - fromT) < 1e-6)
  if (!track || !key || track.keys.some((item) => Math.abs(item.t - at) < 1e-6)) return timeline
  const keys = track.keys.map((item) => (item === key ? { ...key, t: at } : item)).sort((a, b) => a.t - b.t)
  return { ...timeline, tracks: timeline.tracks.map((item) => (item === track ? { ...item, keys } : item)) }
}

/**
 * A new length for the loop. Keys keep their place in the loop and land on the new length's frames, so every key
 * is still hit by a frame; two keys that fall on one frame become one (the first in the loop stays). A key on the last
 * frame stays there: past it the loop goes back to its start.
 */
export function setSeconds(timeline: Timeline, seconds: number): Timeline {
  const next = { ...timeline, seconds }
  const [last, end] = [timeline, next].map((item) => frameTime(item, frameCount(item) - 1))
  return {
    ...next,
    tracks: next.tracks.map((track) => {
      const byFrame = new Map<number, Keyframe>()
      for (const key of sortedKeys(track)) {
        const t = Math.abs(key.t - last) < 1e-6 ? end : snapTime(next, key.t)
        if (!byFrame.has(t)) byFrame.set(t, { ...key, t })
      }
      return { ...track, keys: [...byFrame.values()].sort((a, b) => a.t - b.t) }
    }),
  }
}

export function setTrackMuted(timeline: Timeline, target: string, muted: boolean): Timeline {
  return { ...timeline, tracks: timeline.tracks.map((track) => (track.target === target ? { ...track, muted: muted || undefined } : track)) }
}

export function removeTrack(timeline: Timeline, target: string): Timeline {
  return { ...timeline, tracks: timeline.tracks.filter((track) => track.target !== target) }
}

/** Parameters a timeline can key: every tool parameter (ranges glide, selects and toggles cut). */
export function animatableParameters(tool: ToolDefinition) {
  return tool.parameters
}

/**
 * A two-key swing on the tool's suggested parameter (`loopDefault`): out to the far value at
 * mid-loop and back. Frame 0 equals the current still.
 */
/** The timeline a tool opens with: four seconds, nothing animated yet. */
export function emptyTimeline(): Timeline {
  return { seconds: 4, fps: TIMELINE_FPS, tracks: [] }
}

/** The keys of a tool's own loop (`loopDefault.keys`) from a value on; the last frame keeps the far end, so nothing eases back. */
export function loopKeys(timeline: Timeline, tool: ToolDefinition, from: number, [min, max]: [min: number, max: number], ease: Ease): Keyframe[] | undefined {
  const run = tool.loopDefault?.keys
  if (!run) return undefined
  const far = run[run.length - 1][1]
  // A whole run back it is the same picture, with room to go.
  const start = from + far > max && from - far >= min ? from - far : from
  const end = frameCount(timeline) - 1
  const byFrame = new Map<number, number>()
  // Two on one frame of a short loop: the later one.
  for (const [t, by] of run) byFrame.set(Math.min(end, Math.round(t * (end + 1))), clamp(start + by, min, max))
  byFrame.set(0, start).set(end, clamp(start + far, min, max))
  return [...byFrame].sort(([a], [b]) => a - b).map(([frame, value]) => ({ t: frameTime(timeline, frame), value, ease }))
}

/** The example animation, offered in the timeline's add menu: one range parameter swinging out and back. */
export function defaultTimeline(tool: ToolDefinition, parameters: Record<string, ParameterValue>): Timeline {
  const ranges = tool.parameters.filter((parameter) => parameter.kind === 'range')
  const definition = ranges.find((item) => item.id === tool.loopDefault?.parameterId) ?? ranges[0]
  const base: Timeline = { seconds: 4, fps: TIMELINE_FPS, tracks: [] }
  if (!definition || definition.kind !== 'range') return base
  const current = clamp(Number(parameters[definition.id] ?? definition.defaultValue), definition.min, definition.max)
  const run = definition.id === tool.loopDefault?.parameterId ? loopKeys(base, tool, current, [definition.min, definition.max], tool.loopDefault.ease ?? 'smooth') : undefined
  if (run) return { ...base, tracks: [{ target: definition.id, keys: run }] }
  const to = tool.loopDefault?.parameterId === definition.id ? tool.loopDefault.to : current - definition.min > definition.max - current ? definition.min : definition.max
  return {
    ...base,
    tracks: [
      {
        target: definition.id,
        keys: [
          { t: 0, value: current, ease: 'smooth' },
          { t: 0.5, value: clamp(to, definition.min, definition.max), ease: 'smooth' },
        ],
      },
    ],
  }
}

/** A seed track that glides through `count` consecutive seeds and back to the first. */
export function seedGlideTrack(seed: number, count = 4, ease: Ease = 'smooth'): Track {
  return { target: SEED_TRACK, keys: Array.from({ length: count }, (_, index) => ({ t: index / count, value: seed + index, ease })) }
}

/** Output size for social video: 1080 on the short side, even dimensions, same aspect as the tool canvas. */
export function videoSize(width: number, height: number, shortSide = 1080) {
  const scale = shortSide / Math.min(width, height)
  const even = (value: number) => Math.max(2, Math.round((value * scale) / 2) * 2)
  return { width: even(width), height: even(height) }
}
