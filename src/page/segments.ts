import type { ParameterValue } from '../engine/parameterSchema'
import { MOTION } from '../motion/tokens'
import { addTrack, findTrack, frameCount, segmentAt, sortedKeys, timelineEase, type Keyframe, type Timeline, type Track } from '../tools/timeline'
import { closedOnto, EDGES, FLAT, isClosed, type Corners, type Edge } from '../shape/warp'
import { CORNER_RANGE, cornersTarget, formatCorners, formatShift, isPageTarget, lettersTarget, moveTarget, parseCorners, parseCornersValue, parseInner, parseLetters, parseShift, parseTarget, type Move, type Shift } from './motion'

/*
 * The timeline read as moves instead of keys. A segment is a stretch of frames in which an element changes:
 * keys of its tracks that start and end together are one segment, so an entrance is one thing to drag however
 * many properties it moves. Segments are only a way to read and write tracks; the page file holds keys as before.
 *
 * Between two segments an element holds still. Where the one before leaves a property somewhere else than the
 * next one picks it up, a cut of one frame sets it back: at the loop's seam when that lies between them, else on
 * the frame before the next one.
 */

/** One property's travel. `b` is past the last frame when it crosses the loop's seam. */
export interface Part {
  target: string
  a: number
  b: number
  from: ParameterValue
  to: ParameterValue
}

export interface Segment {
  a: number
  b: number
  parts: Part[]
}

/** The shortest a hand can make a segment, in frames: at one frame it would be a cut. */
export const MIN_SEGMENT = 3

/** The row of what happens inside a picture, apart from how the picture moves. No element id holds a dot. */
export const innerRow = (id: string) => `${id}.inner`
/** The picture whose own row this is. */
export const innerRowOf = (row: string) => (row.endsWith('.inner') ? row.slice(0, -'.inner'.length) : undefined)
/** The row of a target: its element, the inside of its picture, or one of the page's own, whose target no element id can be. */
export function rowOf(target: string): string {
  if (isPageTarget(target)) return target
  const inner = parseInner(target)
  return inner ? innerRow(inner.id) : (parseTarget(target)?.id ?? parseLetters(target) ?? parseCorners(target) ?? target)
}
export const tracksOf = (timeline: Timeline, row: string) => timeline.tracks.filter(({ target }) => rowOf(target) === row)

const same = (a: ParameterValue, b: ParameterValue) => String(a) === String(b)
const isCut = ({ a, b }: Part) => b - a === 1
const byStart = (p: { a: number }, q: { a: number }) => p.a - q.a

/** Every stretch in which a track changes, cuts included. */
function changesOf(track: Track, count: number): Part[] {
  const keys = sortedKeys(track).map(({ t, value }) => ({ frame: Math.round(t * count), value }))
  if (keys.length < 2) return []
  return keys.flatMap(({ frame, value }, i) => {
    const next = keys[(i + 1) % keys.length]
    return same(value, next.value) ? [] : [{ target: track.target, a: frame, b: next.frame + (i === keys.length - 1 ? count : 0), from: value, to: next.value }]
  })
}

/** The cuts of a track that are its own, not the ones that writing its segments makes. */
function ownCuts(track: Track, count: number): Part[] {
  const changes = changesOf(track, count)
  return changes.filter((part, i) => isCut(part) && part.b < count && !(i > 0 && changes[i + 1]?.a === part.b && !isCut(changes[i + 1])))
}

export function readSegments(timeline: Timeline, row: string): Segment[] {
  const count = frameCount(timeline)
  const parts = tracksOf(timeline, row).flatMap((track) => changesOf(track, count).filter((part) => !isCut(part))).sort(byStart)
  const segments: Segment[] = []
  for (const part of parts) {
    const last = segments.at(-1)
    if (last && part.a < last.b) {
      last.parts.push(part)
      last.b = Math.max(last.b, part.b)
    } else segments.push({ a: part.a, b: part.b, parts: [part] })
  }
  // The last one may run over the seam into the first ones.
  for (let last = segments.at(-1); last && segments.length > 1 && segments[0].a + count < last.b; ) {
    const first = segments.shift()!
    last.parts.push(...first.parts.map((part) => ({ ...part, a: part.a + count, b: part.b + count })))
    last.b = Math.max(last.b, first.b + count)
  }
  for (const track of tracksOf(timeline, row)) {
    for (const cut of ownCuts(track, count)) {
      const [segment, shift] = holding(segments, cut, count)
      segment?.parts.push({ ...cut, a: cut.a + shift, b: cut.b + shift })
    }
  }
  return segments
}

