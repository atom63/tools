import { FLAT, type Corners } from '../shape/warp'
import { CORNER_RANGE, cornersAt, cornersTarget, formatCorners, innerParameters, innerRange, innerTarget, MOVE_RANGES, formatShift, moveTarget, movesAt, setTimeline, FOLD_TARGET, LIGHT_TARGET, parseEffect, parseInner, parseTarget, type Inner, type Move, type Shift } from '../page/motion'
import type { AxisPage, ResolvedElement, ResolvedPage } from '../page/types'
import { addTrack, findTrack, keyAt, loopKeys, removeKey, removeTrack, setKey, timelineEase, type Timeline } from '../tools/timeline'
import type { ParameterValue } from '../engine/parameterSchema'
import { normalizeSeed } from '../tools/seed'
import { isGraphic, patchElement, patchOverride, without } from './document'

/* What a hand sets on an element that may be moving: a key at the playhead where the property has a track, else the page itself. */

/** An element's four values at one moment. */
export interface Pose {
  position: Shift
  scale: number
  rotate: number
  opacity: number
}

export function poseAt({ timeline, overrides }: ResolvedPage, id: string, t: number): Pose {
  const { rotate = 0, opacity = 1 } = overrides[id] ?? {}
  return { position: { x: 0, y: 0 }, scale: 1, rotate, opacity, ...movesAt(timeline, id, t) }
}

export const trackOf = (timeline: Timeline, id: string, move: Move) => findTrack(timeline, moveTarget(id, move))
/** Whether a hand on this property sets a key: a muted track moves nothing, so the page is changed instead. */
export const isMoving = (timeline: Timeline, id: string, move: Move) => {
  const track = trackOf(timeline, id, move)
  return !!track && !track.muted
}

const clamp = (value: number, [min, max]: readonly [number, number]) => Math.min(max, Math.max(min, value))
const keyValue = (move: Move, value: Shift | number) =>
  typeof value === 'number' ? clamp(value, MOVE_RANGES[move]) : formatShift({ x: clamp(value.x, MOVE_RANGES.position), y: clamp(value.y, MOVE_RANGES.position) })

/** A key for a property at t, with a track for it when it had none. */
export function keyMove<M extends Move>(page: AxisPage, timeline: Timeline, id: string, move: M, value: Pose[M], t: number): AxisPage {
  return setTimeline(page, setKey(timeline, moveTarget(id, move), t, keyValue(move, value as Shift | number)))
}

/** A target that no longer moves, left where it was seen, if the page has a place for its value. */
function rest(page: AxisPage, target: string, value: ParameterValue): AxisPage {
  const move = parseTarget(target)
  const inner = parseInner(target)
  const effect = parseEffect(target)
  // A key may go round several times; the layout's angle is within one turn.
  if (move?.move === 'rotate') return patchOverride(page, move.id, { rotate: Number(value) % 360 || undefined })
  if (move?.move === 'opacity') return patchOverride(page, move.id, { opacity: Number(value) < 1 ? Number(value) : undefined })
  if (inner) {
    const element = page.elements.find(({ id }) => id === inner.id)
    if (!element || !isGraphic(element)) return page
    return patchElement(page, inner.id, inner.parameter === undefined ? { seed: normalizeSeed(Number(value)) } : { parameters: { ...element.parameters, [inner.parameter]: Number(value) } })
  }
  if (target === LIGHT_TARGET) return without({ ...page, light: Number(value) || undefined })
  if (target === FOLD_TARGET && page.fold) return { ...page, fold: { ...page.fold, amount: Number(value) } }
  if (effect) return { ...page, effects: { ...page.effects, [effect]: { ...page.effects?.[effect], amount: Number(value) } } }
  return page
}

/** Takes the key at t off a target; without its last key it rests where that key held it. */
export function unkey(page: AxisPage, timeline: Timeline, target: string, t: number): AxisPage {
  const key = keyAt(timeline, target, t)
  if (!key) return page
  const next = removeKey(timeline, target, key.t)
  const kept = setTimeline(page, next)
  return findTrack(next, target) ? kept : rest(kept, target, key.value)
}

/** Takes all the keys off a target, which rests at `value`. */
export const holdStill = (page: AxisPage, timeline: Timeline, target: string, value: ParameterValue) => rest(setTimeline(page, removeTrack(timeline, target)), target, value)

