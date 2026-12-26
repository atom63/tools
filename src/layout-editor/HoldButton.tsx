import { Button } from '@atom63/ui-react'
import { useRef, type ReactNode } from 'react'
import { Hint } from '../components/Hint'

interface HoldButtonProps {
  label: string
  /** Its picture; the label names it. */
  children: ReactNode
  /** True while it is held, by the pointer or by the space bar or Enter. */
  onHold: (held: boolean) => void
}

/** A button that does its thing for as long as it is pressed. */
export function HoldButton({ label, children, onHold }: HoldButtonProps) {
  const held = useRef(false)
  const set = (next: boolean) => {
    if (held.current === next) return
    held.current = next
    onHold(next)
  }
  const end = () => set(false)
  return (
    <Hint label={label}>
      <Button
        variant="ghost"
        tone="muted"
        size="icon-sm"
        aria-label={label}
        onPointerDown={() => set(true)}
        onPointerUp={end}
        onPointerLeave={end}
        onPointerCancel={end}
        onKeyDown={({ key }) => {
          if (key === ' ' || key === 'Enter') set(true)
        }}
        onKeyUp={end}
        onBlur={end}
      >
        {children}
      </Button>
    </Hint>
  )
}
