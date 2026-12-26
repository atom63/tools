import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import { MOTION } from '../motion/tokens'

interface RowDragOptions {
  /** What scrolls when a row is held at its top or bottom. */
  list: RefObject<HTMLElement | null>
  /** The rows as they are listed, top to bottom. */
  ids: string[]
  /** The row is over this place now. */
  onOver: (id: string, place: number) => void
  /** It was let go of there; at its own place when the browser took the finger away. */
  onDrop: (id: string, place: number) => void
}

interface Drag {
  id: string
  /** The rows as they were when it was picked up: they make room by moving, not by changing places. */
  ids: string[]
  from: number
  place: number
  by: number
  step: number
}

/** Screen px from an end of the list where it starts to scroll, and how far it goes in a frame. */
const EDGE = { room: 36, step: 6 }

/** Rows of one height that a finger on their grip puts in another order. The one held follows it, and the others make room. */
export function useRowDrag({ list, ids, onOver, onDrop }: RowDragOptions) {
  const [drag, setDrag] = useState<Drag>()
  /** `most`: how far the list scrolls at rest; the row that is held would make it longer. */
  const held = useRef<{ drag: Drag; y: number; scroll: number; most: number; pointer: number; at: number } | undefined>(undefined)
  /** The row that was let go of and how far it still is from its place. */
  const landed = useRef<{ id: string; off: number } | undefined>(undefined)
  const act = useRef({ onOver, onDrop })
  useEffect(() => {
    act.current = { onOver, onDrop }
  })

  // The list may close under the finger: the row goes back.
  useEffect(
    () => () => {
      const now = held.current
      held.current = undefined
      if (now) act.current.onDrop(now.drag.id, now.drag.from)
    },
    [],
  )

  const rows = () => [...(list.current?.querySelectorAll<HTMLElement>('[data-row]') ?? [])]

  function follow() {
    const now = held.current
    const node = list.current
    if (!now || !node) return
    const { drag } = now
    const by = now.at - now.y + node.scrollTop - now.scroll
    const place = Math.min(drag.ids.length - 1, Math.max(0, drag.from + Math.round(by / drag.step)))
    if (place !== drag.place) act.current.onOver(drag.id, place)
    now.drag = { ...drag, by, place }
    setDrag(now.drag)
  }

  const dragging = drag !== undefined
  useEffect(() => {
    if (!dragging) return
    let frame = requestAnimationFrame(function scroll() {
      const node = list.current
      const now = held.current
      if (node && now) {
        const { top, bottom } = node.getBoundingClientRect()
        const before = node.scrollTop
        if (now.at < top + EDGE.room) node.scrollTop -= EDGE.step
        else if (now.at > bottom - EDGE.room) node.scrollTop = Math.min(now.most, node.scrollTop + EDGE.step)
        if (node.scrollTop !== before) follow()
      }
      frame = requestAnimationFrame(scroll)
    })
    return () => cancelAnimationFrame(frame)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- it reads the drag from its ref
  }, [dragging])

  // Once the rows have their new order, the one let go of eases the rest of its way.
  useLayoutEffect(() => {
    const last = landed.current
    landed.current = undefined
    if (!last || drag) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    rows()
      .find((row) => row.dataset.row === last.id)
      ?.animate([{ transform: `translateY(${last.off}px)` }, { transform: 'none' }], { duration: MOTION.ui.fast * 1000, easing: MOTION.ui.ease.css })
  })

  function end(event: ReactPointerEvent, kept: boolean) {
    const now = held.current
    if (now?.pointer !== event.pointerId) return
    held.current = undefined
    const { id, from, place, by, step } = now.drag
    landed.current = { id, off: by - ((kept ? place : from) - from) * step }
    setDrag(undefined)
    act.current.onDrop(id, kept ? place : from)
  }

  return {
    /** The row that is held. */
    held: drag?.id,
    /** The rows in the order they are drawn in. */
    ids: drag?.ids ?? ids,
    /** Screen px a row is away from where the list has it. */
    offset(id: string) {
      if (!drag) return 0
      if (id === drag.id) return drag.by
      const at = drag.ids.indexOf(id)
      if (at > drag.from && at <= drag.place) return -drag.step
      return at < drag.from && at >= drag.place ? drag.step : 0
    },
    grip: (id: string) => ({
      onPointerDown(event: ReactPointerEvent<HTMLElement>) {
        const node = list.current
        if (held.current || event.button !== 0 || !node) return
        const from = ids.indexOf(id)
        const tops = rows().map((row) => row.offsetTop)
        event.currentTarget.setPointerCapture(event.pointerId)
        const start = { id, ids, from, place: from, by: 0, step: tops.length > 1 ? tops[1] - tops[0] : 1 }
        held.current = { drag: start, y: event.clientY, scroll: node.scrollTop, most: node.scrollHeight - node.clientHeight, pointer: event.pointerId, at: event.clientY }
        setDrag(start)
      },
      onPointerMove(event: ReactPointerEvent) {
        if (held.current?.pointer !== event.pointerId) return
        held.current.at = event.clientY
        follow()
      },
      onPointerUp: (event: ReactPointerEvent) => end(event, true),
      onPointerCancel: (event: ReactPointerEvent) => end(event, false),
    }),
  }
}
