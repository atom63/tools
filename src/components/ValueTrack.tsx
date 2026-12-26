import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { useI18n } from '../i18n/context'
import { onStep, sum } from '../lib/sum'

export interface ValueTrackProps {
  id: string
  /** What the value is, for assistive tech. */
  name: string
  /** What the value does, for assistive tech; `label` shows it on hover. */
  description?: string
  /** The name as it is shown; a number among others may go by a letter. */
  label?: ReactNode
  value: number
  min: number
  max: number
  step: number
  onChange: (value: number) => void
  format?: (value: number) => string
  /** Where a double click puts it back; a mark shows it once the value has moved. */
  home?: number
  /** The range says nothing (a type size, a position): no fill, and dragging sideways counts `pace` per px. */
  open?: boolean
  pace?: number
  disabled?: boolean
  /** A small control after the label, such as the keyframe button. */
  action?: ReactNode
}

/** Screen px a press may move and still be a click. */
const SLOP = 3
/** Alt slows the hand to a tenth; Shift takes ten steps at a time. */
const FINE = 0.1
const COARSE = 10
const MARKS = [40, 50, 60, 70]

const plain = (value: number) => String(Number(value.toFixed(3)))

/**
 * A number as a track the whole row wide: drag it or click along it, type in its number (sums too), step it with the
 * arrows, double-click to put it back.
 */
export function ValueTrack({ id, name, description, label, value, min, max, step, onChange, format = plain, home, open, pace = step, disabled, action }: ValueTrackProps) {
  const { t } = useI18n()
  const slider = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const drag = useRef<{ x: number; from: number; raw: number; moved: boolean; number: boolean } | undefined>(undefined)
  const [held, setHeld] = useState(false)
  const [typing, setTyping] = useState<string>()
  const share = (at: number) => `${((Math.min(max, Math.max(min, at)) - min) / (max - min || 1)) * 100}%`
  const changed = home !== undefined && Math.abs(home - value) > step / 1000

  function set(next: number, by = step) {
    const stepped = onStep(next, min, max, by)
    if (stepped !== value) onChange(stepped)
  }
  /** The track in the row: all of it, or on a phone a line under the words. */
  const trackBox = (row: Element) => (slider.current ?? row).getBoundingClientRect()
  /** The value under the pointer. */
  function under(event: { clientX: number; currentTarget: Element }) {
    const box = trackBox(event.currentTarget)
    return min + ((event.clientX - box.left) / box.width) * (max - min)
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    // The number is part of the track until it is being typed in: a drag may start on it, a click goes to typing.
    const number = event.target === input.current
    if (disabled || event.button !== 0 || (event.target as Element).closest('button') || (number && document.activeElement === input.current)) return
    drag.current = { x: event.clientX, from: event.clientX, raw: value, moved: false, number }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const now = drag.current
    if (!now) return
    if (!now.moved) {
      if (Math.abs(event.clientX - now.from) < SLOP) return
      now.moved = true
      if (!open) now.raw = under(event)
      now.x = event.clientX
      setHeld(true)
      // A number being typed is taken before the hand moves on.
      if (document.activeElement === input.current) input.current?.blur()
    }
    const { width } = trackBox(event.currentTarget)
    now.raw += (event.clientX - now.x) * (open ? pace : (max - min) / width) * (event.altKey ? FINE : open && event.shiftKey ? COARSE : 1)
    now.x = event.clientX
    set(now.raw, event.shiftKey && !open ? step * COARSE : step)
  }
  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    const now = drag.current
    drag.current = undefined
    setHeld(false)
    if (!now || event.type === 'pointercancel') return
    if (now.moved) return
    if (open || now.number) input.current?.focus()
    // A tap on the words above the track asks for no value.
    else if (event.clientY >= trackBox(event.currentTarget).top) {
      set(under(event))
      slider.current?.focus({ focusVisible: false } as FocusOptions)
    }
  }

  function stepBy(event: KeyboardEvent, from = value) {
    const by = step * (event.shiftKey ? COARSE : 1)
    const next = { ArrowUp: from + by, ArrowDown: from - by, PageUp: from + step * COARSE, PageDown: from - step * COARSE }[event.key]
    if (next === undefined) return false
    event.preventDefault()
    set(next)
    return true
  }
  function onSliderKey(event: KeyboardEvent) {
    if (disabled || event.metaKey || event.ctrlKey || stepBy(event)) return
    const by = step * (event.shiftKey ? COARSE : 1)
    const next = { ArrowRight: value + by, ArrowLeft: value - by, Home: min, End: max }[event.key]
    if (next !== undefined) {
      event.preventDefault()
      set(next)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      input.current?.focus()
    } else if (/^[\d.+*/(-]$/.test(event.key)) input.current?.focus()
  }

  /** What was typed becomes the value; what is no number is forgotten. */
  function take() {
    const next = typing === undefined ? undefined : sum(typing, value)
    setTyping(undefined)
    if (next === undefined) return value
    // A track keeps to its steps; an open number takes what is typed, whole where its steps are.
    const kept = onStep(next, min, max, !open ? step : Number.isInteger(step) ? 1 : 0.0001)
    if (kept !== value) onChange(kept)
    return kept
  }
  function onInputKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter' || event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Enter') take()
      else setTyping(undefined)
      if (open) requestAnimationFrame(() => input.current?.select())
      else slider.current?.focus()
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      stepBy(event, take())
    }
  }

  return (
    <div
      className="value-track"
      data-open={open || undefined}
      data-held={held || undefined}
      data-changed={changed || undefined}
      data-disabled={disabled || undefined}
      // eslint-disable-next-line atom63/no-inline-style -- where the value and its default are, as custom properties
      style={{ '--at': share(value), '--home': home === undefined ? undefined : share(home) } as CSSProperties}
      onPointerDown={onPointerDown}
      onMouseDown={(event) => {
        if (event.target === input.current && document.activeElement !== input.current) event.preventDefault()
      }}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={(event) => {
        if (home !== undefined && !(event.target as Element).closest('input, button')) set(home)
      }}
    >
      {open ? null : (
        <div ref={slider} id={id} className="value-track__slider" role="slider" tabIndex={disabled ? -1 : 0} aria-label={name} aria-description={description} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} aria-valuetext={format(value)} aria-disabled={disabled || undefined} onKeyDown={onSliderKey}>
          <span className="value-track__fill" />
          {MARKS.map((at) => (
            // eslint-disable-next-line atom63/no-inline-style -- where the mark is, as a custom property
            <span key={at} className="value-track__mark" style={{ '--mark': `${at}%` } as CSSProperties} />
          ))}
          <span className="value-track__grip" />
          {changed ? <span className="value-track__home" /> : null}
        </div>
      )}
      {label ? <span className="control-row__label">{label}</span> : null}
      {action}
      {/* eslint-disable-next-line atom63/no-raw-control -- the number is written on the track itself; the DS fields draw a box of their own */}
      <input
        ref={input}
        id={open ? id : `${id}-number`}
        className="value-track__number"
        type="text"
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        // The track is the row's one stop; its number is an Enter or a digit away.
        tabIndex={open ? 0 : -1}
        aria-label={open ? name : t('control.type', { label: name })}
        value={typing ?? format(value)}
        onChange={(event) => setTyping(event.currentTarget.value)}
        onFocus={(event) => event.currentTarget.select()}
        onBlur={take}
        onKeyDown={onInputKey}
      />
    </div>
  )
}
