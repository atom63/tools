import { Button, ToggleGroup, ToggleGroupItem, toast } from '@atom63/ui-react'
import { Pause, Play } from 'lucide-react'
import { use, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { SliderField } from '../components/fields'
import { useI18n } from '../i18n/context'
import { curveOf, easeOf, SHAPES, STRENGTHS, type Shape } from '../motion/curves'
import { pageMoves } from '../page/effects'
import { setTimeline } from '../page/motion'
import { changeSegments, describe, PRESET_IDS, readSegments, setLength, shiftTurns, travels, turnOf, type Preset, type Turn } from '../page/segments'
import type { ResolvedElement, ResolvedPage } from '../page/types'
import { RATIO_SIZES } from '../tools/ratios'
import { frameCount, setSeconds, setTimelineEase, TIMELINE_SECONDS, timelineEase, type Timeline } from '../tools/timeline'
import { CurveIcon } from './CurveChooser'
import { KindLayerContext } from './kindLayer'
import { KindSettings, KindTile, KindTiles } from './KindTiles'
import { poseAt } from './moves'
import { addTravel, removeTravel, restsAt, setWay, travelOf, wayOf, type End, type MotionPart, type Way } from './phoneMotion'
import { placeAt } from './place'
import { Clock, Head, Player } from './Playing'
import type { Playhead } from './playhead'
import { Section } from './rows'
import { useElementName } from './useElementName'
import type { LayoutEditor } from './useLayoutEditor'
import type { PhoneLoop, Posing } from './usePhoneLoop'
import { WaySample } from './WaySample'

/** The least and the most a preset travels, in canvas px, and the longest a move can be made, in seconds. */
const DISTANCE = { min: 8, max: 400, step: 4 }
const LONGEST = 3
/** Px a press may move and still be a tap, and frames an arrow moves a bar with Shift. */
const SLOP = 4
const FAR = 5

const turnsIn = (timeline: Timeline, id: string) => readSegments(timeline, id).map((_, index) => turnOf(timeline, id, index)!)

/** Plays the loop and shows where it is, with a bar for each move of what is chosen, or of everything. */
export function LoopBar({ page, playhead, loop, selected }: { page: ResolvedPage; playhead: Playhead; loop: PhoneLoop; selected?: string }) {
  const { t } = useI18n()
  const { timeline, elements } = page
  const count = frameCount(timeline)
  const moves = timeline.tracks.length > 0 || pageMoves(page)
  const bars = (selected ? [selected] : elements.map(({ id }) => id)).flatMap((id) => readSegments(timeline, id).map(({ a, b }) => ({ id, a, b })))
  const scrub = (event: PointerEvent<HTMLDivElement>) => {
    if (!moves) return
    if (event.type === 'pointerdown') event.currentTarget.setPointerCapture(event.pointerId)
    else if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
    const { left, width } = event.currentTarget.getBoundingClientRect()
    loop.hold(Math.round(Math.min(1, Math.max(0, (event.clientX - left) / width)) * (count - 1)))
  }
  const step = (event: KeyboardEvent) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    if (!by || !moves) return
    event.preventDefault()
    loop.hold(Math.min(count - 1, Math.max(0, playhead.get() + by * (event.shiftKey ? FAR : 1))))
  }
  return (
    <div className="phone-loop">
      <Player playhead={playhead} playing={loop.playing} count={count} fps={timeline.fps} range={loop.once} onEnd={loop.pause} />
      <Button variant="ghost" tone="muted" size="icon" disabled={!moves} aria-label={t(loop.playing ? 'phone.motion.pause' : 'phone.motion.play')} onClick={() => (loop.playing ? loop.hold(playhead.get()) : loop.play())}>
        {loop.playing ? <Pause aria-hidden /> : <Play aria-hidden />}
      </Button>
      <div className="phone-loop__lane" role="slider" tabIndex={0} aria-label={t('timeline.playhead')} aria-valuemin={0} aria-valuemax={count - 1} aria-valuenow={Math.min(playhead.get(), count - 1)} aria-disabled={!moves || undefined} onPointerDown={scrub} onPointerMove={scrub} onKeyDown={step}>
        {bars.map(({ id, a, b }) => (
          // eslint-disable-next-line atom63/no-inline-style -- runtime place of the move as custom properties
          <span key={`${id} ${a}`} className="phone-loop__bar" style={placeAt(a / count, (Math.min(b, count) - a) / count)} aria-hidden />
        ))}
        {moves ? <Head playhead={playhead} count={count} className="phone-loop__head" /> : null}
      </div>
      <Clock playhead={playhead} timeline={timeline} className="phone-loop__clock" />
    </div>
  )
}

