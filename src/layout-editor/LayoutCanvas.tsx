import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@atom63/ui-react'
import { ChevronDown, Copy, Lock, RotateCw, Trash2 } from 'lucide-react'
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { foldsOn, sheetPoint } from '../fold/fold'
import { Opening } from '../components/Opening'
import { useI18n } from '../i18n/context'
import { pagePicture } from '../lib/keptPages'
import { pageShaded } from '../page/effects'
import { frameRect, type PageGrid, type Rect } from '../page/grid'
import { FRAME_RANGES, TEXT_RANGES } from '../page/resolve'
import { Letters, pageWithin } from '../page/letters'
import { elementOf, foldAmountAt, lettersTarget, moveLayers, scrambles, type Move, type Shift } from '../page/motion'
import { backdropSvg, constructSvg, flatShape, layerTransform, splitClips, textTurns, turnColors, type Layer } from '../page/render'
import type { AxisPage, Frame, ResolvedPage } from '../page/types'
import { boxLength, CORNERS, FLAT, type Corners } from '../shape/warp'
import { TypeDrawer } from '../tools/layout/type/setter'
import { RATIO_SIZES } from '../tools/ratios'
import { findTrack, frameCount, type Timeline } from '../tools/timeline'
import { scaleElement, setFrame } from './document'
import { EffectsCanvas } from './EffectsCanvas'
import { catchDrag, drawFrame, freeFrame, growFrame, HANDLES, hits, moveFrame, onGrid, ownFrame, pinch, resizeFrame, scaleBy, shiftBy, turnBack, turnBy, upright, type Caught, type Handle, type Point } from './frames'
import { canPull, isMoving, setCorners, setMove, setMoves, type Pose } from './moves'
import { turnWhole } from './phoneMotion'
import { useFrame, type Playhead } from './playhead'
import type { Work } from './useAgentTalk'
import { useElementName } from './useElementName'
import type { LayoutEditor } from './useLayoutEditor'
import { useFramePictures } from './usePagePictures'

interface LayoutCanvasProps {
  editor: LayoutEditor
  playhead: Playhead
  /** The page alone, without the hand's marks. */
  playing: boolean
  /** A hand on the page stops the timeline. */
  onPause: () => void
  selected?: string
  onSelect: (id: string | undefined) => void
  /** The grid's columns and rows over the page. */
  guides: boolean
  /** The next press draws a frame instead of selecting. */
  drawing: boolean
  /** The chosen shape is pulled by its corners instead of being stretched by its frame. */
  pulling?: boolean
  /** A frame was drawn; `clicked` = the hand did not move, so it is only the cell under it. */
  onDraw: (frame: Frame, clicked: boolean) => void
  /** Double click on an element. */
  onOpen: (id: string) => void
  /** Shown over an empty page. */
  empty?: ReactNode
  /** What an agent is at on the page: marked where it is. */
  work?: Work
  /** Stands at the chosen element. */
  bar?: ReactNode
  /** Where the zoom menu goes: the top bar. */
  zoomSlot?: HTMLElement | null
  /** For a finger: a drag moves freely and catches on the margins and the middle, and two fingers turn and scale. Its marks do these two as well. */
  touch?: { onDuplicate: () => void; onRemove: () => void; end?: TravelEnd }
}

/** The end of an element's travel that is up for the hand: only that element moves then, and what the hand does goes to that end. */
export interface TravelEnd {
  id: string
  /** Where in the loop it is. */
  frame: number
  /** The page with this end there: `resolved` is the same page as it was before. */
  set: (page: AxisPage, resolved: ResolvedPage, pose: Partial<Pose>) => AxisPage
}

/** What is on the canvas at a time: the page at `zoom` screen px per canvas px, with this canvas point at the top left. */
interface View {
  zoom: number
  x: number
  y: number
}

/** An element as the hand meets it. */
interface Target {
  id: string
  /** Undefined = a picture lying on the whole page: it is selected, not moved. */
  frame?: Frame
  rect: Rect
  /** What a press lands on: the ink, or the frame while the picture is on its way. */
  touch: Rect
  /** Where its movement has it at the playhead, about the frame's centre. */
  rotate: number
  shift: Shift
  zoom: number
  /** Cut at a fold: its lower part lies this much further down. */
  split?: Layer['split']
  locked: boolean
  /** Em size of its words. */
  size?: number
  /** Lines over the page: whatever they are drawn on is met first. */
  lines: boolean
  /** A shape's own box at rest, how far one box length goes on the page, and where its corners are pulled to. */
  pull?: { box: Rect; reach: { x: number; y: number }; corners: Corners }
}

/** `pointers`: whose it is; the others change nothing. */
type Gesture = { pointers: number[]; from: Point; screen: Point; moved: boolean; base: AxisPage; all: ResolvedPage; outside: number; timeline: Timeline; next?: AxisPage } & (
  | { kind: 'move'; target: Target; then?: () => void }
  | { kind: 'turn'; target: Target }
  | { kind: 'resize'; target: Target; handle: Handle }
  | { kind: 'pull'; target: Target; corner: number }
  | { kind: 'draw'; frame: Frame }
  | { kind: 'pan'; view: View; then?: () => void }
  /** Two fingers on an element, or one on its corner while its centre stays. */
  | { kind: 'pinch'; target: Target; pair: [Point, Point]; corner: boolean }
  /** Two fingers beside it: the view. */
  | { kind: 'zoom'; view: View; pair: [Point, Point] }
  /** `then`: what a press that stays where it is does when it ends. */
  | { kind: 'press'; then?: () => void }
)

/** Screen px between the page and the canvas's edges when the page is fitted. */
const ROOM = 48
const TOUCH_ROOM = 16
const ZOOM = { min: 0.05, max: 8, step: 1.25 }
/** Screen px the hand moves before a press is a drag. */
const SLOP = 3
/** The same for a finger, which is never quite still; how far beside a small thing it still meets it; and how near a line a drag catches on it. */
const FINGER = { slop: 6, miss: 12, catch: 6 }
/** Screen px: a handle's side, the area that takes the pointer, and how far the turning handle stands off. */
const HANDLE = { size: 8, touch: 18, turn: 24 }
/** Screen px of the marks under a finger: across, the area that takes it, and the least room to the canvas's edge. */
const MARK = { size: 28, touch: 44, room: 18 }

/** A share as a file keeps it. */
const thousandth = (value: number) => Math.round(value * 1000) / 1000

const centreOf = ({ x, y, w, h }: Rect): Point => ({ x: x + w / 2, y: y + h / 2 })

