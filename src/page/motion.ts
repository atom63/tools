import { isRecord } from '../config/resolve'
import type { ConfigIssue } from '../config/types'
import { EFFECT_IDS, EFFECTS, type EffectId, type EffectValues } from '../effects/effects'
import { LIGHT_AT } from '../finish/finish'
import { FOLD_AMOUNT } from '../fold/fold'
import type { ParameterValue } from '../engine/parameterSchema'
import { CURVES } from '../motion/curves'
import { LETTER_MOVES, LETTER_ORDERS, LETTER_UNITS, letterStyle, type LetterStyle, type Way } from '../motion/letters'
import { MOTION } from '../motion/tokens'
import { CORNER_COUNT, FLAT, isClosed, pullShape, type Corners } from '../shape/warp'
import { MAX_SEED, type SeedBlend } from '../tools/seed'
import { addTrack, emptyTimeline, findTrack, frameCount, MAX_TIMELINE_FRAMES, parameterValueAt, removeKey, removeTrack, seedAt, segmentAt, snapTime, timelineEase, type Ease, type Keyframe, type Timeline, type Track } from '../tools/timeline'
import { GRAIN_PARAMETER } from '../tools/request'
import type { ToolDefinition } from '../tools/types'
import type { LettersAt } from './letters'
import type { Layer } from './render'
import type { AxisPage, PageTimeline, ResolvedPage } from './types'

/*
 * What moves on a page. A track keys one property of one element; everything on the page shares one curve. The
 * layout is where an element rests: a position is a distance from there and a scale a multiple of its size
 * there, so a layout that is generated again keeps its movement, and text never wraps differently on the way.
 * Only a track inside a picture, on its seed or a parameter of its tool, has the picture drawn again for a frame.
 */

export const MOVES = ['position', 'scale', 'rotate', 'opacity'] as const
export type Move = (typeof MOVES)[number]
/** The accepted numbers, ends included: canvas px, a multiple, degrees clockwise, 0 to 1. */
export const MOVE_RANGES = { position: [-20000, 20000], scale: [0, 50], rotate: [-3600, 3600], opacity: [0, 1] } as const

/** One of the tracks that belong to no element: how far the page is folded, 0 open to 1 closed. No move is called `amount`, so an element with the id `fold` has targets of its own. */
export const FOLD_TARGET = 'fold.amount'

/** Another: where the light on the page's finishes stands. */
export const LIGHT_TARGET = 'light.sweep'
/** And how strong an effect is. */
type EffectTarget = `effects.${EffectId}.amount`
export const effectTarget = (id: EffectId): EffectTarget => `effects.${id}.amount`
export const parseEffect = (target: string): EffectId | undefined => EFFECT_IDS.find((id) => effectTarget(id) === target)
/** The tracks of the page itself. */
export const PAGE_TARGETS = [FOLD_TARGET, LIGHT_TARGET, ...EFFECT_IDS.map(effectTarget)] as const
export type PageTarget = (typeof PAGE_TARGETS)[number]
export const isPageTarget = (target: unknown): target is PageTarget => PAGE_TARGETS.includes(target as PageTarget)

export interface Shift {
  x: number
  y: number
}

/** A track's target. Element ids hold no dot. */
export const moveTarget = (id: string, move: Move) => `${id}.${move}`

export function parseTarget(target: string): { id: string; move: Move } | undefined {
  const [id, name, ...rest] = target.split('.')
  const move = MOVES.find((item) => item === name)
  return move && id && !rest.length ? { id, move } : undefined
}

/** What a track inside a picture keys: a number among its tool's parameters, or its seed when none is named. */
export interface Inner {
  id: string
  parameter?: string
}

export const innerTarget = ({ id, parameter }: Inner) => (parameter === undefined ? `${id}.seed` : `${id}.parameters.${parameter}`)

/** Parameter ids hold dots of their own. */
export function parseInner(target: string): Inner | undefined {
  const [, id, seed, parameter] = /^([^.]+)\.(?:(seed)|parameters\.(.+))$/.exec(target) ?? []
  return id ? (seed ? { id } : { id, parameter }) : undefined
}

