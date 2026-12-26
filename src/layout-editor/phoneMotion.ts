import type { ParameterValue } from '../engine/parameterSchema'
import type { Ease } from '../motion/curves'
import { MOTION } from '../motion/tokens'
import { frameRect, type Rect } from '../page/grid'
import { cornersAt, formatShift, lettersTarget, movesAt, MOVE_RANGES, MOVES, moveTarget, parseTarget, setTimeline } from '../page/motion'
import { describe, homeAt, MIN_SEGMENT, presetSegment, readSegments, roomForNew, setSegments, turnOf, type Preset, type Segment, type Turn } from '../page/segments'
import type { AxisPage, ResolvedElement, ResolvedPage } from '../page/types'
import { isClosed } from '../shape/warp'
import { RATIO_SIZES } from '../tools/ratios'
import { findTrack, frameCount, segmentAt, setKey, setTimelineEase, timelineEase, type Timeline, type Track } from '../tools/timeline'
import { patchOverride } from './document'
import { ownFrame, upright } from './frames'
import { holdStill, type Pose } from './moves'

/*
 * Movement as a phone has it: an element comes in, goes out, or travels between two places set by hand. There are no
 * keys to see. All of it reads and writes the timeline's segments, as the timeline of a wide window does.
 */

export type Way = 'in' | 'out'
/** The two ends of a travel. */
export type End = 'from' | 'to'

/** What is set of an element's movement: how it comes in, how it goes out, or a travel between two places. */
export type MotionPart = Way | 'own'

const clamp = (value: number, [min, max]: readonly [number, number]) => Math.min(max, Math.max(min, value))

/** The element's first way in, or its last way out. */
export function wayOf(timeline: Timeline, id: string, way: Way): Turn | undefined {
  const segments = readSegments(timeline, id)
  const test = (segment: Segment) => describe(segment).kind === way
  return turnOf(timeline, id, way === 'in' ? segments.findIndex(test) : segments.findLastIndex(test))
}

const moves = (segment: Segment) => segment.parts.every(({ target }) => parseTarget(target))
/** Its first travel, which neither starts nor ends out of sight. */
export function travelOf(timeline: Timeline, id: string): Turn | undefined {
  return turnOf(timeline, id, readSegments(timeline, id).findIndex((segment) => describe(segment).kind === 'move' && moves(segment)))
}

/** What an element's movement opens on: what it has. */
export const partOf = (timeline: Timeline, id: string): MotionPart => (wayOf(timeline, id, 'in') ? 'in' : travelOf(timeline, id) ? 'own' : wayOf(timeline, id, 'out') ? 'out' : 'in')

/** The frame an end of its travel is at. */
export function endFrame(timeline: Timeline, id: string, end: End): number | undefined {
  const segment = travelOf(timeline, id)?.segment
  return segment && (end === 'from' ? segment.a : segment.b % frameCount(timeline))
}

/** The timeline without the tracks that move the element as a whole; what changes inside a picture stays. */
const withoutMoves = (timeline: Timeline, id: string): Timeline => ({ ...timeline, tracks: timeline.tracks.filter(({ target }) => parseTarget(target)?.id !== id && target !== lettersTarget(id) && target !== `${id}.corners`) })

/** How far a preset travels when nobody has said: far enough to be seen on a small screen. */
export const farOf = ({ grid }: Pick<ResolvedPage, 'grid'>) => 2 * grid.margin || grid.area.w / 10

/** A picture that is the page's ground only fades. */
export const isGround = ({ overrides }: Pick<ResolvedPage, 'overrides'>, element: ResolvedElement) => element.kind === 'graphic' && !overrides[element.id]?.frame && !ownFrame(element)

/** The element with this way in or out, or without one; undefined when there is no room for it. A travel makes way: an element has the one or the other. */
export function setWay(page: ResolvedPage, id: string, way: Way, preset: Preset | undefined, distance?: number): Timeline | undefined {
  const left = travelOf(page.timeline, id) && preset ? withoutMoves(page.timeline, id) : page.timeline
  // What was told to keep still for a while moves again when it gets a movement.
  const start = preset ? { ...left, tracks: left.tracks.map((track) => (track.muted && parseTarget(track.target)?.id === id ? { ...track, muted: undefined } : track)) } : left
  const segments = readSegments(start, id)
  const turn = wayOf(start, id, way)
  const others = segments.filter((_, index) => index !== turn?.index)
  if (!preset) return turn ? setSegments(start, id, others) : start
  const span = turn ? ([turn.segment.a, turn.segment.b] as [number, number]) : roomForNew(start, id, way, 0)
  if (!span) return undefined
  const home = homeAt(start, id, way === 'in' ? span[1] : span[0], page.overrides[id])
  const far = distance ?? (turn && describe(turn.segment).distance) ?? farOf(page)
  const next = setSegments(start, id, [...others, presetSegment(id, way, preset, span, home, far)])
  return onCurve(page.timeline, start, next)
}