/** `layers` as the timeline has them at the playhead. */
function targetsOf({ resolved, layers }: Pick<LayoutEditor, 'resolved' | 'layers'>, resting: Layer[]): Target[] {
  if (!resolved) return []
  const { grid, overrides } = resolved
  const page = RATIO_SIZES[resolved.canvas]
  return resolved.elements.flatMap((element) => {
    const { id } = element
    const set = overrides[id] ?? {}
    if (set.hidden) return []
    // Text and sheets without a frame have the type area.
    const inArea = element.kind === 'text' || element.kind === 'sheet'
    const frame = set.frame ?? ownFrame(element) ?? (inArea ? wholeGrid(grid) : undefined)
    const rect = frame ? frameRect(grid, frame) : { x: 0, y: 0, w: page.width, h: page.height }
    const layer = layers.find((item) => item.id === id)
    const own = element.kind === 'shape' && canPull(resolved.timeline, id) ? resting.find((item) => item.id === id) : undefined
    const pull = own?.kind === 'shape' && layer?.kind === 'shape' ? { box: own.box, reach: { x: boxLength(own.shape.box.w) * own.scale.x, y: boxLength(own.shape.box.h) * own.scale.y }, corners: layer.corners ?? FLAT } : undefined
    return [{ id, frame, rect, touch: !layer || layer.clipped ? rect : layer.box, rotate: layer?.rotate ?? set.rotate ?? 0, shift: layer?.shift ?? { x: 0, y: 0 }, zoom: layer?.zoom ?? 1, split: layer?.split, locked: !!set.locked, size: element.kind === 'text' ? element.text.size : undefined, lines: layer?.kind === 'graphic' && !!layer.picture.construct, pull }]
  })
}

const spanOf = ([from, to]: [number, number]) => to - from + 1

/** A point of the page as the target sees it at rest, its turn left on. */
function atRest({ rect, shift, zoom }: Target, { x, y }: Point): Point {
  const centre = centreOf(rect)
  // Scaled to nothing, it is nowhere under the hand.
  if (!zoom) return { x: Infinity, y: Infinity }
  return { x: centre.x + (x - shift.x - centre.x) / zoom, y: centre.y + (y - shift.y - centre.y) / zoom }
}

/** Whether a point of the page is on the target; one cut at a fold is also met where its lower part lies, and not in between. */
function onTarget(target: Target, box: Rect, point: Point) {
  const { split } = target
  if (split && point.y > split.at && point.y < split.at + split.gap) return false
  const met = split && point.y >= split.at + split.gap ? { x: point.x, y: point.y - split.gap } : point
  return hits(box, centreOf(target.rect), target.rotate, atRest(target, met))
}

/** The least a pinch leaves of a thing. */
const LEAST_SCALE = 0.05

const around = ({ x, y, w, h }: Rect, room: number): Rect => ({ x: x - room, y: y - room, w: w + 2 * room, h: h + 2 * room })

const wholeGrid = (grid: PageGrid): Frame => ({ columns: [1, grid.columns], rows: [1, grid.rows] })

