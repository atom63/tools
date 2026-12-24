import { useState, type KeyboardEvent, type PointerEvent } from 'react'
import { useI18n } from '../i18n/context'
import { ALIGNS, type Align } from '../page/types'

export interface Stand {
  align: Align
  anchor: Align
}

interface AlignPadProps {
  value: Stand
  /** Shows a place while the hand is on it; `undefined` gives it up. */
  onDraft: (stand?: Stand) => void
  onChange: (stand: Stand) => void
}

/** Where the element's ink stands in its frame, as nine points: press one, or drag over them to see each. */
export function AlignPad({ value, onDraft, onChange }: AlignPadProps) {
  const { t } = useI18n()
  const [held, setHeld] = useState<Stand>()
  const now = held ?? value
  const at = { x: ALIGNS.indexOf(value.align), y: ALIGNS.indexOf(value.anchor) }
  const name = ({ align, anchor }: Stand) => `${t(`page.align.${align}`)}, ${t(`page.anchor.${anchor}`)}`

  function under(event: PointerEvent<HTMLDivElement>): Stand {
    const box = event.currentTarget.getBoundingClientRect()
    const third = (from: number, size: number) => ALIGNS[Math.min(2, Math.max(0, Math.floor((from / size) * 3)))]
    return { align: third(event.clientX - box.left, box.width), anchor: third(event.clientY - box.top, box.height) }
  }
  function show(stand: Stand) {
    setHeld(stand)
    onDraft(stand)
  }
  function finish(keep: boolean) {
    setHeld(undefined)
    if (!held) return
    onDraft(undefined)
    if (keep && (held.align !== value.align || held.anchor !== value.anchor)) onChange(held)
  }
  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape' && held) {
      event.stopPropagation()
      finish(false)
      return
    }
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
    if (!by || event.metaKey || event.ctrlKey) return
    event.preventDefault()
    const move = (index: number, step: number) => ALIGNS[Math.min(2, Math.max(0, index + step))]
    onChange({ align: move(at.x, by[0]), anchor: move(at.y, by[1]) })
  }

  return (
    <div
      className="align-pad"
      role="radiogroup"
      tabIndex={0}
      aria-label={t('page.alignment')}
      aria-activedescendant={`layout-stand-${now.align}-${now.anchor}`}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        show(under(event))
      }}
      onPointerMove={(event) => {
        const stand = under(event)
        if (held && (stand.align !== held.align || stand.anchor !== held.anchor)) show(stand)
      }}
      onPointerUp={() => finish(true)}
      onPointerCancel={() => finish(false)}
      onKeyDown={onKeyDown}
    >
      {ALIGNS.flatMap((anchor) =>
        ALIGNS.map((align) => (
          <span key={`${align}-${anchor}`} id={`layout-stand-${align}-${anchor}`} className="align-pad__point" role="radio" aria-checked={align === now.align && anchor === now.anchor} aria-label={name({ align, anchor })} title={name({ align, anchor })} />
        )),
      )}
    </div>
  )
}