/** The curve movement starts with on a phone. */
const SNAPPY: Ease = 'quint-out'
/** `next` on the curve the page had, which goes when all that moved is taken away before something else is added. */
const onCurve = (was: Timeline, left: Timeline, next: Timeline) => (left.tracks.length ? next : setTimelineEase(next, was.tracks.length ? timelineEase(was) : SNAPPY))

/** The element travelling up to its place, in the stead of its ways in and out. */
export function addTravel(page: ResolvedPage, id: string): Timeline {
  const start = withoutMoves(page.timeline, id)
  const count = frameCount(start)
  const long = Math.max(MIN_SEGMENT, Math.min(Math.round(MOTION.enter.seconds * start.fps), Math.floor(count / 3)))
  const a = Math.min(Math.round(MOTION.enter.stagger * start.fps), count - long)
  const { height } = RATIO_SIZES[page.canvas]
  const next = setSegments(start, id, [{ a, b: a + long, parts: [{ target: moveTarget(id, 'position'), a, b: a + long, from: formatShift({ x: 0, y: Math.round(height / 5) }), to: formatShift({ x: 0, y: 0 }) }] }])
  return onCurve(page.timeline, start, next)
}

export function removeTravel(timeline: Timeline, id: string): Timeline {
  const turn = travelOf(timeline, id)
  if (!turn) return timeline
  const left = readSegments(timeline, id).filter((_, index) => index !== turn.index)
  // With its last move goes what it held all the while.
  return left.length ? setSegments(timeline, id, left) : withoutMoves(timeline, id)
}

/** Where a hand puts one end of the travel. What had been the same at both ends gets a travel of its own. */
export function setEnd(page: AxisPage, resolved: ResolvedPage, id: string, end: End, pose: Partial<Pose>): AxisPage {
  const { timeline, overrides } = resolved
  const turn = travelOf(timeline, id)
  if (!turn) return page
  const { a, b, parts } = turn.segment
  const rest: Pose = { position: { x: 0, y: 0 }, scale: 1, rotate: overrides[id]?.rotate ?? 0, opacity: overrides[id]?.opacity ?? 1 }
  let next = parts
  for (const move of MOVES) {
    const value = pose[move]
    if (value === undefined) continue
    const target = moveTarget(id, move)
    const kept = typeof value === 'number' ? clamp(value, MOVE_RANGES[move]) : formatShift({ x: clamp(value.x, MOVE_RANGES.position), y: clamp(value.y, MOVE_RANGES.position) })
    const held = movesAt(timeline, id, (a % frameCount(timeline)) / frameCount(timeline))[move] ?? rest[move]
    const still: ParameterValue = typeof held === 'number' ? held : formatShift(held)
    const own = next.find((part) => part.target === target)
    if (own) next = next.map((part) => (part === own ? { ...part, [end]: kept } : part))
    else if (kept !== still) next = [...next, { target, a, b, from: still, to: still, [end]: kept }]
  }
  // Both ends in one place is no travel, and would be gone from under the hand.
  if (next.every(({ from, to }) => from === to)) return page
  const travelling = next.filter(({ from, to }) => from !== to)
  const moved = setSegments(timeline, id, readSegments(timeline, id).map((segment, index) => (index === turn.index ? { ...segment, parts: travelling } : segment)))
  // What is the same at both ends does not travel, but is still not as it rests.
  const holding = next.filter((part) => !travelling.includes(part) && !moved.tracks.some(({ target }) => target === part.target))
  return setTimeline(page, holding.reduce((now, { target, from }) => setKey(now, target, 0, from), moved))
}

/** The element turned, where it rests and with every key of its turning: a finger that turns it turns all of its movement. */
export function turnWhole(page: AxisPage, timeline: Timeline, id: string, by: number): AxisPage {
  const target = moveTarget(id, 'rotate')
  const turned = (value: ParameterValue) => clamp(Number(value) + by, MOVE_RANGES.rotate)
  const turnedPage = patchOverride(page, id, { rotate: upright((page.overrides?.[id]?.rotate ?? 0) + by) || undefined })
  return setTimeline(turnedPage, { ...timeline, tracks: timeline.tracks.map((track) => (track.target === target ? { ...track, keys: track.keys.map((key) => ({ ...key, value: turned(key.value) })) } : track)) })
}

/** Whether an element is out of sight at a frame, or on its way. */
function isAway(timeline: Timeline, id: string, frame: number): boolean {
  const t = frame / frameCount(timeline)
  const { opacity = 1, scale = 1 } = movesAt(timeline, id, t)
  const letters = findTrack(timeline, lettersTarget(id))
  const corners = cornersAt(timeline, id, t)
  const count = frameCount(timeline)
  const moving = readSegments(timeline, id).some(({ a, b }) => (a < frame && frame < b) || frame + count < b)
  return moving || !opacity || !scale || (!!letters && !letters.muted && valueAt(letters, t) === 0) || (!!corners && isClosed(corners))
}