/** The page as it will be exported, with the hand on it: frames are drawn, moved, stretched and turned here. */
export function LayoutCanvas({ editor, playhead, playing, onPause, selected, onSelect, guides, drawing, pulling, onDraw, onOpen, empty, work, bar, zoomSlot, touch }: LayoutCanvasProps) {
  const { t } = useI18n()
  const { resolved: all, whole, inside, layers: resting, pictures, setDraft, edit, outside } = editor
  const end = touch?.end
  // The others stand in their places meanwhile, wherever the loop is.
  const resolved = useMemo(() => (all && end ? { ...all, timeline: { ...all.timeline, tracks: all.timeline.tracks.filter(({ target }) => elementOf(target) === end.id) } } : all), [all, end?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const frame = useFrame(playhead)
  const at = resolved ? Math.min(frame, frameCount(resolved.timeline) - 1) / frameCount(resolved.timeline) : 0
  const layers = useMemo(() => (resolved ? moveLayers(resting, resolved.timeline, at) : resting), [resting, resolved, at])
  const frames = useFramePictures(resolved, playhead, playing)
  const host = useRef<HTMLDivElement>(null)
  const svg = useRef<SVGSVGElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [ownView, setOwnView] = useState<View>()
  const [drawn, setDrawn] = useState<Frame>()
  const [panning, setPanning] = useState(false)
  const [effectsShown, setEffectsShown] = useState(false)
  // Until the page has once been whole, its last picture stands in for it.
  const [opening, setOpening] = useState(() => editor.loading)
  const [picture, setPicture] = useState(() => (editor.loading ? pagePicture(editor.id) : undefined))
  const [first] = useState(selected)
  const [painted, setPainted] = useState<unknown>()
  const waits = useRef(opening)
  useEffect(() => {
    waits.current = opening
  })
  const onShown = useCallback((shown: boolean, placed?: unknown) => {
    setEffectsShown(shown)
    if (waits.current && placed) setPainted(placed)
  }, [])
  const gesture = useRef<Gesture | undefined>(undefined)
  /** The fingers that are down, screen px. */
  const fingers = useRef(new Map<number, Point>())
  const [caught, setCaught] = useState<Caught[]>([])

  const canvas = RATIO_SIZES[resolved?.canvas ?? '4:5']
  const room = touch ? TOUCH_ROOM : ROOM
  const fitted = useMemo((): View => {
    const zoom = Math.max(ZOOM.min, Math.min((size.w - 2 * room) / canvas.width, (size.h - 2 * room) / canvas.height))
    return { zoom, x: (canvas.width - size.w / zoom) / 2, y: (canvas.height - size.h / zoom) / 2 }
  }, [size, canvas, room])
  const view = ownView ?? fitted
  const px = 1 / view.zoom

  useLayoutEffect(() => {
    const node = host.current
    if (!node) return
    // Fitted before the new size is painted, or the page flashes at the old zoom when a panel opens beside it.
    const observer = new ResizeObserver(([entry]) => flushSync(() => setSize({ w: entry.contentRect.width, h: entry.contentRect.height })))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  function zoomAbout(from: View, factor: number, at: Point): View {
    const zoom = Math.min(ZOOM.max, Math.max(ZOOM.min, from.zoom * factor))
    return { zoom, x: from.x + at.x / from.zoom - at.x / zoom, y: from.y + at.y / from.zoom - at.y / zoom }
  }

  // The browser's own page zoom has to be stopped, which React's passive wheel listener cannot do.
  useEffect(() => {
    const node = host.current
    if (!node) return
    function onWheel(event: WheelEvent) {
      event.preventDefault()
      const box = node!.getBoundingClientRect()
      const at = { x: event.clientX - box.left, y: event.clientY - box.top }
      setOwnView((own) => {
        const from = own ?? fitted
        if (event.ctrlKey || event.metaKey) return zoomAbout(from, Math.exp(-event.deltaY * 0.01), at)
        return { ...from, x: from.x + event.deltaX / from.zoom, y: from.y + event.deltaY / from.zoom }
      })
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => node.removeEventListener('wheel', onWheel)
  }, [fitted])

  // Escape gives up the gesture under way: the page goes back to how it was.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || !gesture.current) return
      event.stopImmediatePropagation()
      gesture.current = undefined
      setDrawn(undefined)
      setPanning(false)
      setDraft(undefined)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [setDraft])

  const targets = useMemo(() => targetsOf({ resolved, layers }, resting), [resolved, layers, resting])
  const chosen = targets.find(({ id }) => id === selected)

  // Under a hand the sheet lies open, where the page and what is on screen are the same, and so does its back.
  const folded = !!resolved?.fold && inside.side === 'front' && (playing || !(chosen || drawing || guides || editor.dragging))

  const screenPoint = (event: ReactPointerEvent | React.MouseEvent): Point => {
    const box = host.current!.getBoundingClientRect()
    return { x: event.clientX - box.left, y: event.clientY - box.top }
  }
  const canvasPoint = ({ x, y }: Point): Point => ({ x: view.x + x / view.zoom, y: view.y + y / view.zoom })

  /** Whether an element lies over the whole page: a finger that only passes over it does not mean to move it. */
  const covers = ({ touch: { x, y, w, h } }: Target) => x <= 0 && y <= 0 && x + w >= canvas.width && y + h >= canvas.height
  /**
   * Whether a hand on this property goes to the timeline. A finger has no keys to set: it moves the place an element
   * rests in, and its movement comes along, unless one end of a travel is what it holds.
   */
  const keys = (timeline: Timeline, id: string, move: Move) => (touch ? !!end : isMoving(timeline, id, move))
  /** Whether a hand moves the element. */
  const loosened = (target: Target) => !target.locked && (target.frame || keys(resolved!.timeline, target.id, 'position')) && (!end || end.id === target.id)

  /** The element under a point: the nearest ink, then the chosen element's frame, then a picture or lines lying on the whole page. */
  function targetAt(point: Point): Target | undefined {
    const free = targets.filter(({ locked }) => !locked)
    const inked = free.findLast((target) => target.frame && !target.lines && onTarget(target, target.touch, point))
    // A finger beside something small means it, and not the large thing under it.
    const missed = touch && (!inked || covers(inked)) ? free.findLast((target) => target.frame && !target.lines && !covers(target) && onTarget(target, around(target.touch, FINGER.miss * px), point)) : undefined
    if (missed && (!inked || targets.indexOf(missed) > targets.indexOf(inked))) return missed
    if (inked) return inked
    if (chosen && !chosen.locked && onTarget(chosen, chosen.rect, point)) return chosen
    return free.findLast((target) => !target.frame && !target.lines && onTarget(target, target.rect, point)) ?? free.findLast((target) => target.lines && onTarget(target, target.rect, point))
  }

  function onPointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    if (!resolved) return
    const screen = screenPoint(event)
    if (touch) {
      fingers.current.set(event.pointerId, screen)
      // What is under a finger may be drawn anew while it is down.
      svg.current?.setPointerCapture(event.pointerId)
    }
    if (gesture.current && fingers.current.size !== 2) return
    if (fingers.current.size > 1) return onSecondFinger(gesture.current)
    if (event.button === 0) onPause()
    // Somewhere on the way the end in hand is not to be seen: the first touch brings it back, the next one holds it.
    if (end && (playing || frame !== end.frame)) return playhead.seek(end.frame)
    const from = canvasPoint(screen)
    const start = { pointers: [event.pointerId], from, screen, moved: false, base: editor.held.page, all: editor.held.resolved!, outside, timeline: resolved.timeline }
    if (event.button === 1) {
      event.preventDefault()
      gesture.current = { ...start, kind: 'pan', view }
      setPanning(true)
    } else if (event.button !== 0) return
    else if (drawing) {
      const frame = drawFrame(resolved.grid, from, from)
      gesture.current = { ...start, kind: 'draw', frame }
      setDrawn(frame)
    } else {
      const handle = (event.target as Element).closest('[data-handle]')?.getAttribute('data-handle')
      const act = handle === 'remove' ? touch?.onRemove : handle === 'duplicate' ? touch?.onDuplicate : undefined
      if (act) gesture.current = { ...start, kind: 'press', then: act }
      else if (handle === 'scale' && chosen) gesture.current = { ...start, kind: 'pinch', target: chosen, pair: [middleOf(chosen), from], corner: true }
      else if (handle && chosen) {
        gesture.current = handle.startsWith('corner') ? { ...start, kind: 'pull', target: chosen, corner: Number(handle.slice(-1)) } : handle === 'turn' ? { ...start, kind: 'turn', target: chosen } : { ...start, kind: 'resize', target: chosen, handle: HANDLES[Number(handle)] }
      } else {
        const place = folded ? sheetPoint({ ...resolved.fold!, amount: foldAmountAt(resolved, at) }, canvas, from) : from
        const target = place && targetAt(place)
        // What is chosen may lie under other things: a finger on it drags it, and only a tap goes to what is over it.
        const held = touch && !folded && chosen && loosened(chosen) && onTarget(chosen, chosen.rect, from) ? chosen : undefined
        if (held) gesture.current = { ...start, kind: 'move', target: held, then: () => onSelect(target?.id) }
        else if (touch && target && covers(target)) gesture.current = view === ownView ? { ...start, kind: 'pan', view, then: () => onSelect(target.id) } : { ...start, kind: 'press', then: () => onSelect(target.id) }
        else {
          onSelect(target?.id)
          // The first press on a folded page only opens it.
          gesture.current = !folded && target && loosened(target) ? { ...start, kind: 'move', target } : touch && view === ownView ? { ...start, kind: 'pan', view } : { ...start, kind: 'press' }
        }
      }
    }
    svg.current?.setPointerCapture(event.pointerId)
    svg.current?.focus({ preventScroll: true })
  }

  const middleOf = ({ rect, shift }: Target): Point => ({ x: centreOf(rect).x + shift.x, y: centreOf(rect).y + shift.y })

  /** One finger was down and another came: both hold what is chosen when either is on it, else the page. What the first has done so far stays. */
  function onSecondFinger(current?: Gesture) {
    if (!resolved || fingers.current.size !== 2 || current?.kind === 'draw' || current?.kind === 'pull') return
    const [a, b] = [...fingers.current.values()]
    const pair: [Point, Point] = [canvasPoint(a), canvasPoint(b)]
    const start = { pointers: [...fingers.current.keys()], from: pair[0], screen: a, moved: true, base: editor.held.page, all: editor.held.resolved!, outside: current?.outside ?? outside, timeline: resolved.timeline, next: current?.next }
    const target = chosen && loosened(chosen) && !folded && pair.some((point) => onTarget(chosen, around(chosen.rect, FINGER.miss * px), point)) ? chosen : undefined
    setCaught([])
    gesture.current = target ? { ...start, kind: 'pinch', target, pair, corner: false } : { ...start, kind: 'zoom', view, pair: [a, b] }
  }

  function onPointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    const current = gesture.current
    const screen = screenPoint(event)
    if (fingers.current.has(event.pointerId)) fingers.current.set(event.pointerId, screen)
    if (!current?.pointers.includes(event.pointerId) || !resolved || (current.outside !== outside && current.kind !== 'pan' && current.kind !== 'zoom')) return
    if (!current.moved && Math.hypot(screen.x - current.screen.x, screen.y - current.screen.y) < (touch ? FINGER.slop : SLOP)) return
    current.moved = true
    const { grid } = resolved
    // As it was at the press: the page on screen already has what the drag has done so far.
    const { timeline } = current
    if (current.kind === 'pan') {
      setOwnView({ ...current.view, x: current.view.x - (screen.x - current.screen.x) / view.zoom, y: current.view.y - (screen.y - current.screen.y) / view.zoom })
      return
    }
    if (current.kind === 'zoom') {
      const [a, b] = current.pointers.map((id) => fingers.current.get(id)!)
      const [p, q] = current.pair
      const middle = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }
      const next = zoomAbout(current.view, Math.hypot(b.x - a.x, b.y - a.y) / Math.max(1, Math.hypot(q.x - p.x, q.y - p.y)), middle)
      setOwnView({ ...next, x: next.x - ((a.x + b.x) / 2 - middle.x) / next.zoom, y: next.y - ((a.y + b.y) / 2 - middle.y) / next.zoom })
      return
    }
    const to = canvasPoint(screen)
    if (current.kind === 'pinch') {
      const { target, pair } = current
      const { id, frame, rotate, zoom, size } = target
      const [first, second] = current.corner ? [pair[0], to] : current.pointers.map((id) => canvasPoint(fingers.current.get(id)!))
      const free = frame && freeFrame(grid, frame)
      const own = !keys(timeline, id, 'scale') && free && !onGrid(free) ? free : undefined
      // Neither the frame nor its words go past what a page takes, or one would grow without the other.
      const least = Math.max(LEAST_SCALE, size ? TEXT_RANGES.size[0] / size : 0)
      const most = own ? Math.min(FRAME_RANGES.w[1] / own.w, FRAME_RANGES.h[1] / own.h, size ? TEXT_RANGES.size[1] / size : Infinity) : Infinity
      const { scale, turn, by } = pinch(pair, [first, second], middleOf(target), rotate, [Math.min(1, least), Math.max(1, most)])
      const keyed = keys(timeline, id, 'position')
      const moves: Partial<Pose> = {}
      if (turn) moves.rotate = upright(rotate + turn)
      if (keyed) moves.position = shiftBy(grid, target.shift, by, true)
      if (keys(timeline, id, 'scale')) moves.scale = Math.round((zoom || 0.01) * scale * 100) / 100
      // An element that turns on its way keeps to that: all of it is turned by as much.
      const along = touch && !end && isMoving(timeline, id, 'rotate')
      let next = end ? end.set(current.base, current.all, moves) : along ? turnWhole(current.base, timeline, id, turn) : setMoves(current.base, timeline, id, moves, at)
      if (own) next = scaleElement(next, id, growFrame(own, scale, keyed ? { x: 0, y: 0 } : by), size && Math.max(TEXT_RANGES.size[0], Math.floor(size * scale * 10) / 10))
      else if (free && !keyed) next = setFrame(next, id, moveFrame(grid, free, by))
      current.next = next
      setDraft(next)
      return
    }
    if (current.kind === 'draw') {
      current.frame = drawFrame(grid, current.from, to)
      setDrawn(current.frame)
      return
    }
    if (current.kind === 'press') return
    let by = { x: to.x - current.from.x, y: to.y - current.from.y }
    if (touch && current.kind === 'move') {
      const { touch: ink, shift, rotate } = current.target
      // Where a turned thing's edges are says nothing about how it looks to stand.
      const met = rotate ? { by, caught: [] } : catchDrag(grid, canvas, { ...ink, x: ink.x + shift.x, y: ink.y + shift.y }, by, FINGER.catch * px)
      by = met.by
      setCaught(met.caught)
    }
    const { id, frame, rotate, shift, zoom } = current.target
    const middle = middleOf(current.target)
    if (current.kind === 'turn') {
      const turned = turnBy(rotate, middle, current.from, to, event.shiftKey)
      current.next = setMove(current.base, timeline, id, 'rotate', turned, at)
    } else if (current.kind === 'pull') {
      const { reach, corners } = current.target.pull!
      const local = turnBack({ x: by.x / (zoom || 1), y: by.y / (zoom || 1) }, rotate)
      const next = corners.map((corner, i) => (i === current.corner ? { x: thousandth(corner.x + local.x / reach.x), y: thousandth(corner.y + local.y / reach.y) } : corner)) as unknown as Corners
      current.next = setCorners(current.base, timeline, id, next, at)
    } else if (current.kind === 'move' && keys(timeline, id, 'position')) {
      // A moving element is keyed where it is put; its frame, where it rests, stays.
      const next = shiftBy(grid, shift, by, event.altKey || !!touch)
      current.next = next.x === shift.x && next.y === shift.y ? undefined : end ? end.set(current.base, current.all, { position: next }) : setMove(current.base, timeline, id, 'position', next, at)
    } else if (current.kind === 'resize' && isMoving(timeline, id, 'scale')) {
      current.next = setMove(current.base, timeline, id, 'scale', scaleBy(zoom, middle, current.from, to), at)
    } else {
      // Alt takes the frame off the grid, for a bleed or an overlap.
      const held = event.altKey || touch ? freeFrame(grid, frame!) : frame!
      const next = current.kind === 'move' ? moveFrame(grid, held, by) : resizeFrame(grid, held, current.handle, turnBack({ x: by.x / (zoom || 1), y: by.y / (zoom || 1) }, rotate))
      current.next = JSON.stringify(next) === JSON.stringify(frame) ? undefined : setFrame(current.base, id, next)
    }
    setDraft(current.next)
  }

  function onPointerUp(event: ReactPointerEvent) {
    fingers.current.delete(event.pointerId)
    const current = gesture.current
    if (!current?.pointers.includes(event.pointerId)) return
    gesture.current = undefined
    setCaught([])
    // Zoomed out past the page, the view is the page's own again.
    if (current.kind === 'zoom' && view.zoom <= fitted.zoom) setOwnView(undefined)
    if ('then' in current && !current.moved && event.type === 'pointerup') current.then?.()
    setPanning(false)
    setDrawn(undefined)
    setDraft(undefined)
    // The page changed on disk under the hand: what it dragged is not that page any more.
    if (current.outside !== outside) return
    // The system took the finger, for a call or another app: what it had half done is not what was meant.
    if (event.type === 'pointercancel') return
    if (current.kind === 'draw') onDraw(current.frame, !current.moved)
    else if (current.next) edit(() => current.next!)
  }

  const roles = resolved?.palette.roles
  /** The texts whose letters move, as one string, so that a move that changes takes no text apart again. */
  const lettered = resting.map(({ id }) => (resolved && findTrack(resolved.timeline, lettersTarget(id)) ? ` ${id} ${scrambles(resolved.timeline, id) ? `${id}* ` : ''}` : '')).join('')
  const type = useMemo(() => {
    const drawer = new TypeDrawer()
    const write = (layer: Extract<Layer, { kind: 'text' }>, color: string) => ({ __html: layer.runs.map((run) => drawer.draw(run, color)).join('') })
    const colors = roles ? turnColors(resting, roles) : []
    // Kept as the objects React compares, so a frame of the timeline writes no text again.
    const bodies = new Map(resting.flatMap((layer) => (layer.kind === 'text' ? [[layer.id, write(layer, layer.color)]] : roles && layer.kind === 'shape' ? [[layer.id, { __html: flatShape(layer, roles) }]] : [])))
    /** Each text once more in every colour a shape turns text to. */
    const turned = new Map(resting.flatMap((layer) => (layer.kind === 'text' ? colors.map((color) => [`${layer.id} ${color}`, write(layer, color)] as const) : [])))
    // Only a text whose letters move is taken apart.
    const apart = new Map(resting.flatMap((layer) => (layer.kind === 'text' && lettered.includes(` ${layer.id} `) ? [[layer.id, new Letters(layer.runs, drawer, { width: canvas.width, height: canvas.height }, lettered.includes(` ${layer.id}* `))] as const] : [])))
    const flat = (layer: Extract<Layer, { kind: 'text' }>, color: string) => write(layer, color).__html
    return { bodies, turned, apart, flat, defs: { __html: drawer.defsSvg() } }
  }, [resting, roles, lettered, canvas])
  /** A text as it is while its letters move, else as it is written. */
  const written = (layer: Layer, color?: string, copy = '') => {
    if (layer.kind === 'text' && layer.letters) {
      const letters = type.apart.get(layer.id)
      if (letters) return { __html: letters.draw(layer.letters, color ?? layer.color, `layout-${layer.id}${copy}`, pageWithin(canvas, layer)) }
    }
    if (layer.kind === 'shape' && layer.corners && roles) return { __html: flatShape(layer, roles) }
    return color ? type.turned.get(`${layer.id} ${color}`) : type.bodies.get(layer.id)
  }
  const turns = useMemo(
    () =>
      resolved
        ? textTurns(layers, resolved, (id) => `layout-clip-${id}`, (layer, color, copy) => {
            const letters = layer.letters && type.apart.get(layer.id)
            return letters && layer.letters ? letters.draw(layer.letters, color, `layout-${layer.id}${copy}`, pageWithin(canvas, layer)) : type.flat(layer, color)
          })
        : undefined,
    [layers, resolved, type, canvas],
  )

  if (!resolved) return <div className="layout-canvas" ref={host} />
  const { grid } = resolved
  const shaded = pageShaded(folded ? resolved : { ...resolved, fold: undefined })
  const effects = shaded || !!resolved.output.separation
  if (opening && !editor.loading && (!effects || painted === resting)) setOpening(false)
  // A hand on the page has to see the page itself.
  if (picture && (!opening || selected !== first || guides || drawing || editor.canUndo || editor.dragging)) setPicture(undefined)
  const percent = `${Math.round(view.zoom * 100)}%`
  const middle = { x: size.w / 2, y: size.h / 2 }
  // Words may be set in a frame far larger than the page, which does not say where they will stand.
  const loose = ({ id, rect }: Target) => (rect.w > canvas.width || rect.h > canvas.height) && resolved.elements.some((element) => element.id === id && element.kind === 'text')
  /** Whether a text's frame runs off the page while its words stand on it: then the frame is no mark of what is chosen. */
  const offPage = ({ x, y, w, h }: Rect) => x < 0 || y < 0 || x + w > canvas.width || y + h > canvas.height
  const astray = (target: Target) => offPage(target.rect) && !offPage(target.touch) && resolved.elements.some(({ id, kind }) => id === target.id && kind === 'text')
  const waiting = targets.filter((target) => !layers.some((layer) => layer.id === target.id) && !loose(target))

  return (
    <div className="layout-canvas" ref={host} data-drawing={drawing || undefined} data-panning={panning || undefined}>
      {/* Drawing effects holds everything else up, so a page that opens has them drawn once, when all of it is there. */}
      {effects && size.w > 0 && !(picture && editor.loading) ? (
        <EffectsCanvas
          // A canvas keeps the kind of context it was first given.
          key={shaded ? 'shaded' : 'flat'}
          page={resolved}
          whole={whole!}
          pictures={pictures}
          frames={frames}
          placed={resting}
          frame={Math.min(frame, frameCount(resolved.timeline) - 1)}
          open={!folded}
          playing={playing}
          quick={!!touch && editor.dragging}
          at={{ x: -view.x * view.zoom, y: -view.y * view.zoom, w: canvas.width * view.zoom, h: canvas.height * view.zoom }}
          onShown={onShown}
        />
      ) : null}
      {size.w > 0 ? (
        <svg
          ref={svg}
          className="layout-canvas__svg"
          tabIndex={0}
          role="application"
          aria-label={t('page.canvas')}
          viewBox={`${view.x} ${view.y} ${size.w / view.zoom} ${size.h / view.zoom}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onDoubleClick={(event) => {
            const target = drawing ? undefined : targetAt(canvasPoint(screenPoint(event)))
            if (target) onOpen(target.id)
          }}
        >
          <defs dangerouslySetInnerHTML={type.defs} />
          <defs dangerouslySetInnerHTML={{ __html: turns?.masks ?? '' }} />
          <defs>
            <clipPath id="layout-page">
              <rect width={canvas.width} height={canvas.height} />
            </clipPath>
            {layers.map(({ id, frame, clipped }) =>
              clipped ? (
                <clipPath key={id} id={`layout-clip-${id}`}>
                  <rect x={frame.x} y={frame.y} width={frame.w} height={frame.h} />
                </clipPath>
              ) : null,
            )}
            {[...new Set(layers.flatMap(({ split }) => (split ? [split.at] : [])))].flatMap((line) =>
              splitClips(line, canvas).map(({ id, y, h }) => (
                <clipPath key={id} id={id}>
                  <rect x={-canvas.width} y={y} width={3 * canvas.width} height={h} />
                </clipPath>
              )),
            )}
          </defs>
          <g clipPath="url(#layout-page)" className="layout-canvas__art" data-covered={(effects && effectsShown) || undefined}>
            <rect className="layout-canvas__page" width={canvas.width} height={canvas.height} fill={resolved.palette.roles.background} />
            {layers.reduce<ReactNode>((below, layer) => {
              const { id, opacity, clipped, split } = layer
              const under = `layout-under-${id}`
              const through = backdropSvg(layer, layers, resolved, under, frames[id])
              /** The element over what is under it, which a translucent one also shows through itself. */
              const over = (body: ReactNode) => (
                <>
                  {through ? <g id={under}>{below}</g> : below}
                  {through ? cut(<g dangerouslySetInnerHTML={{ __html: through }} />) : null}
                  {layer.over ? <g className="layout-canvas__overprint" data-mix={layer.over}>{body}</g> : body}
                </>
              )
              const shared = {
                'data-element': id,
                opacity,
                transform: layerTransform(layer) || undefined,
                clipPath: clipped ? `url(#layout-clip-${id})` : undefined,
              }
              const cut = (body: ReactNode) => {
                if (!split) return body
                const [above, below] = splitClips(split.at, canvas)
                return (
                  <>
                    <g clipPath={`url(#${above.id})`}>{body}</g>
                    <g transform={`translate(0 ${split.gap})`}>
                      <g clipPath={`url(#${below.id})`}>{body}</g>
                    </g>
                  </>
                )
              }
              const turned = turns?.over[id]
              // The copies are cut where the shapes are, so the masks stay outside what moves the text or cuts it at a fold.
              if (turned)
                return over(
                  <g key={id} data-element={id} opacity={opacity}>
                    <g mask={`url(#${turned.own})`}>{cut(<g transform={shared.transform} dangerouslySetInnerHTML={written(layer)} />)}</g>
                    {turned.turns.map(({ color, mask }, copy) => (
                      <g key={mask} mask={`url(#${mask})`}>
                        {cut(<g transform={shared.transform} dangerouslySetInnerHTML={written(layer, color, `__copy${copy}`)} />)}
                      </g>
                    ))}
                  </g>,
                )
              const lines = constructSvg(layer, layers, resolved.canvas, frames[id])
              if (lines) return over(<g key={id} data-element={id} opacity={opacity} dangerouslySetInnerHTML={{ __html: lines }} />)
              const body =
                layer.kind === 'graphic' ? (
                  <g {...shared}>
                    <image href={(frames[id] ?? pictures[id])?.href} x={layer.x} y={layer.y} width={layer.picture.width * layer.scale} height={layer.picture.height * layer.scale} />
                  </g>
                ) : (
                  <g {...shared} dangerouslySetInnerHTML={written(layer)} />
                )
              return over(<Fragment key={id}>{cut(body)}</Fragment>)
            }, null)}
          </g>
          {(guides && !playing) || drawing || (editor.dragging && !touch) ? (
            <g className="layout-canvas__grid">
              {Array.from({ length: grid.columns * grid.rows }, (_, i) => {
                const [column, row] = [(i % grid.columns) + 1, Math.floor(i / grid.columns) + 1]
                const { x, y, w, h } = frameRect(grid, { columns: [column, column], rows: [row, row] })
                return <rect key={i} x={x} y={y} width={w} height={h} />
              })}
              {grid.margin ? <FrameBox className="layout-canvas__margin" rect={grid.area} /> : null}
              {grid.bleed ? <FrameBox className="layout-canvas__bleed" rect={{ x: -grid.bleed, y: -grid.bleed, w: canvas.width + 2 * grid.bleed, h: canvas.height + 2 * grid.bleed }} /> : null}
            </g>
          ) : null}
          {resolved.fold && !folded ? (
            <g className="layout-canvas__folds">
              {foldsOn(resolved.fold, editor.inside.side, canvas.height)!.lines.flatMap((line) => [line.at, line.at + line.depth]).map((y) => (
                <line key={y} x1={0} y1={y} x2={canvas.width} y2={y} />
              ))}
            </g>
          ) : null}
          {waiting.map(({ id, rect }) => (
            <rect key={id} className="layout-canvas__waiting" x={rect.x} y={rect.y} width={rect.w} height={rect.h} />
          ))}
          {drawn ? <FrameBox className="layout-canvas__drawn" rect={frameRect(grid, drawn)} /> : null}
          {caught.map(({ along, at }) => (along === 'x' ? <line key="x" className="layout-canvas__caught" x1={at} y1={0} x2={at} y2={canvas.height} /> : <line key="y" className="layout-canvas__caught" x1={0} y1={at} x2={canvas.width} y2={at} />))}
          {chosen && !drawing && !playing ? <Selection target={chosen} px={px} still={!!touch} pulling={pulling} astray={astray(chosen)} /> : null}
          {touch && chosen && !drawing && !playing && !editor.dragging && !editor.previewing ? <TouchMarks target={chosen} px={px} view={{ x: view.x, y: view.y, w: size.w * px, h: size.h * px }} still={!loosened(chosen)} only={!!end} /> : null}
        </svg>
      ) : null}
      {opening && size.w > 0 ? (
        <>
          {picture ? (
            <img
              className="layout-canvas__effects layout-canvas__opening"
              src={picture}
              alt=""
              // eslint-disable-next-line atom63/no-inline-style -- where the page lies, as for its effects
              style={{ '--page-x': `${-view.x * view.zoom}px`, '--page-y': `${-view.y * view.zoom}px`, '--page-w': `${canvas.width * view.zoom}px`, '--page-h': `${canvas.height * view.zoom}px` } as CSSProperties}
            />
          ) : null}
          <Opening />
        </>
      ) : null}
      {work && size.w > 0 && !playing ? <WorkMarks work={work} targets={targets} page={{ x: 0, y: 0, w: canvas.width, h: canvas.height }} view={view} /> : null}
      {bar && chosen && !drawing && !playing && !editor.dragging ? (
        <BarPlace box={astray(chosen) ? chosen.touch : chosen.rect} target={chosen} others={targets.filter(({ id }) => id !== chosen.id).map(({ touch }) => touch)} view={view} room={size}>
          {bar}
        </BarPlace>
      ) : null}
      {empty ? <div className="layout-canvas__empty"><div className="layout-canvas__hint">{empty}</div></div> : null}
      {chosen && !touch && !drawing && !playing && !(pulling && chosen.pull) && chosen.frame && onGrid(chosen.frame) && !chosen.rotate && !chosen.shift.x && !chosen.shift.y && chosen.zoom === 1 ? (
        // eslint-disable-next-line atom63/no-inline-style -- where the frame is on screen, as custom properties
        <span className="layout-canvas__span" style={{ '--span-x': `${(chosen.rect.x - view.x) * view.zoom}px`, '--span-y': `${(chosen.rect.y + chosen.rect.h - view.y) * view.zoom}px` } as CSSProperties}>
          {t('page.span', { columns: spanOf(chosen.frame.columns), rows: spanOf(chosen.frame.rows) })}
        </span>
      ) : null}
      {zoomSlot
        ? createPortal(
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="ghost" tone="muted" size="sm" aria-label={`${t('page.zoom')}: ${percent}`} />}>
                <span className="layout-canvas__percent">{percent}</span>
                <ChevronDown aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => setOwnView(zoomAbout(view, ZOOM.step, middle))}>{t('page.zoomIn')}</DropdownMenuItem>
                <DropdownMenuItem onClick={() => setOwnView(zoomAbout(view, 1 / ZOOM.step, middle))}>{t('page.zoomOut')}</DropdownMenuItem>
                <DropdownMenuItem onClick={() => setOwnView(zoomAbout(view, 1 / view.zoom, middle))}>100%</DropdownMenuItem>
                <DropdownMenuItem onClick={() => setOwnView(undefined)}>{t('page.zoomFit')}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>,
            zoomSlot,
          )
        : null}
    </div>
  )
}