/** The track of a text's letters: how much of the text has come in, 0 none to 1 all. */
export const lettersTarget = (id: string) => `${id}.letters`
export const parseLetters = (target: string): string | undefined => /^([^.]+)\.letters$/.exec(target)?.[1]
const LETTER_KEYS = [0, 1] as const

/** The track of a shape's corners: how far each is from where it rests. */
export const cornersTarget = (id: string) => `${id}.corners`
export const parseCorners = (target: string): string | undefined => /^([^.]+)\.corners$/.exec(target)?.[1]
/** How far a corner can be pulled, in widths and heights of the shape. */
export const CORNER_RANGE = [-20, 20] as const

/** The element a track belongs to; none for the page's own. */
export const elementOf = (target: string) => (parseTarget(target) ?? parseInner(target))?.id ?? parseLetters(target) ?? parseCorners(target)

/** The numbers of a tool that a page can key. The page has its own grain, sets its own type, and cuts a tape by its frame. */
export const innerParameters = (tool: ToolDefinition) => tool.parameters.filter((parameter) => parameter.kind === 'range' && !parameter.id.startsWith('layout.') && parameter.id !== GRAIN_PARAMETER && parameter.id !== tool.piece?.cut)

/** The numbers a key of a picture's own track may hold; undefined when its tool has no such number. */
export function innerRange({ parameter }: Inner, tool: ToolDefinition): readonly [number, number] | undefined {
  if (parameter === undefined) return [1, MAX_SEED]
  const definition = innerParameters(tool).find(({ id }) => id === parameter)
  return definition?.kind === 'range' ? [definition.min, definition.max] : undefined
}

/** In the timeline a position is one value, `x|y`, so that both numbers share their keys; in a file it is `[x, y]`. */
export const formatShift = ({ x, y }: Shift) => `${x}|${y}`
export function parseShift(value: ParameterValue): Shift {
  const [x, y] = String(value).split('|').map(Number)
  return { x: x || 0, y: y || 0 }
}

/** Corners are one value too, the eight numbers in the order a file has them. */
export const formatCorners = (corners: Corners) => corners.map(formatShift).join('|')
export function parseCornersValue(value: ParameterValue): Corners {
  const numbers = String(value).split('|').map(Number)
  return FLAT.map((_, i) => ({ x: numbers[2 * i] || 0, y: numbers[2 * i + 1] || 0 })) as unknown as Corners
}

/** The page's timeline as its file holds it; undefined when it says nothing. */
export function writeTimeline(timeline: Timeline): PageTimeline | undefined {
  const { seconds, fps, tracks } = timeline
  const empty = emptyTimeline()
  if (!tracks.length && seconds === empty.seconds && fps === empty.fps) return undefined
  return {
    seconds,
    fps,
    ease: timelineEase(timeline),
    tracks: tracks.map(({ target, keys, muted, in: enters, out: leaves }) => ({
      target,
      keys: keys.map(({ t, value }) => {
        if (parseCorners(target)) return { t, value: parseCornersValue(value).map(({ x, y }): [number, number] => [x, y]) }
        if (parseTarget(target)?.move !== 'position') return { t, value: Number(value) }
        const { x, y } = parseShift(value)
        return { t, value: [x, y] as [number, number] }
      }),
      ...(muted ? { muted } : {}),
      ...(enters ? { in: enters } : {}),
      ...(leaves ? { out: leaves } : {}),
    })),
  }
}