/** The segment a cut falls in, and how far round the loop it is there. */
function holding(segments: Segment[], cut: Part, count: number): [Segment | undefined, number] {
  for (const shift of [0, count]) {
    const segment = segments.find(({ a, b }) => a <= cut.a + shift && cut.b + shift <= b)
    if (segment) return [segment, shift]
  }
  return [undefined, 0]
}

/** The cuts a row makes while it otherwise holds still. */
function looseCuts(timeline: Timeline, row: string): Part[] {
  const count = frameCount(timeline)
  const segments = readSegments(timeline, row)
  return tracksOf(timeline, row).flatMap((track) => ownCuts(track, count).filter((cut) => !holding(segments, cut, count)[0]))
}

/** A segment at other frames: what moves in it keeps its place within it, and a cut stays one. */
export function retime(segment: Segment, a: number, b: number): Segment {
  const scale = (b - a) / (segment.b - segment.a)
  const at = (frame: number) => a + Math.round((frame - segment.a) * scale)
  return { a, b, parts: segment.parts.map((part) => ({ ...part, a: at(part.a), b: isCut(part) ? at(part.a) + 1 : at(part.b) })) }
}

/** The length at which two keys of a segment are about to meet. */
function tightest(segment: Segment): number {
  const long = segment.b - segment.a
  const edges = [...new Set(segment.parts.flatMap(({ a, b }) => [a, b]))].sort((p, q) => p - q)
  const closest = Math.min(...edges.slice(1).map((edge, i) => edge - edges[i]))
  return Math.min(long, Math.max(MIN_SEGMENT - 1, Math.ceil((2 * long) / closest)))
}

/** Whether a segment can give up its last frame to the cut before the next one. */
const gives = (segment: Segment) => tightest(segment) < segment.b - segment.a

/** How short a hand can make a segment: a frame more than its tightest, so that it can still give one up. One that fills the loop bites its own tail and keeps its length. */
export function shortest(segment: Segment, count: number): number {
  const long = segment.b - segment.a
  return long >= count ? long : Math.min(long, tightest(segment) + 1)
}

/** The frames a segment can move in: from the one before it to the one after it, and a frame off where the earlier of two has none to give. */
export function roomOf(timeline: Timeline, row: string, index: number): [number, number] {
  const count = frameCount(timeline)
  const segments = readSegments(timeline, row)
  const own = segments[index]
  const others = segments.filter((segment) => segment !== own).map((segment) => ({ a: segment.a, b: segment.b + (gives(segment) ? 0 : 1) }))
  const taken = [...others, ...looseCuts(timeline, row)]
  const off = gives(own) ? 0 : 1
  const before = taken.filter(({ a }) => a < own.a).map(({ b }) => b)
  const after = taken.filter(({ a }) => a > own.a).map(({ a }) => a - off)
  const wrapped = taken.filter(({ b }) => b > count).map(({ b }) => b - count)
  const first = Math.min(own.a, ...taken.map(({ a }) => a))
  const end = own.b > count ? count + first - off : first === 0 && own.a > 0 ? count - off : count
  // Its start stays within a loop of its end.
  return [Math.min(own.a, Math.max(0, own.b - count, ...before, ...wrapped)), Math.max(own.b, Math.min(end, ...after))]
}

