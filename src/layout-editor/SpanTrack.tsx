import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { useI18n } from '../i18n/context'

type Span = [number, number]

interface SpanTrackProps {
  id: 'columns' | 'rows'
  value: Span
  count: number
  /** Shows a span while the hand is on it; `undefined` gives it up. */
  onDraft: (span?: Span) => void
  onChange: (span: Span) => void
}

/** Screen px beside an end of the span that take that end. */
const REACH = 8

/** The columns or rows a frame stands on, as a band across all of them: drag an end, or the band itself. */
export function SpanTrack({ id, value, count, onDraft, onChange }: SpanTrackProps) {
  const { t } = useI18n()
  const [typing, setTyping] = useState<string>()
  const drag = useRef<{ part: 'from' | 'to' | 'both'; at: number; was: Span; start: Span; next: Span } | undefined>(undefined)
  const [from, to] = value
  const label = t(`page.${id}.span`)

  /** `start` with its part moved by whole cells. */
  function moved(part: 'from' | 'to' | 'both', [a, b]: Span, by: number): Span {
    if (part === 'from') return [Math.min(b, Math.max(1, a + by)), b]
    if (part === 'to') return [a, Math.max(a, Math.min(count, b + by))]
    const kept = Math.max(1 - a, Math.min(count - b, by))
    return [a + kept, b + kept]
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || (event.target as Element).closest('input')) return
    const box = event.currentTarget.getBoundingClientRect()
    const cell = box.width / count
    const x = event.clientX - box.left
    const [left, right] = [(from - 1) * cell, to * cell]
    const reach = Math.min(REACH, (right - left) / 3)
    const part = x < left + reach ? 'from' : x > right - reach ? 'to' : 'both'
    drag.current = { part, at: event.clientX, was: value, start: value, next: value }
    // Outside the band its nearer end comes to the hand.
    if (x < left - reach || x > right + reach) {
      const cellAt = Math.min(count, Math.max(1, Math.floor(x / cell) + 1))
      drag.current.next = drag.current.start = part === 'from' ? [cellAt, to] : [from, cellAt]
      onDraft(drag.current.next)
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const now = drag.current
    if (!now) return
    const cell = event.currentTarget.getBoundingClientRect().width / count
    now.next = moved(now.part, now.start, Math.round((event.clientX - now.at) / cell))
    onDraft(now.next)
  }
  function finish(keep: boolean) {
    const now = drag.current
    drag.current = undefined
    if (!now) return
    onDraft(undefined)
    if (keep && (now.next[0] !== now.was[0] || now.next[1] !== now.was[1])) onChange(now.next)
  }

  function onKeyDown(event: KeyboardEvent, part: 'from' | 'to') {
    const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, Home: -count, End: count }[event.key]
    if (!by || event.metaKey || event.ctrlKey) return
    event.preventDefault()
    onChange(moved(event.shiftKey ? 'both' : part, value, by))
  }

  /** `2-7`, or one cell. */
  function take() {
    const cells = typing?.match(/\d+/g)?.map((cell) => Math.min(count, Math.max(1, Number(cell))))
    setTyping(undefined)
    if (!cells?.length) return
    const [a, b = a] = cells
    const next: Span = [Math.min(a, b), Math.max(a, b)]
    if (next[0] !== from || next[1] !== to) onChange(next)
  }

  return (
    <div
      className="span-track"
      // eslint-disable-next-line atom63/no-inline-style -- where the band is, as custom properties
      style={{ '--from': `${((from - 1) / count) * 100}%`, '--to': `${(to / count) * 100}%`, '--cell': `${100 / count}%` } as CSSProperties}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => finish(true)}
      onPointerCancel={() => finish(false)}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !drag.current) return
        event.stopPropagation()
        finish(false)
      }}
    >
      <span className="span-track__band" />
      {(['from', 'to'] as const).map((part) => (
        <div
          key={part}
          id={`layout-${id}-${part}`}
          className="span-track__end"
          data-part={part}
          role="slider"
          tabIndex={0}
          aria-label={t(`page.${id}.${part}`)}
          aria-valuemin={part === 'from' ? 1 : from}
          aria-valuemax={part === 'from' ? to : count}
          aria-valuenow={part === 'from' ? from : to}
          onKeyDown={(event) => onKeyDown(event, part)}
        />
      ))}
      <span className="control-row__label">{label}</span>
      {/* eslint-disable-next-line atom63/no-raw-control -- written on the track itself; the DS fields draw a box of their own */}
      <input
        className="value-track__number"
        type="text"
        autoComplete="off"
        tabIndex={-1}
        aria-label={t('control.type', { label })}
        value={typing ?? (from === to ? String(from) : `${from}–${to}`)}
        onChange={(event) => setTyping(event.currentTarget.value)}
        onFocus={(event) => event.currentTarget.select()}
        onBlur={take}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== 'Escape') return
          event.stopPropagation()
          if (event.key === 'Escape') setTyping(undefined)
          else take()
          event.currentTarget.select()
        }}
      />
    </div>
  )
}