/** The frame the page is looked at and worked on at: everything that comes in has come, and as little as can be has left. */
export function restFrame({ timeline, elements }: Pick<ResolvedPage, 'timeline' | 'elements'>): number {
  const count = frameCount(timeline)
  const ids = elements.map(({ id }) => id).filter((id) => timeline.tracks.some(({ target, muted }) => !muted && target.startsWith(`${id}.`)))
  const ends = [...new Set(ids.flatMap((id) => readSegments(timeline, id).map(({ b }) => b % count)))].sort((p, q) => q - p)
  const away = (frame: number) => ids.filter((id) => isAway(timeline, id, frame)).length
  let best = { frame: 0, away: away(0) }
  // The latest of the best, and the loop's start only when nothing is better.
  for (const frame of ends.toReversed()) {
    const now = away(frame)
    if (now <= best.away) best = { frame, away: now }
  }
  return best.frame
}

/** What a track is at t. */
function valueAt(track: Track, t: number): ParameterValue {
  const at = segmentAt(track, t)!
  const { from, to, fade } = at
  if (typeof from.value === 'number' && typeof to.value === 'number') return from.value + (to.value - from.value) * fade
  return fade < 1 ? from.value : to.value
}

/** Nothing moves any more: what the page has a place for stays as it is when everything is there. */
export function stillPage(page: AxisPage, resolved: ResolvedPage): AxisPage {
  const { timeline } = resolved
  const t = restFrame(resolved) / frameCount(timeline)
  return timeline.tracks.reduce((now, track) => {
    const value = valueAt(track, t)
    const without = { ...timeline, tracks: timeline.tracks.slice(timeline.tracks.indexOf(track)) }
    // Something that would rest out of sight is as the layout has it.
    const gone = parseTarget(track.target)?.move === 'opacity' && !value
    return track.muted || gone ? setTimeline(now, { ...without, tracks: without.tracks.slice(1) }) : holdStill(now, without, track.target, value)
  }, page)
}

/** The part of the page's height that is its head, and the em size under which words are small print, as a share of it. */
const HEAD = 0.4
const SMALL = 0.03

/** The way in that suits an element: what stands at the head drops, a shape slides in, small print only fades, the rest rises. */
function entranceOf(page: ResolvedPage, element: ResolvedElement, rect: Rect | undefined): Preset {
  const { height } = RATIO_SIZES[page.canvas]
  if (!rect || isGround(page, element)) return 'fade'
  if (element.kind === 'shape') return 'side'
  if (element.kind !== 'text') return 'rise'
  if (element.text.size < SMALL * height) return 'fade'
  return rect.y + rect.h / 2 < HEAD * height ? 'drop' : 'rise'
}

/** Where an element's frame lies on the page; none for one that lies on all of it. */
export function restsAt({ overrides, grid }: Pick<ResolvedPage, 'overrides' | 'grid'>, element: ResolvedElement): Rect | undefined {
  const frame = overrides[element.id]?.frame ?? ownFrame(element)
  return frame && frameRect(grid, frame)
}

/** Everything comes in, one after the other as the page is read, each in the way that suits it, and stays to the loop's end. */
export function enterAll(page: ResolvedPage): Timeline {
  const { timeline, elements, overrides } = page
  const shown = elements.filter(({ id }) => !overrides[id]?.hidden)
  const rects = new Map(shown.map((element) => [element.id, restsAt(page, element)]))
  // The ground first, then shapes, before the words that stand on them.
  const rank = (element: ResolvedElement) => (isGround(page, element) ? -2 * RATIO_SIZES[page.canvas].height : element.kind === 'shape' ? -RATIO_SIZES[page.canvas].height : 0) + (rects.get(element.id)?.y ?? page.grid.area.y)
  const inOrder = shown.toSorted((p, q) => rank(p) - rank(q))
  const start = inOrder.reduce((now, { id }) => withoutMoves(now, id), timeline)
  const count = frameCount(start)
  const long = Math.max(MIN_SEGMENT, Math.min(Math.round(MOTION.enter.seconds * start.fps), Math.floor(count / 3)))
  // All of it is in by the middle of the loop.
  const step = Math.min(Math.round(MOTION.enter.stagger * start.fps), Math.max(0, count / 2 - long) / Math.max(1, inOrder.length - 1))
  const next = inOrder.reduce((now, element, index) => {
    const a = Math.round(index * step)
    const home = homeAt(now, element.id, a + long, overrides[element.id])
    return setSegments(now, element.id, [presetSegment(element.id, 'in', entranceOf(page, element, rects.get(element.id)), [a, a + long], home, farOf(page))])
  }, start)
  return onCurve(page.timeline, start, next)
}

