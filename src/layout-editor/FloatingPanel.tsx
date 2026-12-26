import { useRef, useState, type CSSProperties, type ReactNode } from 'react'

/** A panel over the canvas, at its end side until it is dragged by its bar; it never leaves what it stands in. */
export function FloatingPanel({ label, children }: { label: string; children: ReactNode }) {
  const panel = useRef<HTMLElement>(null)
  /** From where it stands by itself. */
  const [by, setBy] = useState({ x: 0, y: 0 })
  const drag = useRef<{ x: number; y: number; least: { x: number; y: number }; most: { x: number; y: number } }>(undefined)
  return (
    <section
      ref={panel}
      className="floating-panel"
      aria-label={label}
      // eslint-disable-next-line atom63/no-inline-style -- how far it was dragged, as custom properties
      style={{ '--by-x': `${by.x}px`, '--by-y': `${by.y}px` } as CSSProperties}
      onPointerDown={(event) => {
        const target = event.target as Element
        if (event.button !== 0 || !target.closest('.inspector-bar') || target.closest('button')) return
        const own = panel.current!.getBoundingClientRect()
        const room = panel.current!.offsetParent!.getBoundingClientRect()
        drag.current = {
          x: event.clientX - by.x,
          y: event.clientY - by.y,
          least: { x: by.x + room.left - own.left, y: by.y + room.top - own.top },
          most: { x: by.x + room.right - own.right, y: by.y + room.bottom - own.bottom },
        }
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        const held = drag.current
        if (!held) return
        const within = (value: number, axis: 'x' | 'y') => Math.max(held.least[axis], Math.min(held.most[axis], value))
        setBy({ x: within(event.clientX - held.x, 'x'), y: within(event.clientY - held.y, 'y') })
      }}
      onPointerUp={() => {
        drag.current = undefined
      }}
      onPointerCancel={() => {
        drag.current = undefined
      }}
    >
      {children}
    </section>
  )
}