/** The tracks of a row made to hold these segments, whatever their keys were. */
export function rebuild(timeline: Timeline, row: string, segments: Segment[], targets: string[]): Timeline {
  const count = frameCount(timeline)
  const old = tracksOf(timeline, row)
  const muted = old.length > 0 && old.every((track) => track.muted)
  const ease = timelineEase(timeline)
  let placed = [...segments].sort(byStart)
  const loose = looseCuts(timeline, row)
  const cuts = new Map(targets.map((target) => [target, loose.filter((cut) => cut.target === target)]))

  /** What a track goes through, with the cuts between; undefined when a segment first has to make room for one. */
  function changesFor(target: string): Part[] | undefined {
    const changes = [...placed.flatMap((owner) => owner.parts.map((part) => ({ part, owner }))), ...cuts.get(target)!.map((part) => ({ part, owner: undefined }))]
      .filter(({ part }) => part.target === target && !same(part.from, part.to))
      .map(({ part, owner }) => ({ ...(part.a < count ? part : { ...part, a: part.a - count, b: part.b - count }), whole: part, owner }))
      .sort(byStart)
    const resets: Part[] = []
    for (const [i, part] of changes.entries()) {
      const next = changes[(i + 1) % changes.length]
      if (same(part.to, next.from)) continue
      const last = i === changes.length - 1
      const seam = last && part.b <= count
      const end = seam ? count : next.a + (last ? count : 0)
      if (part.b < end) {
        resets.push({ target, a: end - 1, b: end, from: part.to, to: next.from })
        continue
      }
      const { owner, whole } = part
      if (owner && gives(owner)) placed = placed.map((segment) => (segment === owner ? retime(segment, segment.a, segment.b - 1) : segment))
      else if (owner) return changes
      else cuts.set(target, cuts.get(target)!.filter((cut) => cut !== whole))
      return undefined
    }
    return [...changes, ...resets]
  }

  const made = new Map<string, Track | undefined>()
  for (let i = 0; i < targets.length; ) {
    const target = targets[i]
    const before = placed
    const changes = changesFor(target)
    if (!changes) {
      // A shorter segment is shorter in every track.
      if (placed !== before) i = 0
      continue
    }
    const byFrame = new Map<number, ParameterValue>()
    for (const { a, b, from, to } of changes) byFrame.set(a % count, from).set(b % count, to)
    const keys: Keyframe[] = [...byFrame].sort(([p], [q]) => p - q).map(([frame, value]) => ({ t: frame / count, value, ease }))
    const { in: enters, out: leaves } = old.find((track) => track.target === target) ?? {}
    made.set(target, keys.length ? { target, keys, ...(muted ? { muted } : {}), ...(enters ? { in: enters } : {}), ...(leaves ? { out: leaves } : {}) } : undefined)
    i += 1
  }
  const kept = timeline.tracks.flatMap((track) => (made.has(track.target) ? (made.get(track.target) ?? []) : track))
  const added = [...made].flatMap(([target, track]) => (track && !old.some((item) => item.target === target) ? [track] : []))
  return { ...timeline, tracks: [...kept, ...added] }
}

/** The timeline with a row's segments replaced. A track none of them changes keeps its keys as they are. */
export function setSegments(timeline: Timeline, row: string, segments: Segment[]): Timeline {
  const was = readSegments(timeline, row)
  const partsOf = (list: Segment[], target: string) => JSON.stringify(list.flatMap(({ parts }) => parts).filter((part) => part.target === target).sort(byStart))
  const targets = [...new Set([...was, ...segments].flatMap(({ parts }) => parts.map(({ target }) => target)))]
  if (targets.every((target) => partsOf(was, target) === partsOf(segments, target))) return timeline
  const next = rebuild(timeline, row, segments, targets)
  // Without its entrance an element stays where that took it, not where the layout has it.
  return targets.reduce((now, target) => {
    const rests = findTrack(now, target) ? undefined : homeOf(was, target)
    return rests === undefined || same(rests, restOf(target) ?? rests) ? now : addTrack(now, { target, keys: [{ t: 0, value: rests, ease: timelineEase(timeline) }], ...(findTrack(timeline, target)?.muted ? { muted: true } : {}) })
  }, next)
}

/** What a track holds that only says what the layout says; none where the layout has a say of its own. */
function restOf(target: string): ParameterValue | undefined {
  if (parseCorners(target)) return formatCorners(FLAT)
  const move = parseTarget(target)?.move
  return move === 'position' ? formatShift({ x: 0, y: 0 }) : move === 'scale' ? 1 : undefined
}

/** Where an entrance took a property, or an exit picked it up. */
function homeOf(segments: Segment[], target: string): ParameterValue | undefined {
  for (const segment of segments) {
    const { kind } = describe(segment)
    const parts = kind === 'move' ? [] : segment.parts.filter((part) => part.target === target).sort(byStart)
    if (parts.length) return kind === 'in' ? parts.at(-1)!.to : parts[0].from
  }
  return undefined
}