/** Screen px between an element and the bar at it: past the turning handle above, past the frame's measure below. */
const BAR_GAP = 36
const BAR_EDGE = 8
/** How much of an element the bar may hide more than it has to, to stay nearer. */
const BAR_HIDES = 0.05

/** Holds the bar at the chosen element: over it, or under or beside it where it hides less of the `others`, and always whole within the canvas. */
function BarPlace({ box, target: { rotate, shift, zoom }, others, view, room, children }: { box: Rect; target: Target; others: Rect[]; view: View; room: { w: number; h: number }; children: ReactNode }) {
  const node = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => node.current && setSize({ w: node.current.offsetWidth, h: node.current.offsetHeight }))
    observer.observe(node.current!)
    return () => observer.disconnect()
  }, [])
  const turn = (rotate * Math.PI) / 180
  const [cos, sin] = [Math.abs(Math.cos(turn)), Math.abs(Math.sin(turn))]
  const half = { w: ((box.w * cos + box.h * sin) * zoom) / 2, h: ((box.w * sin + box.h * cos) * zoom) / 2 }
  const centre = centreOf(box)
  const middle = (centre.x + shift.x - view.x) * view.zoom
  const top = (centre.y + shift.y - half.h - view.y) * view.zoom
  const foot = (centre.y + shift.y + half.h - view.y) * view.zoom
  const [left, right] = [middle - half.w * view.zoom, middle + half.w * view.zoom]
  const [side, last] = [room.w - size.w - BAR_EDGE, room.h - size.h - BAR_EDGE]
  /** How much of the other elements the bar hides at a place: what lies wholly under it cannot be pressed. */
  const hides = (x: number, y: number) =>
    others.reduce((sum, rect) => {
      const [l, t] = [(rect.x - view.x) * view.zoom, (rect.y - view.y) * view.zoom]
      const [w, h] = [rect.w * view.zoom, rect.h * view.zoom]
      const shared = Math.max(0, Math.min(x + size.w, l + w) - Math.max(x, l)) * Math.max(0, Math.min(y + size.h, t + h) - Math.max(y, t))
      return sum + shared / Math.max(1, w * h)
    }, 0)
  const over = Math.min(top - BAR_GAP - size.h, last)
  const under = Math.max(foot + BAR_GAP, BAR_EDGE)
  const level = Math.max(BAR_EDGE, Math.min((top + foot - size.h) / 2, last))
  // The nearer ones first: over it, under it, beside it; then at the canvas's edges.
  const along = [middle - size.w / 2, left, right - size.w].map((x) => Math.max(BAR_EDGE, Math.min(x, side)))
  const places = [
    ...(over >= BAR_EDGE ? along.map((x) => [x, over]) : []),
    ...(under <= last ? along.map((x) => [x, under]) : []),
    ...(right + BAR_GAP <= side ? [[right + BAR_GAP, level]] : []),
    ...(left - BAR_GAP - size.w >= BAR_EDGE ? [[left - BAR_GAP - size.w, level]] : []),
    ...(top > room.h - foot ? [last, BAR_EDGE] : [BAR_EDGE, last]).map((y) => [along[0], y]),
  ]
  const costs = places.map(([x, y]) => hides(x, y))
  const [x, y] = places[costs.findIndex((cost) => cost <= Math.min(...costs) + BAR_HIDES)]
  return (
    // eslint-disable-next-line atom63/no-inline-style -- where the element is on screen, as custom properties
    <div ref={node} className="layout-canvas__bar" data-measured={size.w > 0 || undefined} style={{ '--bar-x': `${Math.round(x)}px`, '--bar-y': `${Math.round(y)}px` } as CSSProperties}>
      {children}
    </div>
  )
}