/** How a text comes or leaves, as its file says it; what is left out goes as the move usually does. */
function readStyle(raw: unknown, way: Way, path: string, warn: (path: string, message: string) => void): LetterStyle {
  if (raw !== undefined && !isRecord(raw)) warn(path, 'not an object; ignored')
  const given = isRecord(raw) ? raw : {}
  const pick = <T extends string>(key: string, list: readonly T[], fallback: T): T => {
    const found = list.find((item) => item === given[key])
    if (given[key] !== undefined && !found) warn(`${path}.${key}`, `must be one of ${list.join(', ')}; ${fallback} is used`)
    return found ?? fallback
  }
  for (const key of Object.keys(given)) if (!['move', 'by', 'order', 'stagger'].includes(key)) warn(`${path}.${key}`, 'not understood; ignored')
  const usual = letterStyle(pick('move', LETTER_MOVES, 'rise'), way)
  const { stagger } = given
  const fits = typeof stagger === 'number' && stagger >= 0 && stagger <= 1
  if (stagger !== undefined && !fits) warn(`${path}.stagger`, `must be a number from 0 to 1; ${usual.stagger} is used`)
  return { move: usual.move, by: pick('by', LETTER_UNITS, usual.by), order: pick('order', LETTER_ORDERS, usual.order), stagger: fits ? stagger : usual.stagger }
}

/** Reads a page's timeline; what it cannot use is dropped with a warning. `drawn` holds the tools of its pictures by element id, `texts` the ids of its texts, `shapes` those of its shapes, `effects` the effects that are on. */
export function readTimeline(raw: unknown, ids: Set<string>, issues: ConfigIssue[], folds = false, drawn: Map<string, ToolDefinition> = new Map(), texts: Set<string> = new Set(), shapes: Set<string> = new Set(), effects: EffectValues = {}): Timeline {
  if (raw === undefined) return emptyTimeline()
  const warn = (path: string, message: string) => issues.push({ level: 'warning', path: path ? `timeline.${path}` : 'timeline', message })
  if (!isRecord(raw) || !(Number(raw.seconds) > 0) || !(Number(raw.fps) > 0) || !Array.isArray(raw.tracks)) {
    warn('', 'needs seconds > 0, fps > 0 and a tracks list; ignored')
    return emptyTimeline()
  }
  for (const key of Object.keys(raw)) if (!['seconds', 'fps', 'ease', 'tracks'].includes(key)) warn(key, 'not understood; ignored')
  const timeline: Timeline = { seconds: Number(raw.seconds), fps: Number(raw.fps), tracks: [] }
  if (timeline.seconds * timeline.fps > MAX_TIMELINE_FRAMES) warn('', `longer than ${MAX_TIMELINE_FRAMES} frames; it plays faster than asked`)
  const ease = CURVES.find((name) => name === raw.ease) ?? 'smooth'
  if (raw.ease !== undefined && raw.ease !== ease) warn('ease', `not one of ${CURVES.join(', ')}; smooth is used`)
  for (const [index, track] of raw.tracks.entries()) {
    const at = `tracks.${index}`
    const target = isRecord(track) && typeof track.target === 'string' ? parseTarget(track.target) : undefined
    const folding = folds && isRecord(track) && track.target === FOLD_TARGET
    const inner = isRecord(track) && typeof track.target === 'string' ? parseInner(track.target) : undefined
    const tool = inner && drawn.get(inner.id)
    const lettered = isRecord(track) && typeof track.target === 'string' && texts.has(parseLetters(track.target) ?? '')
    const pulled = isRecord(track) && typeof track.target === 'string' && shapes.has(parseCorners(track.target) ?? '')
    const effect = isRecord(track) && typeof track.target === 'string' ? parseEffect(track.target) : undefined
    const range = effect ? effects[effect] && EFFECT_KEYS[effect] : pulled ? CORNER_RANGE : folding ? FOLD_KEYS : isRecord(track) && track.target === LIGHT_TARGET ? LIGHT_KEYS : lettered ? LETTER_KEYS : target ? (ids.has(target.id) ? MOVE_RANGES[target.move] : undefined) : inner && tool && innerRange(inner, tool)
    if (!isRecord(track) || !range || !Array.isArray(track.keys)) {
      warn(at, `needs keys and a target: the id of an element, a dot and one of ${MOVES.join(', ')}; the id of a text and .letters; the id of a shape and .corners; the id of a picture and .seed or .parameters.<a number of its tool>; ${LIGHT_TARGET}; effects.<an effect that is on>.amount; or ${FOLD_TARGET} on a page with a fold; dropped`)
      continue
    }
    if (findTrack(timeline, track.target as string)) {
      warn(at, `${String(track.target)} already has a track; dropped`)
      continue
    }
    const keys = readKeys(timeline, range, pulled ? 'corners' : target?.move === 'position' ? 'pair' : inner && inner.parameter === undefined ? 'whole' : 'number', ease, track.keys, at, warn)
    const styles = lettered ? { in: readStyle(track.in, 'in', `${at}.in`, warn), out: readStyle(track.out, 'out', `${at}.out`, warn) } : {}
    if (keys.length) timeline.tracks.push({ target: track.target as string, keys, ...(track.muted === true ? { muted: true } : {}), ...styles })
    else warn(at, 'has no valid keys; dropped')
  }
  return timeline
}

