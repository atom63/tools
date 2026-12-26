import { Button, ToggleGroup, ToggleGroupItem } from '@atom63/ui-react'
import { ChevronRight, Eye, EyeOff, Pause, Play, Plus, X } from 'lucide-react'
import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { SelectField } from '../components/fields'
import { Hint } from '../components/Hint'
import { KeyButton } from '../components/KeyButton'
import { ValueTrack } from '../components/ValueTrack'
import type { ParameterValue } from '../engine/parameterSchema'
import { usePlayhead, type LoopRange } from '../hooks/usePlayhead'
import { useStudioShortcuts } from '../hooks/useStudioShortcuts'
import { useI18n } from '../i18n/context'
import type { MessageKey } from '../i18n/messages/zh'
import { formatRange } from '../lib/formatRange'
import { applyEase, type Ease } from '../motion/curves'
import { letterStyle, presetOf, type LetterMove, type LetterStyle } from '../motion/letters'
import { pageMoves } from '../page/effects'
import { frameRect } from '../page/grid'
import { effectsAt, enterInTurn, FOLD_TARGET, foldAmountAt, innerAt, innerParameters, cornersAt, formatCorners, isPageTarget, lettersAt, lettersTarget, lightAt, PAGE_TARGETS, parseCorners, parseCornersValue, parseEffect, parseInner, parseLetters, parseShift, parseTarget, setLetters, setTimeline, type Entrance, type PageTarget } from '../page/motion'
import {
  changeSegments,
  cornersHome,
  describe,
  homeAt,
  innerRow,
  innerRowOf,
  lettersSegment,
  opensSegment,
  PRESET_IDS,
  presetSegment,
  readSegments,
  retime,
  roomForNew,
  setLength,
  setSegments,
  shiftTurns,
  spanOf,
  spread,
  stagger,
  staggerOf,
  tracksOf,
  travels,
  turnOf,
  turnsOf,
  type Change,
  type Preset,
  type Segment,
  type SegmentKind,
  type Turn,
} from '../page/segments'
import type { ResolvedElement } from '../page/types'
import { findTrack, frameCount, moveKey, removeKey, setKey, setSeconds, setTimelineEase, setTrackMuted, sortedKeys, TIMELINE_SECONDS, timelineEase, type Timeline, type Track } from '../tools/timeline'
import { FLAT, isClosed, type Edge } from '../shape/warp'
import { CurveChooser } from './CurveChooser'
import { EdgeChooser } from './EdgeChooser'
import { ownFrame } from './frames'
import { LetterChooser } from './LetterChooser'
import { poseAt, swingInner, unkey } from './moves'
import { useFrame, type Playhead } from './playhead'
import { useElementName } from './useElementName'
import { EFFECTS } from '../effects/effects'
import type { LayoutEditor } from './useLayoutEditor'

interface PageTimelineProps {
  editor: LayoutEditor
  playhead: Playhead
  playing: boolean
  onPlayingChange: (playing: boolean) => void
  selected?: string
  onSelect: (id: string | undefined) => void
}

/** The page's own row: every entrance, or every exit, as one. */
const PAGE = Symbol('page')
type Row = string | typeof PAGE
/** What the page's own tracks key, in words. */
const pageTrack = (target: PageTarget): MessageKey => {
  const effect = parseEffect(target)
  if (effect) return `page.effect.${effect}`
  return target === FOLD_TARGET ? 'page.fold.amount' : 'page.light'
}

/** Screen px a press may move and still be a click, and that an end of a bar takes. */
const SLOP = 3
const GRIP = 10
/** Frames within which another edge pulls. */
const PULL = 1
/** Frames an arrow moves a bar with Shift. */
const FAR = 5
/** The least and the most a preset travels by hand, in canvas px, and the longest pause between two turns, in seconds. */
const DISTANCE = [8, 400] as const
const STAGGER = 0.6
/** Frames a look at a preset starts before the move and stays after it. */
const LEAD = 3
const REST = 12