/** Where the agent is: a frame about each element, or the whole page, with what it does there; once done, the frames light up and go. */
function WorkMarks({ work, targets, page, view }: { work: Work; targets: Target[]; page: Rect; view: View }) {
  const { t } = useI18n()
  const elementName = useElementName()
  const met = targets.filter(({ id }) => work.on.elements.includes(id))
  // Words may have a frame far larger than the page: then the ink says where they are.
  const boxes = met.length ? met.map((target) => (target.frame && target.touch !== target.rect ? target.touch : target.rect)) : [page]
  const done = work.phase === 'done' || work.phase === 'gone'
  return (
    <div className="agent-marks" data-phase={work.phase}>
      {boxes.map(({ x, y, w, h }, index) => (
        // eslint-disable-next-line atom63/no-inline-style -- where the element is on screen, as custom properties
        <span key={done ? `${index} done` : index} className="agent-marks__box" style={{ '--mark-x': `${(x - view.x) * view.zoom}px`, '--mark-y': `${(y - view.y) * view.zoom}px`, '--mark-w': `${w * view.zoom}px`, '--mark-h': `${h * view.zoom}px` } as CSSProperties}>
          {done ? null : <span key={work.label} className="agent-marks__light" />}
          {index === 0 && !done ? <span className="agent-marks__label">{work.label}</span> : null}
        </span>
      ))}
      {work.locked.length && !done ? (
        // eslint-disable-next-line atom63/no-inline-style -- where the page is on screen, as custom properties
        <span className="agent-marks__locked" style={{ '--mark-x': `${(page.w - view.x) * view.zoom}px`, '--mark-y': `${-view.y * view.zoom}px` } as CSSProperties}>
          <Lock aria-hidden />
          {t('agent.locked', { names: work.locked.map((element) => elementName(element)).join(', ') })}
        </span>
      ) : null}
    </div>
  )
}