const FOLD_KEYS = [FOLD_AMOUNT.min, FOLD_AMOUNT.max] as const
const LIGHT_KEYS = [LIGHT_AT.min, LIGHT_AT.max] as const
const EFFECT_KEYS = Object.fromEntries(EFFECT_IDS.map((id) => {
  const { min, max } = EFFECTS[id].find((parameter) => parameter.id === 'amount')!
  return [id, [min, max]]
})) as unknown as Record<EffectId, readonly [number, number]>

/** What a key holds, in words. */
const VALUES = { number: 'a number', whole: 'a whole number', pair: '[x, y], each', corners: 'four corners as [x, y], each' } as const

function readKeys(timeline: Timeline, [min, max]: readonly [number, number], kind: keyof typeof VALUES, ease: Ease, raw: unknown[], path: string, warn: (path: string, message: string) => void): Keyframe[] {
  const fits = (value: unknown): value is number => typeof value === 'number' && value >= min && value <= max && (kind !== 'whole' || Number.isInteger(value))
  const byFrame = new Map<number, Keyframe>()
  for (const [index, key] of raw.entries()) {
    const at = `${path}.keys.${index}`
    if (!isRecord(key) || typeof key.t !== 'number' || !(key.t >= 0 && key.t < 1)) {
      warn(at, 'needs a loop position t from 0 to below 1; dropped')
      continue
    }
    const isPair = (value: unknown): value is [number, number] => Array.isArray(value) && value.length === 2 && value.every(fits)
    const shift = ([x, y]: [number, number]) => formatShift({ x, y })
    const value = kind === 'pair' ? (isPair(key.value) ? shift(key.value) : undefined) : kind === 'corners' ? (Array.isArray(key.value) && key.value.length === CORNER_COUNT && key.value.every(isPair) ? key.value.map(shift).join('|') : undefined) : fits(key.value) ? key.value : undefined
    if (value === undefined) {
      warn(`${at}.value`, `must be ${VALUES[kind]} from ${min} to ${max}; dropped`)
      continue
    }
    const t = snapTime(timeline, key.t)
    if (byFrame.has(t)) warn(at, 'shares a frame with an earlier key; the earlier one is dropped')
    byFrame.set(t, { t, value, ease })
  }
  return [...byFrame.values()].sort((a, b) => a.t - b.t)
}

/** What the timeline makes of an element at t: only the properties that have a track that is not muted. */
export function movesAt(timeline: Timeline, id: string, t: number): { position?: Shift; scale?: number; rotate?: number; opacity?: number } {
  const moves: ReturnType<typeof movesAt> = {}
  for (const track of timeline.tracks) {
    const target = parseTarget(track.target)
    const at = target?.id === id && !track.muted ? segmentAt(track, t) : undefined
    if (!target || !at) continue
    // A spring may swing past its end, but not past what a key can hold.
    const [min, max] = MOVE_RANGES[target.move]
    const between = (a: number, b: number) => Math.min(max, Math.max(min, a + (b - a) * (target.move === 'opacity' ? at.fade : at.u)))
    if (target.move === 'position') {
      const [from, to] = [parseShift(at.from.value), parseShift(at.to.value)]
      moves.position = { x: between(from.x, to.x), y: between(from.y, to.y) }
    } else moves[target.move] = between(Number(at.from.value), Number(at.to.value))
  }
  return moves
}

