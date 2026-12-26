import { Button } from '@atom63/ui-react'
import { useRef } from 'react'

interface HoldButtonProps {
  label: string
  /** True while it is held, by the pointer or by the space bar or Enter. */
  onHold: (held: boolean) => void
}

/** A button that does its thing for as long as it is pressed. */
export function HoldButton({ label, onHold }: HoldButtonProps) {
  const held = useRef(false)
  const set = (next: boolean) => {
    if (held.current === next) return
    held.current = next
    onHold(next)
  }
  const end = () => set(false)
  return (
    <Button
      variant="ghost"
      tone="muted"
      size="xs"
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
      {label}
    </Button>
  )
}