function FrameBox({ rect, className }: { rect: Rect; className: string }) {
  return <rect className={className} x={rect.x} y={rect.y} width={rect.w} height={rect.h} />
}

/** Round marks at three corners of what is chosen: take it away, copy it, turn and scale it. Where a corner is out of view, its mark waits at the edge. */
function TouchMarks({ target, px, view, still, only }: { target: Target; px: number; view: Rect; still: boolean; only?: boolean }) {
  const { rect, shift, zoom, rotate } = target
  const centre = { x: centreOf(rect).x + shift.x, y: centreOf(rect).y + shift.y }
  const room = MARK.room * px
  const marks = [
    ...(only
      ? []
      : [
          { act: 'remove', x: -1, y: -1, Icon: Trash2 },
          { act: 'duplicate', x: 1, y: -1, Icon: Copy },
        ]),
    ...(still ? [] : [{ act: 'scale', x: 1, y: 1, Icon: RotateCw }]),
  ]
  return (
    <g className="layout-marks">
      {marks.map(({ act, x, y, Icon }) => {
        const arm = turnBack({ x: (x * rect.w * zoom) / 2, y: (y * rect.h * zoom) / 2 }, -rotate)
        // Of something small the marks stand off, so that a finger still finds it between them.
        const off = Math.max(0, MARK.touch * px - Math.min(rect.w, rect.h) * zoom) / 2
        const at = { x: Math.min(view.x + view.w - room, Math.max(view.x + room, centre.x + arm.x + Math.sign(arm.x) * off)), y: Math.min(view.y + view.h - room, Math.max(view.y + room, centre.y + arm.y + Math.sign(arm.y) * off)) }
        const icon = 16 * px
        return (
          <g key={act} data-handle={act}>
            <circle className="layout-selection__touch" cx={at.x} cy={at.y} r={(MARK.touch / 2) * px} />
            <circle className="layout-marks__mark" cx={at.x} cy={at.y} r={(MARK.size / 2) * px} />
            <Icon x={at.x - icon / 2} y={at.y - icon / 2} width={icon} height={icon} aria-hidden />
          </g>
        )
      })}
    </g>
  )
}