/** Where a shape's corners are at t; nothing where no track pulls them. */
export function cornersAt(timeline: Timeline, id: string, t: number): Corners | undefined {
  const track = findTrack(timeline, cornersTarget(id))
  const at = track && !track.muted ? segmentAt(track, t) : undefined
  if (!at) return undefined
  const [from, to] = [parseCornersValue(at.from.value), parseCornersValue(at.to.value)]
  const [min, max] = CORNER_RANGE
  // A spring may swing past its end, but a shape that is closed there does not come out on the other side.
  const u = Math.min(isClosed(to) ? 1 : Infinity, Math.max(isClosed(from) ? 0 : -Infinity, at.u))
  const between = (a: number, b: number) => Math.min(max, Math.max(min, a + (b - a) * u))
  return from.map(({ x, y }, i) => ({ x: between(x, to[i].x), y: between(y, to[i].y) })) as unknown as Corners
}

/** A shape as its corners have it. Closed onto a line it is not there at all, its outline neither. */
function pull(layer: Extract<Layer, { kind: 'shape' }>, corners: Corners): Layer {
  const shape = pullShape(layer.shape, corners)
  const { x, y, scale } = layer
  const { box } = shape
  return { ...layer, shape, corners, box: { x: x + box.x * scale.x, y: y + box.y * scale.y, w: box.w * scale.x, h: box.h * scale.y }, ...(isClosed(corners) ? { opacity: 0 } : {}) }
}

/** What a text's letters do at t; nothing where the whole text stands still. */
export function lettersAt(timeline: Timeline, id: string, t: number): LettersAt | undefined {
  const track = findTrack(timeline, lettersTarget(id))
  const at = track && !track.muted ? segmentAt(track, t) : undefined
  if (!track || !at) return undefined
  const [from, to] = [Number(at.from.value), Number(at.to.value)]
  if (from === 1 && (to === 1 || at.x === 0)) return undefined
  const way = to < from ? 'out' : 'in'
  return { style: track[way] ?? letterStyle('rise', way), way, from, to, x: at.x, ease: at.from.ease }
}

/** Whether a text's letters change to others on their way, in or out. */
export function scrambles(timeline: Timeline, id: string): boolean {
  const track = findTrack(timeline, lettersTarget(id))
  return track?.in?.move === 'scramble' || track?.out?.move === 'scramble'
}

/** The styles of a text's letters, the way in or out changed. The timeline is as it was when the text has no such track. */
export function setLetters(timeline: Timeline, id: string, way: Way, style: LetterStyle): Timeline {
  return { ...timeline, tracks: timeline.tracks.map((track) => (track.target === lettersTarget(id) ? { ...track, [way]: style } : track)) }
}

/** A picture's own tracks that are not muted: while there are any, its tool draws every frame. */
export const innerTracks = (timeline: Timeline, id: string) => timeline.tracks.filter(({ target, muted }) => !muted && parseInner(target)?.id === id)

/** What a picture is drawn from at t: its seed and its parameters, as far as its tracks key them. */
export function innerAt(timeline: Timeline, { id, tool }: { id: string; tool: ToolDefinition }, t: number): { seed?: number; seedBlend?: SeedBlend; parameters: Record<string, ParameterValue> } {
  const drawn: ReturnType<typeof innerAt> = { parameters: {} }
  for (const track of innerTracks(timeline, id)) {
    const { parameter } = parseInner(track.target)!
    if (parameter === undefined) Object.assign(drawn, seedAt(track, t))
    else {
      const definition = tool.parameters.find((item) => item.id === parameter)
      const value = definition && parameterValueAt(definition, track, t)
      if (definition?.kind !== 'range' || value === undefined) continue
      // A spring may swing past its end, but not past what the tool takes.
      drawn.parameters[parameter] = Math.min(definition.max, Math.max(definition.min, Number(value)))
    }
  }
  return drawn
}

/** What one of the page's own tracks says at t. */
function pageValueAt(timeline: Timeline, target: PageTarget, t: number): number | undefined {
  const track = findTrack(timeline, target)
  const at = track && !track.muted ? segmentAt(track, t) : undefined
  return at && Number(at.from.value) + (Number(at.to.value) - Number(at.from.value)) * at.fade
}