/** One segment of one row; without a segment it goes. */
export interface Change {
  row: string
  index: number
  segment?: Segment
}

export function changeSegments(timeline: Timeline, changes: Change[]): Timeline {
  const rows = [...new Set(changes.map(({ row }) => row))]
  return rows.reduce((next, row) => {
    const ours = changes.filter((change) => change.row === row)
    const segments = readSegments(next, row).flatMap((segment, index) => {
      const change = ours.find((item) => item.index === index)
      return change ? (change.segment ?? []) : segment
    })
    return setSegments(next, row, segments)
  }, timeline)
}

/** An entrance starts out of sight, an exit ends there; anything else is a move. */
export type SegmentKind = 'in' | 'out' | 'move'

/** The ready-made entrances, and exits the other way: where the element is while it is away, beside being faded out. */
export const PRESETS = {
  rise: { y: 1 },
  fade: {},
  drop: { y: -1 },
  side: { x: -1 },
  zoom: { scale: 0.8 },
  turn: { rotate: -8 },
} as const satisfies Record<string, { x?: number; y?: number; scale?: number; rotate?: number }>
export type Preset = keyof typeof PRESETS
export const PRESET_IDS = Object.keys(PRESETS) as Preset[]
const presetOf = (preset: Preset): { x?: number; y?: number; scale?: number; rotate?: number } => PRESETS[preset]
/** Whether a preset travels, so that it has a distance. */
export const travels = (preset: Preset) => presetOf(preset).x !== undefined || presetOf(preset).y !== undefined

export interface Description {
  kind: SegmentKind
  /** The preset it is; none when it was made by hand. */
  preset?: Preset
  /** How far a preset that travels goes, in canvas px. */
  distance?: number
  /** The text comes or goes piece by piece; its track says how. */
  letters?: true
  /** The edge a shape opens from, or closes onto. */
  opens?: Edge
}

export function describe({ a, b, parts }: Segment): Description {
  const moveOf = ({ target }: Part) => parseTarget(target)?.move
  const gone = (part: Part, edge: 'from' | 'to') => (parseCorners(part.target) ? isClosed(parseCornersValue(part[edge])) : (moveOf(part) === 'opacity' || moveOf(part) === 'scale' || !!parseLetters(part.target)) && Number(part[edge]) === 0)
  const hidden = (edge: 'from' | 'to') =>
    parts.some((part) => gone(part, edge) && (edge === 'from' ? !parts.some((item) => item.target === part.target && item.a < part.a) : !parts.some((item) => item.target === part.target && item.b > part.b)))
  const kind: SegmentKind = hidden('from') === hidden('to') ? 'move' : hidden('from') ? 'in' : 'out'
  if (kind === 'move' || parts.some((part) => part.a !== a || part.b !== b)) return { kind }
  if (parts.length === 1 && parseLetters(parts[0].target)) return { kind, letters: true }
  const [away, home] = kind === 'in' ? (['from', 'to'] as const) : (['to', 'from'] as const)
  if (parts.length === 1 && parseCorners(parts[0].target)) {
    const rest = parseCornersValue(parts[0][home])
    const opens = EDGES.find((edge) => formatCorners(closedOnto(rest, edge)) === String(parts[0][away]))
    return opens ? { kind, opens } : { kind }
  }
  const of = (move: Move) => parts.find((part) => moveOf(part) === move)
  if (Number(of('opacity')?.[away] ?? 1) !== 0) return { kind }
  const others = parts.filter((part) => moveOf(part) !== 'opacity')
  if (!others.length) return { kind, preset: 'fade' }
  if (others.length > 1) return { kind }
  const near = (p: number, q: number) => Math.abs(p - q) < 1e-6
  const [part] = others
  if (moveOf(part) === 'position') {
    const [far, near0] = [parseShift(part[away]), parseShift(part[home])]
    const [x, y] = [far.x - near0.x, far.y - near0.y]
    const distance = Math.abs(x || y)
    const preset = PRESET_IDS.find((id) => travels(id) && near(x, (presetOf(id).x ?? 0) * distance) && near(y, (presetOf(id).y ?? 0) * distance))
    return preset ? { kind, preset, distance } : { kind }
  }
  const by = (id: Preset) => (moveOf(part) === 'scale' ? presetOf(id).scale !== undefined && near(Number(part[away]), Number(part[home]) * presetOf(id).scale!) : presetOf(id).rotate !== undefined && near(Number(part[away]) - Number(part[home]), presetOf(id).rotate!))
  return { kind, preset: PRESET_IDS.find(by) }
}