/** The chosen element's frame with its handles, as large on screen at every zoom; without them when it is not moved by hand. Words whose frame runs `astray` off the page are marked where they stand. */
function Selection({ target, px: screen, still, pulling, astray }: { target: Target; px: number; still?: boolean; pulling?: boolean; astray?: boolean }) {
  const { rect, touch: ink, frame, zoom, locked, pull } = target
  const centre = centreOf(rect)
  const px = screen / (zoom || 1)
  const side = HANDLE.size * px
  const touch = HANDLE.touch * px
  if (pulling && pull && !locked) {
    const { box, reach, corners } = pull
    const at = corners.map(({ x, y }, i) => ({ x: box.x + CORNERS[i].x * box.w + x * reach.x, y: box.y + CORNERS[i].y * box.h + y * reach.y }))
    // A straight line has two corners: the other two lie on them and would move nothing.
    const idle = (i: number) => (!box.w && CORNERS[i].x > 0) || (!box.h && CORNERS[i].y > 0)
    return (
      <g className="layout-selection" transform={layerTransform({ ...target, frame: rect }) || undefined}>
        <polygon className="layout-selection__frame" points={at.filter((_, i) => !idle(i)).map(({ x, y }) => `${x},${y}`).join(' ')} />
        {at.map(({ x, y }, i) => idle(i) ? null : (
          <g key={i} data-handle={`corner-${i}`}>
            <circle className="layout-selection__touch" cx={x} cy={y} r={touch / 2} />
            <circle className="layout-selection__handle" cx={x} cy={y} r={side * 0.625} />
          </g>
        ))}
      </g>
    )
  }
  return (
    <g className="layout-selection" data-locked={locked || undefined} transform={layerTransform({ ...target, frame: rect }) || undefined}>
      <FrameBox className="layout-selection__frame" rect={astray ? ink : rect} />
      {frame && !locked && !still && !astray ? (
        <>
          <line className="layout-selection__stem" x1={centre.x} y1={rect.y} x2={centre.x} y2={rect.y - HANDLE.turn * px} />
          <g data-handle="turn">
            <circle className="layout-selection__touch" cx={centre.x} cy={rect.y - HANDLE.turn * px} r={touch / 2} />
            <circle className="layout-selection__handle" cx={centre.x} cy={rect.y - HANDLE.turn * px} r={side / 2} />
          </g>
          {HANDLES.map(({ x, y }, index) => {
            const at = { x: centre.x + (x * rect.w) / 2, y: centre.y + (y * rect.h) / 2 }
            return (
              <g key={index} data-handle={index} data-axis={x === 0 ? 'y' : y === 0 ? 'x' : x === y ? 'down' : 'up'}>
                <rect className="layout-selection__touch" x={at.x - touch / 2} y={at.y - touch / 2} width={touch} height={touch} />
                <rect className="layout-selection__handle" x={at.x - side / 2} y={at.y - side / 2} width={side} height={side} />
              </g>
            )
          })}
        </>
      ) : null}
    </g>
  )
}