type Grip = 'a' | 'b' | 'move'
interface Drag {
  x: number
  /** Px the whole loop takes on screen, negative where it runs from right to left. */
  width: number
  grip: Grip
  turns: Turn[]
  row: Row
  /** A key that is no end of a move, taken by itself. */
  key?: { target: string; frame: number }
  was: Timeline
  next?: Timeline
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const at = (share: number, size?: number) => ({ '--at': `${share * 100}%`, ...(size === undefined ? {} : { '--size': `${size * 100}%` }) }) as CSSProperties

/** The shared curve as the shape of a bar: it fills on the way in and empties on the way out. */
function curveShape(ease: Ease, kind: SegmentKind) {
  if (kind === 'move') return 'M0 0H100V24H0Z'
  if (ease === 'step') return kind === 'in' ? 'M97 24V0H100V24Z' : 'M0 24V0H97V24Z'
  const points = Array.from({ length: 41 }, (_, i) => {
    const along = applyEase(ease, i / 40)
    return `${i * 2.5} ${(24 - 20 * (kind === 'in' ? along : 1 - along)).toFixed(2)}`
  })
  return `M0 24L${points.join('L')}L100 24Z`
}

/** Runs the playhead; on its own, so that a frame does not draw the timeline again. */
function Player({ playhead, playing, count, fps, range }: { playhead: Playhead; playing: boolean; count: number; fps: number; range?: LoopRange }) {
  usePlayhead(playing, Math.min(useFrame(playhead), count - 1), count, fps, playhead.seek, range)
  useEffect(() => playhead.keepTo(range), [playhead, range])
  return null
}

function Head({ playhead, count, className }: { playhead: Playhead; count: number; className: string }) {
  // eslint-disable-next-line atom63/no-inline-style -- runtime playhead position as a custom property
  return <span className={className} style={at(Math.min(useFrame(playhead), count - 1) / count)} aria-hidden />
}

/** Seconds along the top; press and drag, or use the arrows, to move the playhead. */
function Ruler({ playhead, timeline, range, onSeek, scrub }: { playhead: Playhead; timeline: Timeline; range?: LoopRange; onSeek: (frame: number) => void; scrub: (event: PointerEvent<HTMLElement>) => void }) {
  const { t } = useI18n()
  const count = frameCount(timeline)
  const frame = Math.min(useFrame(playhead), count - 1)
  function onKeyDown(event: KeyboardEvent) {
    const by = event.shiftKey ? FAR : 1
    const next = { ArrowRight: frame + by, ArrowLeft: frame - by, Home: 0, End: count - 1 }[event.key]
    if (next === undefined) return
    event.preventDefault()
    onSeek(clamp(next, 0, count - 1))
  }
  return (
    <div
      className="page-timeline__ruler"
      role="slider"
      tabIndex={0}
      aria-label={t('timeline.playhead')}
      aria-valuemin={0}
      aria-valuemax={count - 1}
      aria-valuenow={frame}
      aria-valuetext={`${(frame / timeline.fps).toFixed(2)} s`}
      onKeyDown={onKeyDown}
      onPointerDown={scrub}
      onPointerMove={scrub}
    >
      {/* eslint-disable-next-line atom63/no-inline-style -- runtime loop range as custom properties */}
      {range ? <span className="page-timeline__range" style={at(range.start / count, (range.end + 1 - range.start) / count)} /> : null}
      {Array.from({ length: timeline.seconds * 4 }, (_, i) => (
        // eslint-disable-next-line atom63/no-inline-style -- runtime tick position as a custom property
        <span key={i} className="page-timeline__tick" data-major={i % 4 === 0 || undefined} style={at(i / (timeline.seconds * 4))}>
          {i % 4 === 0 ? <span>{i / 4}s</span> : null}
        </span>
      ))}
      <Head playhead={playhead} count={count} className="page-timeline__cap" />
    </div>
  )
}

function Clock({ playhead, timeline }: { playhead: Playhead; timeline: Timeline }) {
  return <span className="page-timeline__clock">{(Math.min(useFrame(playhead), frameCount(timeline) - 1) / timeline.fps).toFixed(2)}</span>
}

/**
 * The page's timeline: a row for each element that moves and a bar for each move, so an entrance is one thing
 * to drag. The page's row moves all entrances, or all exits, together. A row opens to its keys.
 */
export function PageTimeline({ editor, playhead, playing, onPlayingChange, selected, onSelect }: PageTimelineProps) {
  const { t, tool: localize } = useI18n()
  const elementName = useElementName()
  const { edit, preview } = editor
  const { page: source, resolved } = editor.held
  const page = resolved!
  const { elements, overrides } = page
  const [dragged, setDragged] = useState<Timeline>()
  const timeline = dragged ?? page.timeline
  const count = frameCount(timeline)
  const { fps } = timeline
  const ease = timelineEase(timeline)

  const [picked, setPicked] = useState<{ row: Row; index: number; kind: 'in' | 'out' }>({ row: PAGE, index: 0, kind: 'in' })
  const [open, setOpen] = useState<string>()
  const [snapped, setSnapped] = useState<number>()
  const [marked, setMarked] = useState<LoopRange>()
  const [look, setLook] = useState<LoopRange & { frame: number }>()
  const drag = useRef<Drag>(undefined)
  const dropped = useRef(false)
  const loop = marked && marked.end < count && marked.end > marked.start ? marked : undefined

  // In the order the page is read, which is the order it enters in.
  const inOrder = useMemo(() => elements.map((element) => entrance(element)).sort((a, b) => a.y - b.y || a.x - b.x), [elements, overrides, page.grid]) // eslint-disable-line react-hooks/exhaustive-deps
  const ids = inOrder.map(({ id }) => id)
  const moving = ids.filter((id) => tracksOf(timeline, id).length > 0)
  const ownRows = PAGE_TARGETS.filter((target) => tracksOf(timeline, target).length > 0)
  /** A picture that changes inside has a row of its own under its element's. */
  const inner = ids.map(innerRow).filter((id) => tracksOf(timeline, id).length > 0)
  const rows = [...ownRows, ...ids.flatMap((id) => (inner.includes(innerRow(id)) ? [id, innerRow(id)] : moving.includes(id) || id === selected ? [id] : []))]
  const still = timeline.tracks.length === 0

  const all = { in: turnsOf(timeline, ids, 'in'), out: turnsOf(timeline, ids, 'out') }
  // What is chosen on the page is chosen here; with nothing chosen it is the page itself.
  const row: Row = selected && ids.includes(selected) ? (picked.row === innerRow(selected) && inner.includes(picked.row) ? picked.row : selected) : ownRows.find((target) => target === picked.row) ?? PAGE
  const pageKind = all[picked.kind].length ? picked.kind : all.in.length ? 'in' : 'out'
  const index = picked.row === row ? picked.index : 0
  const own = row === PAGE ? undefined : (turnOf(timeline, row, index) ?? turnOf(timeline, row, 0))
  const turns = row === PAGE ? all[pageKind] : own ? [own] : []
  const told = turns.map(({ segment }) => describe(segment))
  const kind: SegmentKind = row === PAGE ? pageKind : (told[0]?.kind ?? 'move')

  function entrance(element: ResolvedElement): Entrance & { y: number; x: number } {
    const framed = overrides[element.id]?.frame ?? ownFrame(element)
    const { x, y } = framed ? frameRect(page.grid, framed) : page.grid.area
    const ground = element.kind === 'graphic' && !framed
    // A shape comes before the words that stand on it.
    const first = ground || element.kind === 'shape'
    return { id: element.id, opacity: overrides[element.id]?.opacity ?? 1, rises: !ground, x, y: first ? -Infinity : y }
  }

  const nameOf = (of: Row) => {
    if (of === PAGE) return t('page.motion.page')
    if (isPageTarget(of)) return t(pageTrack(of))
    const within = innerRowOf(of)
    const element = source.elements.find(({ id }) => id === (within ?? of))
    const name = element ? elementName(element, source.sheets) : of
    return within ? t('page.motion.inner', { element: name }) : name
  }
  /** What a track keys, in words. */
  const trackName = (target: string) => {
    const move = parseTarget(target)?.move
    if (move) return t(`page.move.${move}`)
    if (parseLetters(target)) return t('page.letters')
    if (parseCorners(target)) return t('page.corners')
    const within = parseInner(target)
    if (!within) return t(pageTrack(target as PageTarget))
    const element = elements.find(({ id }) => id === within.id)
    const definition = element?.kind === 'graphic' ? localize(element.config.tool).parameters.find(({ id }) => id === within.parameter) : undefined
    return definition?.label ?? t('common.seed')
  }
  const moveName = (segment: Segment) => {
    if (segment.parts.some(({ target }) => parseInner(target))) return [...new Set(segment.parts.map(({ target }) => trackName(target)))].join(' · ')
    const { kind: way, preset, letters, opens } = describe(segment)
    const id = letters && parseLetters(segment.parts[0].target)
    if (id && way !== 'move') {
      const chosen = styleOf(id, way)
      const common = presetOf(chosen, way)
      return t(common ? `page.letters.preset.${common}.${way}` : `page.letters.${chosen.move}.${way}`)
    }
    if (opens && way !== 'move') return t(`page.opens.${opens}.${way}`)
    return preset && way !== 'move' ? t(`page.motion.${preset}.${way}`) : t('page.motion.custom')
  }
  const seconds = (frames: number) => (frames / fps).toFixed(2)
  const change = (next: Timeline, touched?: string) => edit((now) => setTimeline(now, next), touched)
  /** One step back for as long as the same thing is changed. */
  const touch = (what: string) => `timeline:${String(row)}:${own?.index ?? kind}:${what}`

  function seek(frame: number) {
    onPlayingChange(false)
    playhead.seek(frame)
  }

  function pick(next: Row, nextIndex: number, nextKind: 'in' | 'out' = 'in') {
    setPicked({ row: next, index: nextIndex, kind: nextKind })
    const id = next === PAGE || isPageTarget(next) ? undefined : (innerRowOf(next) ?? next)
    if (id !== selected) onSelect(id)
  }

  /** The chosen moves as another preset, or as far as asked. */
  function withPreset(preset: Preset | undefined, distance?: number): Timeline {
    if (kind === 'move') return timeline
    return changeSegments(
      timeline,
      turns.flatMap(({ row: id, index: place, segment }): Change[] => {
        const now = describe(segment)
        // A picture that is the page's ground only fades.
        const next = row === PAGE && !inOrder.find((item) => item.id === id)?.rises ? 'fade' : (preset ?? now.preset)
        if (!next) return []
        const home = homeAt(timeline, id, kind === 'in' ? segment.b : segment.a, overrides[id])
        return [{ row: id, index: place, segment: presetSegment(id, kind, next, [segment.a, segment.b], home, distance ?? now.distance ?? page.grid.margin) }]
      }),
    )
  }

  const styleOf = (id: string, way: 'in' | 'out') => findTrack(timeline, lettersTarget(id))?.[way] ?? letterStyle('rise', way)
  const isText = (id: string) => elements.some((element) => element.id === id && element.kind === 'text')
  /** The chosen ways in or out of texts; on the page's row that is every text's. */
  const texts = kind === 'move' ? [] : turns.filter(({ row: id }) => isText(id))
  const styles = kind === 'move' ? [] : texts.filter(({ segment }) => describe(segment).letters).map(({ row: id }) => styleOf(id, kind))
  /** What the chosen texts have in common, once they all move by the letter. */
  const style = styles.length === texts.length && styles.every((item) => item.move === styles[0].move) ? styles[0] : undefined

  /** The chosen texts coming or going piece by piece: another move as it usually goes, or the one they have, changed. */
  function withLetters(move?: LetterMove, changes?: Partial<LetterStyle>): Timeline {
    if (kind === 'move') return timeline
    const set = changeSegments(timeline, texts.map(({ row: id, index: place, segment }) => ({ row: id, index: place, segment: lettersSegment(id, kind, [segment.a, segment.b]) })))
    return texts.reduce((now, { row: id }) => setLetters(now, id, kind, { ...(move ? letterStyle(move, kind) : styleOf(id, kind)), ...changes }), set)
  }

  /** The chosen ways in or out of shapes, and the edge they all open from. */
  const shapes = kind === 'move' ? [] : turns.filter(({ row: id }) => elements.some((element) => element.id === id && element.kind === 'shape'))
  const edges = shapes.map(({ segment }) => describe(segment).opens)
  const edge = edges.every((item) => item === edges[0]) ? edges[0] : undefined

  /** The chosen shapes opening from an edge, or closing onto it. */
  function withEdge(from: Edge): Timeline {
    if (kind === 'move') return timeline
    return changeSegments(
      timeline,
      shapes.map(({ row: id, index: place, segment }) => ({ row: id, index: place, segment: opensSegment(id, kind, from, [segment.a, segment.b], cornersHome(timeline, id, kind === 'in' ? segment.b : segment.a)) })),
    )
  }

  /** Plays the chosen moves as they would be, over and over, until it is called with nothing. */
  function lookAt(next?: Timeline) {
    if (drag.current) return
    if (!next) {
      if (!look) return
      preview(undefined)
      playhead.seek(look.frame)
      setLook(undefined)
      return
    }
    preview((now) => setTimeline(now, next))
    if (!turns.length || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const [a, b] = spanOf(turns)
    const start = clamp(a - LEAD, 0, count - 2)
    setLook({ start, end: clamp(b + REST, start + 1, count - 1), frame: look?.frame ?? playhead.get() })
    playhead.seek(start)
  }

  function add(way: 'in' | 'out') {
    const from = row === PAGE ? 0 : playhead.get()
    const adding = inOrder.filter(({ id }) => (row === PAGE ? !overrides[id]?.hidden : id === row))
    const next = adding.reduce((now, { id, rises }) => {
      const room = roomForNew(now, id, way, from)
      if (!room) return now
      const home = homeAt(now, id, way === 'in' ? room[1] : room[0], overrides[id])
      return setSegments(now, id, [...readSegments(now, id), presetSegment(id, way, rises ? 'rise' : 'fade', room, home, page.grid.margin)])
    }, timeline)
    change(next)
    setPicked({ row, index: row === PAGE || way === 'in' ? 0 : readSegments(next, row).length - 1, kind: way })
  }
  const lacks = (way: 'in' | 'out') => (row === PAGE ? all[way].length === 0 : !isPageTarget(row) && !innerRowOf(row) && !readSegments(timeline, row).some((segment) => describe(segment).kind === way) && !!roomForNew(timeline, row, way, 0))

  /** The chosen picture, while nothing inside it changes yet. */
  const calm = elements.find((element) => element.kind === 'graphic' && element.id === row && !inner.includes(innerRow(element.id)) && innerParameters(element.config.tool).length > 0)
  function addInner() {
    if (calm?.kind !== 'graphic') return
    edit((now) => swingInner(now, timeline, calm))
    setPicked({ row: innerRow(calm.id), index: 0, kind: 'in' })
    playhead.seek(0)
    onPlayingChange(true)
  }

  /** Down the page, then along it: the order it is read in. */
  function enterAll() {
    change(enterInTurn(timeline, inOrder.filter(({ id }) => !overrides[id]?.hidden), page.grid.margin))
    setPicked({ row: PAGE, index: 0, kind: 'in' })
    playhead.seek(0)
    onPlayingChange(true)
  }

  function remove() {
    if (turns.length) change(changeSegments(timeline, turns.map(({ row: id, index: place }) => ({ row: id, index: place }))))
  }

  function mark(edge: 'start' | 'end') {
    const frame = Math.min(playhead.get(), count - 1)
    setMarked((now) => {
      const { start, end } = now ?? { start: 0, end: count - 1 }
      if (edge === 'start') return { start: frame, end: end > frame ? end : count - 1 }
      return { start: start < frame ? start : 0, end: frame }
    })
  }

  /** What a track is at a frame. */
  function valueAt({ target }: Track, frame: number): ParameterValue {
    const within = parseInner(target)
    const picture = elements.find(({ id }) => id === within?.id)
    if (within && picture?.kind === 'graphic') {
      const { tool, seed, parameters } = picture.config
      const now = innerAt(timeline, { id: within.id, tool }, frame / count)
      if (within.parameter === undefined) return now.seed ?? seed
      return now.parameters[within.parameter] ?? parameters[within.parameter] ?? 0
    }
    const text = parseLetters(target)
    if (text) {
      const now = lettersAt(timeline, text, frame / count)
      return now ? now.from + (now.to - now.from) * applyEase(now.ease, now.x) : 1
    }
    const corners = parseCorners(target)
    if (corners) return formatCorners(cornersAt(timeline, corners, frame / count) ?? FLAT)
    const of = parseTarget(target)
    const effect = parseEffect(target)
    if (effect) return effectsAt(page, frame / count)[effect]?.amount ?? 0
    if (!of) return (target === FOLD_TARGET ? foldAmountAt : lightAt)(page, frame / count)
    const value = poseAt(page, of.id, frame / count)[of.move]
    return typeof value === 'number' ? value : `${value.x}|${value.y}`
  }
  /** A key at a frame for what a track is there. Letters on their way get none: it would bring all of them to one point. */
  function keyHere(on: Timeline, track: Track, frame: number): Timeline {
    const text = parseLetters(track.target)
    const now = text ? lettersAt(timeline, text, frame / count) : undefined
    return now && now.from !== now.to && now.x > 0 ? on : setKey(on, track.target, frame / count, valueAt(track, frame))
  }
  function format({ target }: Track, value: ParameterValue) {
    const within = parseInner(target)
    if (within) {
      const element = elements.find(({ id }) => id === within.id)
      const definition = element?.kind === 'graphic' ? element.config.tool.parameters.find(({ id }) => id === within.parameter) : undefined
      return definition?.kind === 'range' ? formatRange(Number(value), definition.step) : String(value)
    }
    if (parseCorners(target)) {
      const corners = parseCornersValue(value)
      return t(isClosed(corners) ? 'page.corners.closed' : formatCorners(corners) === formatCorners(FLAT) ? 'page.corners.flat' : 'page.corners.pulled')
    }
    const effect = parseEffect(target)
    if (effect && EFFECTS[effect][0].unit === 'px') return `${Math.round(Number(value))} px`
    const move = parseTarget(target)?.move
    if (move === 'position') {
      const { x, y } = parseShift(value)
      return `${Math.round(x)}, ${Math.round(y)}`
    }
    return move === 'rotate' ? `${Math.round(Number(value))}°` : `${Math.round(Number(value) * 100)}%`
  }

  const playToggle = () => pageMoves(page) && onPlayingChange(!playing)
  useStudioShortcuts(true, {
    playToggle,
    keyAll: () => change(timeline.tracks.reduce((next, track) => keyHere(next, track, Math.min(playhead.get(), count - 1)), timeline)),
    loopMark: mark,
  })

  /* Dragging: a bar moves, its ends change how long it takes; the page shows it, and letting go keeps it. */

  const sideways = (element: Element) => (getComputedStyle(element).direction === 'rtl' ? -1 : 1)

  function startDrag(event: PointerEvent<HTMLElement>, on: Pick<Drag, 'row' | 'turns' | 'key'> & { grip?: Grip }) {
    if (event.button !== 0) return
    event.stopPropagation()
    const box = event.currentTarget.getBoundingClientRect()
    const lane = event.currentTarget.closest('[data-lane]')!
    const way = sideways(lane)
    const into = way > 0 ? event.clientX - box.left : box.right - event.clientX
    const grip = Math.min(GRIP, box.width / 4)
    event.currentTarget.setPointerCapture(event.pointerId)
    onPlayingChange(false)
    dropped.current = false
    drag.current = { ...on, x: event.clientX, width: lane.getBoundingClientRect().width * way, grip: on.grip ?? (into < grip ? 'a' : into > box.width - grip ? 'b' : 'move'), was: timeline }
  }

  function moveDrag(event: PointerEvent<HTMLElement>) {
    const now = drag.current
    if (!now || (!now.next && Math.abs(event.clientX - now.x) < SLOP)) return
    let by = Math.round(((event.clientX - now.x) / now.width) * count)
    if (now.key) {
      const next = moveKey(now.was, now.key.target, now.key.frame / count, clamp(now.key.frame + by, 0, count - 1) / count)
      if (next === now.was && by !== 0) return
      now.next = next
    } else {
      const [a, b] = spanOf(now.turns)
      const ours = (id: string, place: number) => now.turns.some((turn) => turn.row === id && turn.index === place)
      const others = [...ids, ...inner, ...PAGE_TARGETS].flatMap((id) => readSegments(now.was, id).filter((_, place) => !ours(id, place)))
      const marks = event.altKey ? [] : [0, count, playhead.get(), ...others.flatMap((segment) => [segment.a, segment.b])]
      const edges = now.grip === 'a' ? [a] : now.grip === 'b' ? [b] : [a, b]
      const pulls = edges.flatMap((edge) => marks.filter((frame) => Math.abs(frame - edge - by) <= PULL).map((frame) => ({ frame, by: frame - edge })))
      const pull = pulls.sort((p, q) => Math.abs(p.by - by) - Math.abs(q.by - by))[0]
      if (pull) by = pull.by
      now.next = changeSegments(now.was, dragTurns(now, by))
      const reached = now.turns.flatMap((turn) => turnOf(now.next!, turn.row, turn.index)?.segment ?? [])
      setSnapped(pull && reached.some((segment) => segment.a === pull.frame || segment.b === pull.frame) ? pull.frame : undefined)
    }
    const { next } = now
    setDragged(next)
    preview((saved) => setTimeline(saved, next!))
  }

  function dragTurns({ turns: ours, grip, row: on }: Pick<Drag, 'turns' | 'grip' | 'row'>, by: number): Change[] {
    if (grip === 'move') return shiftTurns(ours, by)
    if (on === PAGE && ours.length > 1) {
      const [a, b] = spanOf(ours)
      const long = Math.max(...ours.map(({ segment }) => segment.b - segment.a))
      // The other end stands still, and the last turn is never before the first.
      return grip === 'a' ? spread(ours, 'out', Math.min(a + by, b - long), b) : spread(ours, 'in', a, Math.max(b + by, a + long))
    }
    return ours.map(({ row: id, index: place, segment, room: [lo, hi], least }) => ({
      row: id,
      index: place,
      segment: grip === 'a' ? retime(segment, clamp(segment.a + by, lo, segment.b - least), segment.b) : retime(segment, segment.a, clamp(segment.b + by, segment.a + least, hi)),
    }))
  }

  function endDrag(event: PointerEvent<HTMLElement>) {
    const now = drag.current
    drag.current = undefined
    if (!now) return
    setSnapped(undefined)
    setDragged(undefined)
    if (!now.next) return
    // The click that ends a drag chooses nothing new.
    dropped.current = true
    if (event.type === 'pointercancel') preview(undefined)
    else change(now.next)
  }

  function onBarKey(event: KeyboardEvent, on: Pick<Drag, 'row' | 'turns'>) {
    if (event.metaKey || event.ctrlKey) return
    if (event.key === ' ') {
      event.preventDefault()
      playToggle()
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      remove()
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      const by = (event.key === 'ArrowRight' ? 1 : -1) * sideways(event.currentTarget) * (event.shiftKey ? FAR : 1)
      change(changeSegments(timeline, dragTurns({ ...on, grip: event.altKey ? 'b' : 'move' }, by)), touch('nudge'))
    }
  }

  /** Pressing an empty stretch, or the ruler, takes the playhead there. */
  function scrub(event: PointerEvent<HTMLElement>) {
    if (event.type === 'pointerdown') {
      if (event.button !== 0) return
      event.currentTarget.setPointerCapture(event.pointerId)
    } else if (!event.currentTarget.hasPointerCapture(event.pointerId) || drag.current) return
    const box = event.currentTarget.getBoundingClientRect()
    const into = sideways(event.currentTarget) > 0 ? event.clientX - box.left : box.right - event.clientX
    seek(clamp(Math.round((into / box.width) * count), 0, count - 1))
  }

  function bar(on: Row, place: number, name: string, way: SegmentKind, ours: Turn[]) {
    const [a, b] = spanOf(ours)
    const chosen = on === row && (on === PAGE ? way === kind : place === own?.index)
    const among = !chosen && row === PAGE && on !== PAGE && turns.some((turn) => turn.row === on && turn.index === place)
    const choose = () => pick(on, place, way === 'out' ? 'out' : 'in')
    return (
      <Fragment key={`${place}:${way === 'out'}`}>
        {/* eslint-disable-next-line atom63/no-raw-control -- a move: a drawn timeline mark the DS has no component for */}
        <button
          type="button"
          className="page-timeline__bar"
          data-among={among || undefined}
          aria-pressed={chosen}
          aria-label={t('page.motion.bar', { element: nameOf(on), move: name, from: seconds(a), to: seconds(b) })}
          aria-keyshortcuts="ArrowLeft ArrowRight Alt+ArrowLeft Alt+ArrowRight Delete"
          // eslint-disable-next-line atom63/no-inline-style -- runtime place of the move as custom properties
          style={at(a / count, (Math.min(b, count) - a) / count)}
          onPointerDown={(event) => {
            startDrag(event, { row: on, turns: ours })
            if (!chosen) choose()
          }}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onClick={() => {
            if (!dropped.current && !chosen) choose()
            dropped.current = false
          }}
          onKeyDown={(event) => onBarKey(event, { row: on, turns: ours })}
        >
          <svg viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden>
            <path d={curveShape(ease, on === PAGE ? 'move' : way)} />
          </svg>
          <span>{name}</span>
        </button>
        {/* What runs over the loop's seam goes on at its start. */}
        {/* eslint-disable-next-line atom63/no-inline-style -- runtime length as a custom property */}
        {b > count ? <span className="page-timeline__rest" style={at(0, Math.min(1, (b - count) / count))} aria-hidden /> : null}
      </Fragment>
    )
  }

  /** The keys of an opened row, by property. */
  function keyRows(id: string) {
    const places = readSegments(timeline, id).map((_, place) => turnOf(timeline, id, place)!)
    return tracksOf(timeline, id).map((track) => {
      const label = trackName(track.target)
      const keys = sortedKeys(track).map(({ t: when, value }) => ({ frame: Math.round(when * count), value }))
      return (
        <div key={track.target} className="page-timeline__row" data-keys>
          <span className="page-timeline__label">
            <span className="page-timeline__name">{label}</span>
            <KeyAtPlayhead playhead={playhead} count={count} keys={keys} label={label} onKey={(frame) => (keys.some((key) => key.frame === frame) ? edit((now) => unkey(now, timeline, track.target, frame / count)) : change(keyHere(timeline, track, frame)))} />
          </span>
          <div className="page-timeline__lane" data-lane onPointerDown={scrub} onPointerMove={scrub}>
            {keys.map(({ frame, value }, order) => {
              // The end of a move takes the whole move with it; a key within one, or in a rest, goes alone.
              const ends = places.flatMap((turn) => (turn.segment.parts.some(({ target }) => target === track.target) ? (['a', 'b'] as const).filter((edge) => turn.segment[edge] % count === frame).map((grip) => ({ grip, turns: [turn] })) : []))
              const end = ends.find(({ grip }) => grip === 'a') ?? ends[0]
              return (
                // eslint-disable-next-line atom63/no-raw-control -- keyframe: a drawn timeline mark the DS has no component for
                <button
                  // By position, so a key keeps the pointer while it moves.
                  key={order}
                  type="button"
                  className="page-timeline__key"
                  aria-label={t('timeline.keyAt', { label: `${nameOf(id)} · ${label}`, time: seconds(frame), value: format(track, value) })}
                  // eslint-disable-next-line atom63/no-inline-style -- runtime key position as a custom property
                  style={at(frame / count)}
                  onPointerDown={(event) => startDrag(event, end ? { row: id, ...end } : { row: id, turns: [], key: { target: track.target, frame } })}
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  onClick={() => {
                    if (!dropped.current) seek(frame)
                    dropped.current = false
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== 'Delete' && event.key !== 'Backspace') return
                    event.preventDefault()
                    change(removeKey(timeline, track.target, frame / count))
                  }}
                />
              )
            })}
          </div>
        </div>
      )
    })
  }

  const transport = (
    <>
      <Hint label={playing ? t('timeline.pause') : t('timeline.play')} keys="Space">
        <Button variant="ghost" tone="muted" size="icon-sm" aria-label={playing ? t('timeline.pause') : t('timeline.play')} aria-keyshortcuts="Space" disabled={!pageMoves(page)} onClick={playToggle}>
          {playing ? <Pause /> : <Play />}
        </Button>
      </Hint>
      <Clock playhead={playhead} timeline={timeline} />
      <SelectField
        id="page-timeline-seconds"
        bare
        alignItemWithTrigger={false}
        className="page-timeline__seconds"
        label={t('timeline.length')}
        value={String(timeline.seconds)}
        options={[...new Set([...TIMELINE_SECONDS, timeline.seconds])].sort((p, q) => p - q).map((value) => ({ value: String(value), label: `${value} s` }))}
        onChange={(value) => {
          change(setSeconds(timeline, Number(value)))
          seek(0)
        }}
      />
    </>
  )

  const presets = told.filter((_, i) => row !== PAGE || inOrder.find(({ id }) => id === turns[i].row)?.rises)
  const preset = presets.length ? (presets.every((item) => item.preset === presets[0].preset) ? presets[0].preset : undefined) : told[0]?.preset
  const far = told.find(({ distance }) => distance !== undefined)?.distance
  const first = turns[0]
  const longest = first && Math.max(...turns.map(({ segment }) => segment.b - segment.a))
  const longestRoom = first && Math.max(...turns.map(({ segment, room: [lo, hi] }) => (kind === 'out' ? segment.b - lo : hi - segment.a)))
  const addButtons = (
    <>
      {(['in', 'out'] as const).filter(lacks).map((way) => (
        <Button key={way} variant="ghost" tone="muted" size="sm" onClick={() => add(way)}>
          <Plus aria-hidden />
          {t(`page.motion.${way}`)}
        </Button>
      ))}
      {calm ? (
        <Button variant="ghost" tone="muted" size="sm" onClick={addInner}>
          <Plus aria-hidden />
          {t('page.motion.addInner')}
        </Button>
      ) : null}
    </>
  )

  return (
    <section className="page-timeline" aria-label={t('timeline.label')} data-still={still || undefined}>
      <Player playhead={playhead} playing={playing || !!look} count={count} fps={fps} range={look ?? loop} />
      <div className="page-timeline__strip">
        {still ? (
          <>
            {transport}
            <Button variant="ghost" tone="muted" size="sm" onClick={enterAll}>
              <Plus aria-hidden />
              {t('page.motion.all')}
            </Button>
            {row === PAGE ? null : addButtons}
          </>
        ) : (
          <>
            <span className="page-timeline__title">
              <span className="page-timeline__name">{nameOf(row)}</span>
              {first ? <span data-kept>{kind === 'move' ? moveName(first.segment) : t(`page.motion.${kind}`)}</span> : null}
            </span>
            {first && kind !== 'move' ? (
              <ToggleGroup
                variant="ghost"
                size="sm"
                className="page-timeline__presets"
                aria-label={t('page.motion.preset')}
                value={preset ? [preset] : []}
                onValueChange={([next]) => next && change(withPreset(next as Preset))}
                onPointerLeave={() => lookAt()}
              >
                {PRESET_IDS.map((id) => (
                  <ToggleGroupItem key={id} value={id} onPointerEnter={() => lookAt(withPreset(id))}>
                    {t(`page.motion.${id}.${kind}`)}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            ) : null}
            {texts.length ? (
              <LetterChooser
                way={kind === 'out' ? 'out' : 'in'}
                value={style}
                onPreset={(chosen) => change(withLetters(undefined, chosen))}
                onMove={(move) => change(withLetters(move))}
                onChange={(changes) => change(withLetters(undefined, changes), touch('letters'))}
                onLook={(move, changes) => lookAt(move || changes ? withLetters(move, changes) : undefined)}
              />
            ) : null}
            {shapes.length ? <EdgeChooser way={kind === 'out' ? 'out' : 'in'} value={edge} onChoose={(from) => change(withEdge(from))} onLook={(from) => lookAt(from && withEdge(from))} /> : null}
            {first ? (
              <div className="page-timeline__values">
                <ValueTrack
                  id="page-timeline-length"
                  name={t('timeline.length')}
                  label={t('timeline.length')}
                  value={longest / fps}
                  min={Math.min(...turns.map(({ least }) => least)) / fps}
                  max={longestRoom / fps}
                  step={1 / fps}
                  disabled={longestRoom <= first.least}
                  format={(value) => `${value.toFixed(2)}s`}
                  onChange={(value) => change(changeSegments(timeline, setLength(turns, kind, Math.round(value * fps))), touch('length'))}
                />
                {row === PAGE && turns.length > 1 ? (
                  <ValueTrack
                    id="page-timeline-stagger"
                    name={t('page.motion.stagger')}
                    description={t('page.motion.staggerHint')}
                    label={t('page.motion.stagger')}
                    value={staggerOf(turns) / fps}
                    min={0}
                    max={STAGGER}
                    step={1 / fps}
                    format={(value) => `${value.toFixed(2)}s`}
                    onChange={(value) => kind !== 'move' && change(changeSegments(timeline, stagger(turns, kind, Math.round(value * fps))), touch('stagger'))}
                  />
                ) : null}
                {far !== undefined && preset && travels(preset) ? (
                  <ValueTrack
                    id="page-timeline-distance"
                    name={t('page.motion.distance')}
                    label={t('page.motion.distance')}
                    value={far}
                    min={DISTANCE[0]}
                    max={Math.max(DISTANCE[1], far)}
                    step={1}
                    format={(value) => String(Math.round(value))}
                    onChange={(value) => change(withPreset(undefined, value), touch('distance'))}
                  />
                ) : null}
              </div>
            ) : null}
            {first ? (
              <Hint label={t('page.motion.remove')}>
                <Button variant="ghost" tone="muted" size="icon-sm" aria-label={t('page.motion.remove')} onClick={remove}>
                  <X aria-hidden />
                </Button>
              </Hint>
            ) : null}
            {addButtons}
            <span className="page-timeline__curve">
              <CurveChooser value={ease} onChange={(next) => change(setTimelineEase(timeline, next))} onLook={(next) => lookAt(next && setTimelineEase(timeline, next))} />
            </span>
          </>
        )}
      </div>

      {still ? null : (
        <div className="page-timeline__rows">
          <div className="page-timeline__row" data-ruler>
            <span className="page-timeline__label">
              {transport}
              {loop ? (
                <Hint label={t('timeline.loopClear')}>
                  <Button variant="ghost" tone="muted" size="icon-xs" aria-label={t('timeline.loopClear')} onClick={() => setMarked(undefined)}>
                    <X aria-hidden />
                  </Button>
                </Hint>
              ) : null}
            </span>
            <Ruler playhead={playhead} timeline={timeline} range={loop} onSeek={seek} scrub={scrub} />
          </div>

          {all.in.length || all.out.length ? (
            <div className="page-timeline__row" data-chosen={row === PAGE || undefined}>
              <span className="page-timeline__label">
                <Button variant="ghost" tone="muted" size="xs" className="page-timeline__pick" data-page aria-pressed={row === PAGE} onClick={() => pick(PAGE, 0, pageKind)}>
                  <span className="page-timeline__name">{nameOf(PAGE)}</span>
                </Button>
              </span>
              <div className="page-timeline__lane" data-lane onPointerDown={scrub} onPointerMove={scrub}>
                {(['in', 'out'] as const).map((way) => (all[way].length ? bar(PAGE, 0, t(`page.motion.${way}.all`), way, all[way]) : null))}
              </div>
            </div>
          ) : null}

          {rows.map((id) => {
            const tracks = tracksOf(timeline, id)
            const segments = readSegments(timeline, id)
            const muted = tracks.length > 0 && tracks.every((track) => track.muted)
            const name = nameOf(id)
            const [begin, end] = [segments[0], segments.at(-1)]
            return (
              <Fragment key={id}>
                <div className="page-timeline__row" data-chosen={row === id || undefined} data-muted={muted || undefined}>
                  <span className="page-timeline__label">
                    <Button variant="ghost" tone="muted" size="icon-xs" className="page-timeline__fold" aria-label={t('page.motion.keys', { element: name })} aria-expanded={open === id} disabled={!tracks.length} onClick={() => setOpen(open === id ? undefined : id)}>
                      <ChevronRight aria-hidden />
                    </Button>
                    <Button variant="ghost" tone="muted" size="xs" className="page-timeline__pick" data-inner={innerRowOf(id) ? '' : undefined} aria-label={name} aria-pressed={row === id} onClick={() => pick(id, 0)}>
                      <span className="page-timeline__name">{innerRowOf(id) ? t('page.motion.addInner') : name}</span>
                    </Button>
                    {tracks.length ? (
                      <Button
                        variant="ghost"
                        tone="muted"
                        size="icon-xs"
                        className="page-timeline__eye"
                        aria-label={t(muted ? 'page.motion.unmute' : 'page.motion.mute', { element: name })}
                        aria-pressed={muted}
                        onClick={() => change(tracks.reduce((next, track) => setTrackMuted(next, track.target, !muted), timeline))}
                      >
                        {muted ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
                      </Button>
                    ) : null}
                  </span>
                  <div className="page-timeline__lane" data-lane onPointerDown={scrub} onPointerMove={scrub}>
                    {/* eslint-disable-next-line atom63/no-inline-style -- runtime rest between the moves as custom properties */}
                    {begin && end ? <span className="page-timeline__hold" style={at(begin.a / count, (Math.min(end.b, count) - begin.a) / count)} /> : null}
                    {segments.map((segment, place) => bar(id, place, moveName(segment), describe(segment).kind, [turnOf(timeline, id, place)!]))}
                    {/* A key that nothing follows yet moves nothing: only its mark shows. */}
                    {segments.length ? null : [...new Set(tracks.flatMap(({ keys }) => keys.map((key) => key.t)))].map((when) => <span key={when} className="page-timeline__key" style={at(when)} aria-hidden /> /* eslint-disable-line atom63/no-inline-style -- runtime key position */)}
                  </div>
                </div>
                {open === id ? keyRows(id) : null}
              </Fragment>
            )
          })}
          <div className="page-timeline__over">
            {/* eslint-disable-next-line atom63/no-inline-style -- runtime position as a custom property */}
            {snapped === undefined ? null : <span className="page-timeline__snap" style={at(snapped / count)} />}
            <Head playhead={playhead} count={count} className="page-timeline__head" />
          </div>
        </div>
      )}
    </section>
  )
}

function KeyAtPlayhead({ playhead, count, keys, label, onKey }: { playhead: Playhead; count: number; keys: { frame: number }[]; label: string; onKey: (frame: number) => void }) {
  const frame = Math.min(useFrame(playhead), count - 1)
  return <KeyButton label={label} state={keys.some((key) => key.frame === frame) ? 'keyed' : 'animated'} onClick={() => onKey(frame)} />
}