/** Where an element is when it is not away. */
export interface Home {
  position: Shift
  scale: number
  rotate: number
  opacity: number
}

/** Where an element comes to or leaves from at a frame: what its tracks say there, else the layout. */
export function homeAt(timeline: Timeline, row: string, frame: number, rest: { rotate?: number; opacity?: number } = {}): Home {
  const count = frameCount(timeline)
  const valueOf = (move: Move) => {
    const track = tracksOf(timeline, row).find(({ target }) => target === moveTarget(row, move))
    const at = track && segmentAt(track, (frame % count) / count)
    return at && (at.u < 1 ? at.from.value : at.to.value)
  }
  const [position, scale, rotate, opacity] = [valueOf('position'), valueOf('scale'), valueOf('rotate'), valueOf('opacity')]
  return {
    position: position === undefined ? { x: 0, y: 0 } : parseShift(position),
    scale: Number(scale ?? 1) || 1,
    rotate: Number(rotate ?? rest.rotate ?? 0),
    opacity: Number(opacity ?? 0) || rest.opacity || 1,
  }
}

/** A preset between two frames. */
export function presetSegment(row: string, kind: 'in' | 'out', preset: Preset, [a, b]: readonly [number, number], home: Home, distance: number): Segment {
  const { x = 0, y = 0, scale, rotate } = presetOf(preset)
  const part = (move: Move, away: ParameterValue, at: ParameterValue): Part => ({ target: moveTarget(row, move), a, b, ...(kind === 'in' ? { from: away, to: at } : { from: at, to: away }) })
  const { position } = home
  return {
    a,
    b,
    parts: [
      ...(x || y ? [part('position', formatShift({ x: position.x + x * distance, y: position.y + y * distance }), formatShift(position))] : []),
      ...(scale ? [part('scale', home.scale * scale, home.scale)] : []),
      ...(rotate ? [part('rotate', home.rotate + rotate, home.rotate)] : []),
      part('opacity', 0, home.opacity),
    ],
  }
}

/** A text's letters coming in, or leaving, between two frames. */
export const lettersSegment = (row: string, kind: 'in' | 'out', [a, b]: readonly [number, number]): Segment => ({ a, b, parts: [{ target: lettersTarget(row), a, b, ...(kind === 'in' ? { from: 0, to: 1 } : { from: 1, to: 0 }) }] })

/** Where a shape's corners come to or leave from at a frame. A shape that is closed there opens to how it was drawn. */
export function cornersHome(timeline: Timeline, row: string, frame: number): Corners {
  const count = frameCount(timeline)
  const track = timeline.tracks.find(({ target }) => target === cornersTarget(row))
  const at = track && segmentAt(track, (frame % count) / count)
  const corners = at ? parseCornersValue(at.u < 1 ? at.from.value : at.to.value) : FLAT
  return isClosed(corners) ? FLAT : corners
}

/** A shape opening from one of its edges, or closing onto it, between two frames. */
export function opensSegment(row: string, kind: 'in' | 'out', edge: Edge, [a, b]: readonly [number, number], home: Corners): Segment {
  // The closed end is up to a whole box further out, and a key has to hold that too.
  const [min, max] = CORNER_RANGE
  const within = (value: number) => Math.min(max - 1, Math.max(min + 1, value))
  const near = home.map(({ x, y }) => ({ x: within(x), y: within(y) })) as unknown as Corners
  const [away, at] = [formatCorners(closedOnto(near, edge)), formatCorners(home)]
  return { a, b, parts: [{ target: cornersTarget(row), a, b, ...(kind === 'in' ? { from: away, to: at } : { from: at, to: away }) }] }
}