/** Sets a property where it lives. The layout has no place for a distance or a scale, so those two always go to a key. */
export function setMove<M extends Move>(page: AxisPage, timeline: Timeline, id: string, move: M, value: Pose[M], t: number): AxisPage {
  return setMoves(page, timeline, id, { [move]: value }, t)
}

/** Several at once: `timeline` is the page's as it is before all of them. */
export function setMoves(page: AxisPage, timeline: Timeline, id: string, moves: Partial<Pose>, t: number): AxisPage {
  let next = page
  let keyed = timeline
  for (const [move, value] of Object.entries(moves) as [Move, Shift | number][]) {
    if (move === 'rotate' && !isMoving(timeline, id, move)) next = patchOverride(next, id, { rotate: (value as number) || undefined })
    else if (move === 'opacity' && !isMoving(timeline, id, move)) next = patchOverride(next, id, { opacity: (value as number) < 1 ? (value as number) : undefined })
    else keyed = setKey(keyed, moveTarget(id, move), t, keyValue(move, value))
  }
  return keyed === timeline ? next : setTimeline(next, keyed)
}

/** A key at t for where a shape's corners are pulled to. A layout has no place for them, so they always go to a key. */
export function setCorners(page: AxisPage, timeline: Timeline, id: string, corners: Corners, t: number): AxisPage {
  const held = corners.map(({ x, y }) => ({ x: clamp(x, CORNER_RANGE), y: clamp(y, CORNER_RANGE) })) as unknown as Corners
  const next = setKey(timeline, cornersTarget(id), t, formatCorners(held))
  const track = findTrack(next, cornersTarget(id))!
  // Corners that rest at every key need no track.
  return setTimeline(page, track.keys.every(({ value }) => value === formatCorners(FLAT)) ? removeTrack(next, track.target) : next)
}

/** Whether a shape's corners can be pulled: while their track is muted a key would change nothing that shows. */
export const canPull = (timeline: Timeline, id: string) => !findTrack(timeline, cornersTarget(id))?.muted

/** Whether a shape is out of its drawn form at t. */
export const isPulled = (timeline: Timeline, id: string, t: number) => formatCorners(cornersAt(timeline, id, t) ?? FLAT) !== formatCorners(FLAT)

type Graphic = Extract<ResolvedElement, { kind: 'graphic' }>

/** A key at t for a picture's seed or one of its numbers, with a track for it when it had none. */
export function keyInner(page: AxisPage, timeline: Timeline, { id, config }: Graphic, parameter: string | undefined, value: number, t: number): AxisPage {
  const inner: Inner = { id, parameter }
  const range = innerRange(inner, config.tool)
  return range ? setTimeline(page, setKey(timeline, innerTarget(inner), t, clamp(parameter === undefined ? Math.round(value) : value, range))) : page
}

/** A picture that changes inside: the number its tool suggests goes to its far end by the middle of the loop, and back. */
export function swingInner(page: AxisPage, timeline: Timeline, { id, config: { tool, parameters } }: Graphic): AxisPage {
  const numbers = innerParameters(tool)
  const definition = numbers.find((item) => item.id === tool.loopDefault?.parameterId) ?? numbers[0]
  if (definition?.kind !== 'range') return page
  const { min, max } = definition
  const from = clamp(Number(parameters[definition.id] ?? definition.defaultValue), [min, max])
  const ease = timeline.tracks.length ? timelineEase(timeline) : (tool.loopDefault?.ease ?? 'smooth')
  const run = definition.id === tool.loopDefault?.parameterId ? loopKeys(timeline, tool, from, [min, max], ease) : undefined
  if (run) return setTimeline(page, { ...timeline, tracks: [...timeline.tracks, { target: innerTarget({ id, parameter: definition.id }), keys: run }] })
  const asked = definition.id === tool.loopDefault?.parameterId ? clamp(tool.loopDefault.to, [min, max]) : from
  const to = asked !== from ? asked : from - min > max - from ? min : max
  return setTimeline(page, addTrack(timeline, { target: innerTarget({ id, parameter: definition.id }), keys: [{ t: 0, value: from, ease: 'smooth' }, { t: 0.5, value: to, ease: 'smooth' }] }))
}
