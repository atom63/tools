import { Button, Slider } from '@atom63/ui-react'
import { Eye, EyeOff, Pause, Play, Plus, Trash2, X } from 'lucide-react'
import { useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import type { ParameterValue } from '../engine/parameterSchema'
import type { LoopRange } from '../hooks/usePlayhead'
import { useI18n } from '../i18n/context'
import {
  applyEase,
  EASES,
  frameCount,
  moveKey,
  removeKey,
  removeTrack,
  setKey,
  setSeconds,
  setTimelineEase,
  setTrackMuted,
  snapTime,
  sortedKeys,
  TIMELINE_SECONDS,
  timelineEase,
  type Ease,
  type Timeline,
  type Track,
} from '../tools/timeline'
import { SelectField } from './fields'
import { Hint } from './Hint'
import { KeyButton } from './KeyButton'

/** One track as the timeline shows it. */
export interface TimelineRow {
  track: Track
  label: string
  /** What the track belongs to, before its label; it gives way first when the column is narrow. */
  of?: string
  /** The value at the playhead, for a new key. */
  value: ParameterValue | undefined
  format: (value: ParameterValue) => string
  /** Keys carry their value in the lane. */
  keyLabels?: boolean
}

export interface TimelineViewProps {
  timeline: Timeline
  rows: TimelineRow[]
  /** A row for something that stands still and can be animated. */
  still?: { label: string; value: string; animateLabel: string; onAnimate: () => void }
  /** What the add menu offers. */
  addable: { value: string; label: string }[]
  onAdd: (value: string) => void
  frame: number
  playing: boolean
  selected?: { target: string; t: number }
  onSelect: (key?: { target: string; t: number }) => void
  onChange: (timeline: Timeline) => void
  onSeek: (frame: number) => void
  onPlayToggle: () => void
  /** The stretch the preview loops over (I / O), if any. */
  loopRange?: LoopRange
  onLoopMark?: (edge: 'start' | 'end') => void
  onLoopClear?: () => void
  /** Under the lanes. */
  children?: ReactNode
}

/** Ruler ticks: a labelled one every second, a short one every quarter second. */
function rulerTicks(seconds: number) {
  return Array.from({ length: seconds * 4 + 1 }, (_, index) => ({ at: index / (seconds * 4), label: index % 4 === 0 ? `${index / 4}s` : undefined }))
}

const ADD_PLACEHOLDER = '__add'

const nameOf = ({ of, label }: TimelineRow) => (of ? `${of} · ${label}` : label)

/** The timeline's ease drawn as a curve, so the one curve everything shares is visible. */
export function EaseCurve({ ease, className }: { ease: Ease; className?: string }) {
  const points = Array.from({ length: 25 }, (_, index) => {
    const x = index / 24
    return `${(2 + x * 36).toFixed(1)},${(18 - applyEase(ease, x) * 16).toFixed(1)}`
  })
  // A step holds, then cuts at the next key.
  const path = ease === 'step' ? 'M2,18 L38,18 L38,2' : `M${points.join(' L')}`
  return (
    <svg className={['ease-curve', className].filter(Boolean).join(' ')} viewBox="0 0 40 20" aria-hidden>
      <path d={path} />
    </svg>
  )
}

/**
 * A loop on its lanes: diamonds are keys, the line is the playhead. Drag a diamond (or press ← → on it) to
 * retime it, hide a row with its eye to see the picture without it, and pick the one ease the whole timeline
 * shares beside the length. What the tracks move is the caller's.
 */
export function TimelineView({ timeline, rows, still, addable, onAdd, frame, playing, selected, onSelect, onChange, onSeek, onPlayToggle, loopRange, onLoopMark, onLoopClear, children }: TimelineViewProps) {
  const { t: tr } = useI18n()
  const count = frameCount(timeline)
  const t = frame / count
  const playheadStyle = { '--at': `${t * 100}%` } as CSSProperties
  const selectedRow = selected ? rows.find(({ track }) => track.target === selected.target) : undefined
  const selectedKey = selectedRow?.track.keys.find((key) => Math.abs(key.t - (selected?.t ?? -1)) < 1e-6)
  const ease = timelineEase(timeline)

  /** A key being dragged: where it was and where it would land. */
  const [drag, setDrag] = useState<{ target: string; from: number; to: number }>()
  const dragStart = useRef<{ x: number; rect: DOMRect; rtl: boolean; moved: boolean }>(undefined)
  const justDragged = useRef(false)

  function laneFraction(clientX: number, rect: DOMRect, rtl: boolean) {
    return Math.min(0.999, Math.max(0, (rtl ? rect.right - clientX : clientX - rect.left) / rect.width))
  }

  function selectKey(target: string, keyT: number) {
    onSeek(Math.round(keyT * count))
    onSelect({ target, t: keyT })
  }

  function startDrag(event: PointerEvent<HTMLButtonElement>, target: string, keyT: number) {
    if (event.button !== 0) return
    const lane = event.currentTarget.parentElement
    if (!lane) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragStart.current = { x: event.clientX, rect: lane.getBoundingClientRect(), rtl: getComputedStyle(lane).direction === 'rtl', moved: false }
    setDrag({ target, from: keyT, to: keyT })
  }

  function moveDrag(event: PointerEvent<HTMLButtonElement>) {
    const start = dragStart.current
    if (!start || !drag) return
    if (!start.moved && Math.abs(event.clientX - start.x) < 4) return
    start.moved = true
    const to = snapTime(timeline, laneFraction(event.clientX, start.rect, start.rtl))
    const track = timeline.tracks.find((item) => item.target === drag.target)
    // Keys never share a frame: hold the last free spot while the pointer is over another key.
    if (track?.keys.some((key) => key.t !== drag.from && Math.abs(key.t - to) < 1e-6)) return
    if (to !== drag.to) setDrag({ ...drag, to })
  }

  function endDrag() {
    const start = dragStart.current
    dragStart.current = undefined
    if (!drag) return
    setDrag(undefined)
    if (!start?.moved) return
    justDragged.current = true
    onChange(moveKey(timeline, drag.target, drag.from, drag.to))
    selectKey(drag.target, drag.to)
  }

  /** ← → move the focused key one frame (Shift: ten), as a drag would. */
  function nudgeKey(event: KeyboardEvent<HTMLButtonElement>, target: string, keyT: number) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const rtl = getComputedStyle(event.currentTarget).direction === 'rtl'
    const forward = (event.key === 'ArrowRight') !== rtl
    const to = snapTime(timeline, keyT + ((forward ? 1 : -1) * (event.shiftKey ? 10 : 1)) / count)
    const next = moveKey(timeline, target, keyT, to)
    if (next === timeline) return
    onChange(next)
    selectKey(target, to)
  }

  function seekFromLane(event: MouseEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return
    const rect = event.currentTarget.getBoundingClientRect()
    const fraction = laneFraction(event.clientX, rect, getComputedStyle(event.currentTarget).direction === 'rtl')
    onSeek(Math.round(snapTime(timeline, fraction) * count))
    onSelect(undefined)
  }

  /** Press and drag along the ruler to scrub, as on the scrub bar. */
  function scrubRuler(event: PointerEvent<HTMLDivElement>) {
    if (event.type === 'pointerdown') {
      if (event.button !== 0) return
      event.currentTarget.setPointerCapture(event.pointerId)
    } else if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
    const rect = event.currentTarget.getBoundingClientRect()
    const fraction = laneFraction(event.clientX, rect, getComputedStyle(event.currentTarget).direction === 'rtl')
    onSeek(Math.min(count - 1, Math.round(fraction * count)))
  }

  const empty = timeline.tracks.length === 0
  return (
    <section className="timeline" aria-label={tr('timeline.label')} data-empty={empty || undefined}>
      <div className="timeline__bar">
        <Hint label={playing ? tr('timeline.pause') : tr('timeline.play')} keys="Space">
          <Button variant="ghost" tone="muted" size="icon-sm" className="timeline__play" aria-label={playing ? tr('timeline.pause') : tr('timeline.play')} aria-keyshortcuts="Space" onClick={onPlayToggle}>
            {playing ? <Pause /> : <Play />}
          </Button>
        </Hint>
        <Slider
          className="timeline__scrub"
          tone="neutral"
          min={0}
          max={count - 1}
          step={1}
          value={frame}
          getThumbAriaLabel={() => tr('timeline.playhead')}
          onValueChange={(next) => onSeek(Number(next))}
        />
        <span className="timeline__readout">
          {(t * timeline.seconds).toFixed(2)} / {timeline.seconds} s · {String(frame + 1).padStart(3, '0')}/{count}
        </span>
        {onLoopMark ? (
          <span className="timeline__loop" role="group" aria-label={tr('timeline.loop')}>
            <Hint label={tr('timeline.loopStart')} keys="I">
              <Button variant="ghost" tone="muted" size="icon-sm" aria-label={tr('timeline.loopStart')} aria-keyshortcuts="I" onClick={() => onLoopMark('start')}>
                <span className="timeline__bracket" aria-hidden>[</span>
              </Button>
            </Hint>
            <Hint label={tr('timeline.loopEnd')} keys="O">
              <Button variant="ghost" tone="muted" size="icon-sm" aria-label={tr('timeline.loopEnd')} aria-keyshortcuts="O" onClick={() => onLoopMark('end')}>
                <span className="timeline__bracket" aria-hidden>]</span>
              </Button>
            </Hint>
          </span>
        ) : null}
        <SelectField
          id="timeline-seconds"
          bare
          alignItemWithTrigger={false}
          className="timeline__seconds"
          label={tr('timeline.length')}
          value={String(timeline.seconds)}
          options={TIMELINE_SECONDS.map((value) => ({ value: String(value), label: `${value} s` }))}
          onChange={(value) => {
            onChange(setSeconds(timeline, Number(value)))
            onSeek(0)
          }}
        />
        <span className="timeline__ease-field">
          <EaseCurve ease={ease} />
          <SelectField
            id="timeline-ease"
            bare
            alignItemWithTrigger={false}
            className="timeline__ease"
            label={tr('timeline.ease')}
            value={ease}
            options={EASES.map((item) => ({ value: item.value, label: tr(`ease.${item.value}`) }))}
            onChange={(value) => onChange(setTimelineEase(timeline, value as Ease))}
          />
        </span>
        {addable.length > 0 ? (
          <SelectField
            id="timeline-add"
            bare
            alignItemWithTrigger={false}
            className="timeline__add"
            label={tr('timeline.add')}
            value={ADD_PLACEHOLDER}
            options={[{ value: ADD_PLACEHOLDER, label: tr('timeline.addPlaceholder') }, ...addable]}
            onChange={(value) => value !== ADD_PLACEHOLDER && onAdd(value)}
          />
        ) : null}
      </div>

      {/* No tracks yet: the bar alone (play, scrub, duration, add); the first track opens the editor. */}
      {empty ? null : (
        <div className="timeline__tracks">
          <div className="timeline__track timeline__ruler-row">
            <span className="timeline__label timeline__ruler-label">
              {loopRange ? (
                <>
                  <span className="timeline__loop-readout">
                    {tr('timeline.loopReadout', { start: ((loopRange.start / count) * timeline.seconds).toFixed(2), end: (((loopRange.end + 1) / count) * timeline.seconds).toFixed(2) })}
                  </span>
                  <Button variant="ghost" tone="muted" size="icon-sm" aria-label={tr('timeline.loopClear')} onClick={onLoopClear}>
                    <X />
                  </Button>
                </>
              ) : null}
            </span>
            <div className="timeline__ruler" aria-hidden onPointerDown={scrubRuler} onPointerMove={scrubRuler}>
              {loopRange ? (
                <span
                  className="timeline__ruler-range"
                  // eslint-disable-next-line atom63/no-inline-style -- runtime loop range as custom properties
                  style={{ '--at': `${(loopRange.start / count) * 100}%`, '--size': `${((loopRange.end + 1 - loopRange.start) / count) * 100}%` } as CSSProperties}
                />
              ) : null}
              {rulerTicks(timeline.seconds).map((tick) => (
                <span key={tick.at} className="timeline__tick" data-major={tick.label ? true : undefined} data-last={tick.at === 1 || undefined}
                  // eslint-disable-next-line atom63/no-inline-style -- runtime tick position as a custom property
                  style={{ '--at': `${tick.at * 100}%` } as CSSProperties}
                >
                  {tick.label ? <span className="timeline__tick-label">{tick.label}</span> : null}
                </span>
              ))}
              {/* eslint-disable-next-line atom63/no-inline-style -- runtime playhead position as a custom property */}
              <span className="timeline__head" style={playheadStyle} />
            </div>
            <span className="timeline__ruler-end" aria-hidden />
          </div>
          {still ? (
            <div className="timeline__track" data-seed data-static>
              <span className="timeline__label">
                <span className="timeline__label-spacer" aria-hidden />
                <span>{still.label}</span>
              </span>
              <div className="timeline__lane timeline__lane--static" onClick={seekFromLane}>
                <span className="timeline__static">{still.value}</span>
                {/* eslint-disable-next-line atom63/no-inline-style -- runtime playhead position as a custom property */}
                <span className="timeline__head" style={playheadStyle} aria-hidden />
              </div>
              <Button variant="ghost" tone="muted" size="icon-xs" aria-label={still.animateLabel} onClick={still.onAnimate}>
                <Plus aria-hidden />
              </Button>
            </div>
          ) : null}
          {rows.map((row) => {
            const { track, of, value, format, keyLabels } = row
            const label = nameOf(row)
            const hasKey = track.keys.some((key) => Math.abs(key.t - snapTime(timeline, t)) < 1e-6)
            return (
              <div key={track.target} className="timeline__track" data-seed={keyLabels || undefined} data-muted={track.muted || undefined}>
                <span className="timeline__label">
                  <Button
                    variant="ghost"
                    tone="muted"
                    size="icon-xs"
                    aria-pressed={Boolean(track.muted)}
                    aria-label={tr(track.muted ? 'timeline.unmute' : 'timeline.mute', { label })}
                    onClick={() => onChange(setTrackMuted(timeline, track.target, !track.muted))}
                  >
                    {track.muted ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
                  </Button>
                  {of ? <span>{of}</span> : null}
                  <span data-kept={of ? true : undefined}>{row.label}</span>
                  <Button variant="ghost" tone="muted" size="icon-sm" className="timeline__remove" aria-label={tr('timeline.removeTrack', { label })} onClick={() => onChange(removeTrack(timeline, track.target))}>
                    <X />
                  </Button>
                </span>
                <div className="timeline__lane" onClick={seekFromLane}>
                  {sortedKeys(track).map((key, index) => {
                    const isSelected = selected?.target === track.target && Math.abs(selected.t - key.t) < 1e-6
                    const dragging = drag?.target === track.target && drag.from === key.t
                    const at = dragging ? drag.to : key.t
                    return (
                      // eslint-disable-next-line atom63/no-raw-control -- keyframe: a drawn timeline mark the DS has no component for
                      <button
                        // By position, so a key keeps its focus (and pointer) while it moves.
                        key={index}
                        type="button"
                        className="timeline__key"
                        data-dragging={dragging || undefined}
                        // eslint-disable-next-line atom63/no-inline-style -- runtime key position as a custom property
                        style={{ '--at': `${at * 100}%` } as CSSProperties}
                        aria-pressed={isSelected}
                        aria-label={tr('timeline.keyAt', { label, time: (at * timeline.seconds).toFixed(2), value: format(key.value) })}
                        aria-keyshortcuts="ArrowLeft ArrowRight"
                        onPointerDown={(event) => startDrag(event, track.target, key.t)}
                        onPointerMove={moveDrag}
                        onPointerUp={endDrag}
                        onPointerCancel={endDrag}
                        onKeyDown={(event) => nudgeKey(event, track.target, key.t)}
                        onClick={() => {
                          if (justDragged.current) {
                            justDragged.current = false
                            return
                          }
                          selectKey(track.target, key.t)
                        }}
                      >
                        {keyLabels ? <span className="timeline__key-label">{String(key.value)}</span> : null}
                      </button>
                    )
                  })}
                  {/* eslint-disable-next-line atom63/no-inline-style -- runtime playhead position as a custom property */}
                  <span className="timeline__head" style={playheadStyle} aria-hidden />
                </div>
                <KeyButton
                  label={label}
                  state={hasKey ? 'keyed' : 'animated'}
                  onClick={() => (hasKey ? onChange(removeKey(timeline, track.target, snapTime(timeline, t))) : value !== undefined && onChange(setKey(timeline, track.target, t, value)))}
                />
              </div>
            )
          })}
        </div>
      )}

      {children}

      {selectedRow && selectedKey ? (
        <div className="timeline__inspector">
          <span>
            {nameOf(selectedRow)} @ {(selectedKey.t * timeline.seconds).toFixed(2)} s = <strong>{selectedRow.format(selectedKey.value)}</strong>
          </span>
          <Button variant="ghost" tone="muted" size="icon-sm"
            aria-label={tr('timeline.deleteKey')}
            onClick={() => {
              onChange(removeKey(timeline, selectedRow.track.target, selectedKey.t))
              onSelect(undefined)
            }}
          >
            <Trash2 />
          </Button>
        </div>
      ) : null}
    </section>
  )
}