/** The frames a new entrance or exit takes: an entrance from the frame wanted, an exit at the end. None when there is no room. */
export function roomForNew(timeline: Timeline, row: string, kind: 'in' | 'out', from: number): [number, number] | undefined {
  const count = frameCount(timeline)
  const segments = readSegments(timeline, row)
  const [lo, hi] = kind === 'in' ? [Math.max(0, (segments.at(-1)?.b ?? 0) - count), segments[0]?.a ?? count] : [segments.at(-1)?.b ?? 0, count]
  const long = Math.min(Math.round(MOTION.enter.seconds * timeline.fps), Math.floor(count / 3), hi - lo)
  if (long < MIN_SEGMENT) return undefined
  const a = kind === 'in' ? Math.min(Math.max(from, lo), hi - long) : hi - long
  return [a, a + long]
}

/** One element's part in a page-wide entrance or exit, with the frames it can move in. */
export interface Turn {
  row: string
  index: number
  segment: Segment
  room: [number, number]
  /** The shortest it can get. */
  least: number
}

export function turnOf(timeline: Timeline, row: string, index: number): Turn | undefined {
  const segment = readSegments(timeline, row)[index]
  return segment && { row, index, segment, room: roomOf(timeline, row, index), least: shortest(segment, frameCount(timeline)) }
}

/** The page's entrance, or its exit: each row's first way in, or last way out, in the order they start. */
export function turnsOf(timeline: Timeline, rows: string[], kind: 'in' | 'out'): Turn[] {
  return rows
    .flatMap((row) => {
      const segments = readSegments(timeline, row)
      const test = (segment: Segment) => describe(segment).kind === kind
      const index = kind === 'in' ? segments.findIndex(test) : segments.findLastIndex(test)
      return turnOf(timeline, row, index) ?? []
    })
    .sort((p, q) => p.segment.a - q.segment.a)
}

export const spanOf = (turns: Turn[]) => [Math.min(...turns.map(({ segment }) => segment.a)), Math.max(...turns.map(({ segment }) => segment.b))] as const
const lengthOf = ({ segment }: Turn) => segment.b - segment.a

/** Frames from one start to the next. */
export const staggerOf = (turns: Turn[]) => (turns.length < 2 ? 0 : (turns.at(-1)!.segment.a - turns[0].segment.a) / (turns.length - 1))

/** Turns taken evenly between two frames, each as long as it was: an entrance starts at `a`, an exit ends at `b`. */
export function spread(turns: Turn[], kind: 'in' | 'out', a: number, b: number): Change[] {
  const step = Math.max(0, b - a - Math.max(...turns.map(lengthOf))) / Math.max(1, turns.length - 1)
  const last = turns.length - 1
  return turns.map(({ row, index, segment, room: [lo, hi] }, i) => {
    const long = segment.b - segment.a
    const at = kind === 'in' ? Math.round(a + step * i) : Math.round(b - step * (last - i)) - long
    const start = Math.min(Math.max(at, lo), hi - long)
    return { row, index, segment: retime(segment, start, start + long) }
  })
}

/** The same turns with so many frames between their starts. */
export function stagger(turns: Turn[], kind: 'in' | 'out', step: number): Change[] {
  const [a, b] = spanOf(turns)
  const long = Math.max(...turns.map(lengthOf)) + step * (turns.length - 1)
  return kind === 'in' ? spread(turns, kind, a, a + long) : spread(turns, kind, b - long, b)
}

/** The turns moved together, as far as every one of them has room. */
export function shiftTurns(turns: Turn[], by: number): Change[] {
  const lo = Math.max(...turns.map(({ segment, room }) => room[0] - segment.a))
  const hi = Math.min(...turns.map(({ segment, room }) => room[1] - segment.b))
  const to = Math.min(Math.max(by, lo), hi)
  return turns.map(({ row, index, segment }) => ({ row, index, segment: retime(segment, segment.a + to, segment.b + to) }))
}

/** Each turn made so long: an entrance keeps its start, an exit its end. */
export function setLength(turns: Turn[], kind: SegmentKind, long: number): Change[] {
  return turns.map(({ row, index, segment, room: [lo, hi], least }) => {
    if (kind === 'out') return { row, index, segment: retime(segment, Math.max(lo, segment.b - Math.max(least, long)), segment.b) }
    return { row, index, segment: retime(segment, segment.a, Math.min(hi, segment.a + Math.max(least, long))) }
  })
}