/** How far the page is folded at t: what its track says, else what the page does. */
export const foldAmountAt = ({ fold, timeline }: Pick<ResolvedPage, 'fold' | 'timeline'>, t: number): number => pageValueAt(timeline, FOLD_TARGET, t) ?? fold?.amount ?? 0

/** Where the light stands at t, the same way. */
export const lightAt = ({ light, timeline }: Pick<ResolvedPage, 'light' | 'timeline'>, t: number): number => pageValueAt(timeline, LIGHT_TARGET, t) ?? light

/** The effects whose strength has a track that plays. */
export const effectTracks = ({ effects, timeline }: Pick<ResolvedPage, 'effects' | 'timeline'>): EffectId[] =>
  timeline.tracks.flatMap(({ target, muted }) => {
    const id = parseEffect(target)
    return id && !muted && effects[id] ? [id] : []
  })

/** The effects at t. A spring may carry a bend or a split past its end; a share of dots or grain stays a share. */
export function effectsAt(page: Pick<ResolvedPage, 'effects' | 'timeline'>, t: number): EffectValues {
  const now = { ...page.effects }
  for (const id of effectTracks(page)) {
    const amount = pageValueAt(page.timeline, effectTarget(id), t)
    if (amount !== undefined) now[id] = { ...now[id], amount: id === 'halftone' || id === 'grain' ? Math.min(1, Math.max(0, amount)) : amount }
  }
  return now
}

/** Whether anything on the page takes the light. White ink does nothing by itself: it is there for a board under it. */
export const shines = ({ finish, elements }: { finish?: object; elements: { finish?: { kind: string }; acrylic?: object }[] }) => !!finish || elements.some((element) => element.acrylic || (element.finish && element.finish.kind !== 'white'))

/** The light goes over the page and back. */
export function sweepLight(timeline: Timeline): Timeline {
  const keys: Keyframe[] = [[0, LIGHT_AT.min], [0.5, LIGHT_AT.max]].map(([t, value]) => ({ t: snapTime(timeline, t), value, ease: timelineEase(timeline) }))
  return addTrack({ ...timeline, tracks: timeline.tracks.filter(({ target }) => target !== LIGHT_TARGET) }, { target: LIGHT_TARGET, keys })
}

/** The page opens, lies open for a moment and closes again; it starts and ends the loop closed. */
export function openAndClose(timeline: Timeline): Timeline {
  const keys: Keyframe[] = [[0, 1], [0.15, 1], [0.45, 0], [0.65, 0], [0.95, 1]].map(([t, value]) => ({ t: snapTime(timeline, t), value, ease: timelineEase(timeline) }))
  return addTrack({ ...timeline, tracks: timeline.tracks.filter(({ target }) => target !== FOLD_TARGET) }, { target: FOLD_TARGET, keys })
}

/** The placed elements at loop position t. */
export function moveLayers(layers: Layer[], timeline: Timeline, t: number): Layer[] {
  if (!timeline.tracks.length) return layers
  return layers.map((layer) => {
    const { position: shift = layer.shift, scale: zoom = layer.zoom, rotate = layer.rotate, opacity = layer.opacity } = movesAt(timeline, layer.id, t)
    const letters = layer.kind === 'text' ? lettersAt(timeline, layer.id, t) : undefined
    const moved = { ...layer, shift, zoom, rotate, opacity, ...(letters ? { letters } : {}) }
    const corners = moved.kind === 'shape' ? cornersAt(timeline, layer.id, t) : undefined
    return corners && moved.kind === 'shape' ? pull(moved, corners) : moved
  })
}

/** The page with another timeline. */
export function setTimeline(page: AxisPage, timeline: Timeline): AxisPage {
  const next = { ...page, timeline: writeTimeline(timeline) }
  if (!next.timeline) delete next.timeline
  return next
}

/**
 * A target's key at t is taken off again. `rest` is the page with the value where it is kept when nothing moves:
 * without its last key the target stands still, and stays as it was seen.
 */