interface PartProps {
  editor: LayoutEditor
  loop: PhoneLoop
}

interface ElementMotionProps extends PartProps {
  element: ResolvedElement
  part: MotionPart
  onPart: (part: MotionPart) => void
  /** The end of its travel that is in hand. */
  end: End
  onEnd: (end: End) => void
  onCurve: () => void
  onPosing: (posing: Posing | undefined) => void
}

/** How the chosen element moves. */
export function ElementMotion(props: ElementMotionProps) {
  const { t } = useI18n()
  const { editor, element, part, onPart } = props
  if (!editor.resolved) return null
  return (
    <Section title={t('phone.own.motion')}>
      <ToggleGroup variant="ghost" size="sm" className="phone-motion__parts" aria-label={t('phone.own.motion')} value={[part]} onValueChange={([next]) => next && onPart(next as MotionPart)}>
        {(['in', 'out', 'own'] as const).map((id) => (
          <ToggleGroupItem key={id} value={id} className="phone-motion__part">
            {t(`phone.motion.${id}`)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {part === 'own' ? <TravelRows key={element.id} {...props} page={editor.resolved} /> : <WayRows key={`${element.id} ${part}`} {...props} way={part} page={editor.resolved} />}
    </Section>
  )
}

/** When a move starts, and beside it the curve that all of them share. */
function StartRow({ turn, name, onChange, page, onCurve }: { turn: Turn; name: string; onChange: (by: number) => void; page: ResolvedPage; onCurve: () => void }) {
  const { t } = useI18n()
  const { fps } = page.timeline
  const { segment, room } = turn
  const last = Math.max(segment.a, Math.min(room[1], frameCount(page.timeline)) - (segment.b - segment.a))
  return (
    <div className="phone-motion__main">
      <SliderField id="phone-motion-at" label={name} name={name} min={Math.max(0, room[0]) / fps} max={last / fps} step={1 / fps} value={segment.a / fps} format={(value) => t('phone.motion.seconds', { n: value.toFixed(1) })} onChange={(value) => onChange(Math.round(value * fps) - segment.a)} />
      <Button variant="ghost" tone="muted" size="icon" aria-label={t('phone.tool.curve')} onClick={onCurve}>
        <CurveIcon ease={timelineEase(page.timeline)} />
      </Button>
    </div>
  )
}

function LongRow({ turn, page, onChange }: { turn: Turn; page: ResolvedPage; onChange: (frames: number) => void }) {
  const { t } = useI18n()
  const { fps } = page.timeline
  const long = turn.segment.b - turn.segment.a
  return <SliderField id="phone-motion-long" label={t('phone.motion.long')} name={t('phone.motion.long')} min={Math.min(long, turn.least) / fps} max={Math.max(long / fps, Math.min(LONGEST, (turn.room[1] - turn.room[0]) / fps))} step={1 / fps} value={long / fps} format={(value) => t('phone.motion.seconds', { n: value.toFixed(1) })} onChange={(value) => onChange(Math.round(value * fps))} />
}

const None = () => <span className="finish-none" aria-hidden />

function WayRows({ editor: { edit }, loop, element: { id }, way, page, onCurve }: ElementMotionProps & { way: Way; page: ResolvedPage }) {
  const { t } = useI18n()
  const { timeline } = page
  const turn = wayOf(timeline, id, way)
  const { preset, distance } = turn ? describe(turn.segment) : {}
  const ease = timeline.tracks.length ? timelineEase(timeline) : 'quint-out'
  /** The page moving so, and a look at it. */
  function change(next: Timeline, touched?: string) {
    edit((now) => setTimeline(now, next), touched && `${id}:${way}:${touched}`)
    const { a, b } = wayOf(next, id, way)?.segment ?? {}
    if (a === undefined || b === undefined) loop.pause()
    else (touched ? loop.lookSoon : loop.look)(a, b)
  }
  function choose(next: Preset | undefined) {
    const made = setWay(page, id, way, next)
    if (!made) return toast.error(t('phone.motion.noRoom'))
    change(made)
  }
  const start = (own: Turn) => <StartRow turn={own} name={t(`phone.motion.${way}.at`)} page={page} onCurve={onCurve} onChange={(by) => change(changeSegments(timeline, shiftTurns([own], by)), 'at')} />
  return (
    <>
      <KindTiles settled={!!turn}>
        <KindTile media={<None />} label={t('phone.motion.none')} pressed={!turn} onPressedChange={() => choose(undefined)} />
        {turn && !preset ? <KindTile settled media={<span className="way-sample" aria-hidden>Aa</span>} label={t('page.motion.custom')} pressed /> : null}
        {PRESET_IDS.map((item) => (
          <KindTile key={item} settled media={<WaySample preset={item} way={way} ease={ease} />} label={t(`page.motion.${item}.${way}`)} pressed={item === preset} onPressedChange={() => choose(item)} />
        ))}
      </KindTiles>
      {travelOf(timeline, id) ? <p className="layout-generate__note">{t('phone.motion.instead.way')}</p> : null}
      {turn ? (
        <KindSettings main={start(turn)}>
          {start(turn)}
          <LongRow turn={turn} page={page} onChange={(long) => change(changeSegments(timeline, setLength([turn], way, long)), 'long')} />
          {preset && travels(preset) && distance !== undefined ? (
            <SliderField id="phone-motion-far" label={t('page.motion.distance')} name={t('page.motion.distance')} {...DISTANCE} value={Math.round(distance)} onChange={(value) => change(setWay(page, id, way, preset, value)!, 'far')} />
          ) : null}
        </KindSettings>
      ) : null}
    </>
  )
}

function TravelRows({ editor: { edit }, loop, element, page, end, onEnd, onCurve, onPosing }: ElementMotionProps & { page: ResolvedPage }) {
  const { t } = useI18n()
  const { id } = element
  const { timeline } = page
  const turn = travelOf(timeline, id)
  const moves = !!turn
  const settings = use(KindLayerContext)
  const pose = useRef(onPosing)
  useEffect(() => {
    pose.current = onPosing
  })
  useEffect(() => {
    if (!moves) return
    pose.current({ id, end })
    return () => pose.current(undefined)
  }, [moves, id, end])
  function change(next: Timeline, touched: string) {
    edit((now) => setTimeline(now, next), `${id}:own:${touched}`)
    const { a, b } = travelOf(next, id)!.segment
    loop.lookSoon(a, b)
  }
  function choose(next: End) {
    loop.pause()
    onEnd(next)
    if (turn) return
    edit((now) => setTimeline(now, addTravel(page, id)))
  }
  const start = (own: Turn) => <StartRow turn={own} name={t('phone.motion.own.at')} page={page} onCurve={onCurve} onChange={(by) => change(changeSegments(timeline, shiftTurns([own], by)), 'at')} />
  return (
    <>
      <KindTiles settled={moves}>
        <KindTile
          media={<None />}
          label={t('phone.motion.none')}
          pressed={!turn}
          onPressedChange={() => {
            loop.pause()
            if (turn) edit((now) => setTimeline(now, removeTravel(timeline, id)))
          }}
        />
        {(['from', 'to'] as const).map((item) => (
          <KindTile key={item} settled={moves} media={<EndPicture page={page} element={element} frame={turn ? (item === 'from' ? turn.segment.a : turn.segment.b) : undefined} />} label={t(`phone.motion.${item}`)} pressed={moves && end === item} onPressedChange={() => choose(item)} />
        ))}
      </KindTiles>
      {settings?.at === 'settings' ? null : <p className="layout-generate__note">{t(moves ? `phone.motion.${end}.hint` : wayOf(timeline, id, 'in') || wayOf(timeline, id, 'out') ? 'phone.motion.instead.own' : 'phone.motion.own.hint')}</p>}
      {turn ? (
        <KindSettings main={start(turn)}>
          {start(turn)}
          <LongRow turn={turn} page={page} onChange={(long) => change(changeSegments(timeline, setLength([turn], 'move', long)), 'long')} />
        </KindSettings>
      ) : null}
    </>
  )
}

/** The page small, with the element's box where it is at a frame. */
function EndPicture({ page, element, frame }: { page: ResolvedPage; element: ResolvedElement; frame?: number }) {
  const { width, height } = RATIO_SIZES[page.canvas]
  const { x, y, w, h } = restsAt(page, element) ?? { x: 0, y: 0, w: width, h: height }
  const count = frameCount(page.timeline)
  const still = { position: { x: 0, y: 0 }, scale: 1, rotate: page.overrides[element.id]?.rotate ?? 0 }
  const { position, scale, rotate } = frame === undefined ? still : poseAt(page, element.id, (frame % count) / count)
  return (
    <svg className="end-picture" viewBox={`0 0 ${width} ${height}`} aria-hidden>
      <rect className="end-picture__page" width={width} height={height} />
      <rect className="end-picture__box" x={x} y={y} width={w} height={h} transform={`translate(${position.x} ${position.y}) translate(${x + w / 2} ${y + h / 2}) rotate(${rotate}) scale(${scale}) translate(${-x - w / 2} ${-y - h / 2})`} />
    </svg>
  )
}

/** The order of the library's shapes a phone starts from the most used of. */
const SHAPES_FIRST: readonly Shape[] = ['out', ...SHAPES.filter((shape) => shape !== 'out')]

/** The one curve, by its shape and how hard it brakes. */
export function CurvePart({ editor: { resolved, edit }, loop, span }: PartProps & { span?: readonly [number, number] }) {
  const { t } = useI18n()
  if (!resolved) return null
  const { timeline } = resolved
  const { shape, strength } = curveOf(timelineEase(timeline))
  const set = (nextShape: Shape, at: number, touched?: string) => {
    edit((now) => setTimeline(now, setTimelineEase(timeline, easeOf(nextShape, STRENGTHS[at]))), touched)
    const [a, b] = span ?? [0, frameCount(timeline)]
    ;(touched ? loop.lookSoon : loop.look)(a, b)
  }
  const at = STRENGTHS.indexOf(strength ?? 'quint')
  return (
    <Section title={t('phone.tool.curve')}>
      <KindTiles>
        {SHAPES_FIRST.map((item) => (
          <KindTile key={item} media={<span className="way-sample"><CurveIcon ease={easeOf(item, STRENGTHS[at])} /></span>} label={t(`ease.${item}`)} pressed={item === shape} onPressedChange={() => set(item, at)} />
        ))}
      </KindTiles>
      <KindSettings
        main={
          strength ? (
            <SliderField id="phone-motion-strength" label={t('ease.strength')} name={t('ease.strength')} min={0} max={STRENGTHS.length - 1} step={1} value={at} format={(value) => t(`ease.strength.${STRENGTHS[value]}`)} onChange={(value) => set(shape, value, 'ease:strength')} />
          ) : (
            <p className="phone-motion__plain">{t('phone.motion.plain')}</p>
          )
        }
      >
        {null}
      </KindSettings>
      <p className="layout-generate__note">{t('phone.motion.one')}</p>
    </Section>
  )
}

export function LengthPart({ editor: { resolved, edit }, loop }: PartProps) {
  const { t } = useI18n()
  if (!resolved) return null
  const { timeline } = resolved
  return (
    <Section title={t('phone.tool.length')}>
      <ToggleGroup
        variant="ghost"
        size="sm"
        className="phone-motion__parts"
        aria-label={t('phone.tool.length')}
        value={[String(timeline.seconds)]}
        onValueChange={([next]) => {
          if (!next) return
          edit((now) => setTimeline(now, setSeconds(timeline, Number(next))))
          loop.play()
        }}
      >
        {TIMELINE_SECONDS.map((seconds) => (
          <ToggleGroupItem key={seconds} value={String(seconds)} className="phone-motion__part">
            {t('phone.motion.seconds', { n: seconds })}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </Section>
  )
}

/** Every element that moves with a bar for each of its moves, to be dragged earlier or later; its name opens them. */
export function OrderPart({ editor, loop, onOpen }: PartProps & { onOpen: (id: string, part?: MotionPart) => void }) {
  const { t } = useI18n()
  const nameOf = useElementName()
  const { page, resolved, edit } = editor
  const [dragged, setDragged] = useState<Timeline>()
  const dropped = useRef(false)
  const drag = useRef<{ x: number; width: number; turn: Turn; moved: boolean }>(undefined)
  if (!resolved) return null
  const timeline = dragged ?? resolved.timeline
  const count = frameCount(timeline)
  const rows = resolved.elements.flatMap(({ id }) => {
    const element = page.elements.find((item) => item.id === id)
    const turns = turnsIn(timeline, id)
    return element && turns.length ? [{ id, name: nameOf(element, page.sheets), turns }] : []
  })
  // The first to move stands first; while one is dragged the rows keep still under it.
  const first = (id: string) => readSegments(resolved.timeline, id)[0]?.a ?? 0
  rows.sort((p, q) => first(p.id) - first(q.id))
  const moved = (turn: Turn, by: number) => changeSegments(resolved.timeline, shiftTurns([turn], by))
  function put(next: Timeline, touched?: string) {
    edit((now) => setTimeline(now, next), touched)
  }
  const seconds = (frames: number) => (frames / timeline.fps).toFixed(1)
  return (
    <Section title={t('phone.tool.order')}>
      <p className="layout-generate__note">{t('phone.motion.order.hint')}</p>
      <ul className="phone-order">
        {rows.map(({ id, name, turns }) => (
          <li key={id} className="phone-order__row">
            <Button variant="ghost" tone="muted" size="sm" className="phone-order__name" onClick={() => onOpen(id)}>
              <span>{name}</span>
            </Button>
            <div className="phone-order__lane">
              {turns.map((turn) => {
                const { a, b } = turn.segment
                const { kind, preset } = describe(turn.segment)
                const label = kind === 'move' ? t('phone.motion.own') : preset ? t(`page.motion.${preset}.${kind}`) : t(`phone.motion.${kind}`)
                const own = turnsIn(resolved.timeline, id)[turn.index]
                return (
                  // eslint-disable-next-line atom63/no-raw-control -- a move: a drawn timeline mark the DS has no component for
                  <button
                    key={turn.index}
                    type="button"
                    className="phone-order__bar"
                    aria-label={t('page.motion.bar', { element: name, move: label, from: seconds(a), to: seconds(b) })}
                    aria-keyshortcuts="ArrowLeft ArrowRight"
                    // eslint-disable-next-line atom63/no-inline-style -- runtime place of the move as custom properties
                    style={placeAt(a / count, (Math.min(b, count) - a) / count)}
                    onPointerDown={(event) => {
                      loop.pause()
                      event.currentTarget.setPointerCapture(event.pointerId)
                      drag.current = { x: event.clientX, width: event.currentTarget.parentElement!.clientWidth, turn: own, moved: false }
                    }}
                    onPointerMove={(event) => {
                      const now = drag.current
                      if (!now) return
                      const by = event.clientX - now.x
                      if (!now.moved && Math.abs(by) < SLOP) return
                      now.moved = true
                      setDragged(moved(now.turn, Math.round((by / now.width) * count)))
                    }}
                    onPointerUp={() => {
                      const now = drag.current
                      drag.current = undefined
                      setDragged(undefined)
                      dropped.current = !!now?.moved
                      if (!now?.moved) return
                      if (dragged) put(dragged)
                      loop.look(0, count)
                    }}
                    // Not as the finger lifts: its click would then land on what has opened under it.
                    onClick={() => {
                      if (!dropped.current) onOpen(id, kind === 'move' ? 'own' : kind)
                      dropped.current = false
                    }}
                    onPointerCancel={() => {
                      drag.current = undefined
                      setDragged(undefined)
                    }}
                    onKeyDown={(event) => {
                      const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
                      if (by) {
                        event.preventDefault()
                        put(moved(own, by * (event.shiftKey ? FAR : 1)), `${id}:${turn.index}:order`)
                      }
                    }}
                  >
                    <span>{label}</span>
                  </button>
                )
              })}
            </div>
          </li>
        ))}
      </ul>
    </Section>
  )
}