export function takeKey(page: AxisPage, timeline: Timeline, target: string, t: number, rest: (page: AxisPage) => AxisPage = (now) => now): AxisPage {
  const next = removeKey(timeline, target, snapTime(timeline, t))
  return findTrack(next, target) ? setTimeline(page, next) : rest(setTimeline(page, next))
}

/** A target stands still again, all its keys gone; `rest` as for one key. */
export const holdStill = (page: AxisPage, timeline: Timeline, target: string, rest: (page: AxisPage) => AxisPage): AxisPage => rest(setTimeline(page, removeTrack(timeline, target)))

/** The page without the tracks of elements, of a fold, of effects or of finishes it no longer has. */
export function dropLostTracks(page: AxisPage): AxisPage {
  if (!page.timeline) return page
  const ids = new Set(page.elements.map(({ id }) => id))
  const stays = (target: string) => {
    const effect = parseEffect(target)
    if (effect) return !!page.effects?.[effect]
    if (target === FOLD_TARGET) return !!page.fold
    return target === LIGHT_TARGET ? shines(page) : ids.has(elementOf(target) ?? '')
  }
  const tracks = page.timeline.tracks.filter(({ target }) => stays(target))
  return tracks.length === page.timeline.tracks.length ? page : { ...page, timeline: { ...page.timeline, tracks } }
}

/** The page with an element's tracks copied to another. */
export function copyTracks(page: AxisPage, from: string, to: string): AxisPage {
  if (!page.timeline) return page
  const copies = page.timeline.tracks.flatMap((track) => {
    return elementOf(track.target) === from ? [{ ...track, target: to + track.target.slice(from.length) }] : []
  })
  return copies.length ? { ...page, timeline: { ...page.timeline, tracks: [...page.timeline.tracks, ...copies] } } : page
}

/** The page without the tracks inside one of its pictures. */
export function dropInnerTracks(page: AxisPage, id: string): AxisPage {
  if (!page.timeline?.tracks.some(({ target }) => parseInner(target)?.id === id)) return page
  return { ...page, timeline: { ...page.timeline, tracks: page.timeline.tracks.filter(({ target }) => parseInner(target)?.id !== id) } }
}

/** What enters: an element, the opacity it rests at, and whether it rises (a picture lying on the whole page only fades). */
export interface Entrance {
  id: string
  opacity: number
  rises: boolean
}

/**
 * The elements come in one after another and leave together, `MOTION.enter.seconds` for every move: each fades
 * while it rises by `rise` px to its place, and goes back the way it came. Tracks these elements had for the
 * same properties are replaced.
 */
export function enterInTurn(timeline: Timeline, entrances: Entrance[], rise: number): Timeline {
  const count = frameCount(timeline)
  const length = Math.max(1, Math.min(Math.round(MOTION.enter.seconds * timeline.fps), Math.floor(count / 3)))
  const leave = count - length
  // The last one still rests a while before all leave.
  const step = Math.min(Math.round(MOTION.enter.stagger * timeline.fps), Math.floor(Math.max(0, leave - 2 * length) / Math.max(1, entrances.length - 1)))
  const replaced = new Set(entrances.flatMap(({ id, rises }) => [moveTarget(id, 'opacity'), ...(rises ? [moveTarget(id, 'position')] : [])]))
  let next: Timeline = { ...timeline, tracks: timeline.tracks.filter(({ target }) => !replaced.has(target)) }
  entrances.forEach(({ id, opacity, rises }, index) => {
    const start = index * step
    const track = (move: Move, away: ParameterValue, home: ParameterValue): Track => {
      const byFrame = new Map([[0, away], [start, away], [start + length, home], [leave, home]])
      return { target: moveTarget(id, move), keys: [...byFrame].map(([frame, value]) => ({ t: frame / count, value, ease: 'smooth' })) }
    }
    if (rises) next = addTrack(next, track('position', formatShift({ x: 0, y: rise }), formatShift({ x: 0, y: 0 })))
    next = addTrack(next, track('opacity', 0, opacity))
  })
  return next
}
