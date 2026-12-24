import { Button } from '@atom63/ui-react'
import { RotateCcw } from 'lucide-react'
import type { ReactElement, ReactNode } from 'react'

import { Hint } from '../components/Hint'
import { ValueTrack } from '../components/ValueTrack'
import { useCompact } from '../hooks/useCompact'

/* The rows the layout editor's panels are made of. */

export function Action({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: ReactElement }) {
  const compact = useCompact()
  return (
    <Hint label={label}>
      <Button variant="ghost" tone="muted" size={compact ? 'icon-sm' : 'icon-xs'} aria-label={label} disabled={disabled} onClick={onClick}>
        {children}
      </Button>
    </Hint>
  )
}

/** Puts a group back; there only while something in it has moved. */
export function Reset({ label, shown, onClick }: { label: string; shown: boolean; onClick: () => void }) {
  return shown ? (
    <Action label={label} onClick={onClick}>
      <RotateCcw aria-hidden />
    </Action>
  ) : null
}

/** A group of rows, named by `title`. */
export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="parameter-panel" aria-label={title}>
      <div className="parameter-panel__header">
        <h2>{title}</h2>
        <span className="parameter-panel__actions">{action}</span>
      </div>
      <div className="parameter-list">{children}</div>
    </section>
  )
}

interface NumberProps {
  id: string
  /** Names the field for assistive tech, and the row when it holds one field. */
  label: string
  value: number
  range: readonly [number, number]
  step?: number
  /** What a px of dragging adds. */
  pace?: number
  home?: number
  onChange: (value: number) => void
}

/** A number among others on a row, by the letter it goes by there. */
export function NumberInput({ letter, range: [min, max], step = 1, label, ...props }: NumberProps & { letter?: string }) {
  return (
    <span className="control-row__number">
      <ValueTrack open name={label} label={letter} min={min} max={max} step={step} {...props} />
    </span>
  )
}

/** A number no range says anything about: dragged sideways or typed. */
export function NumberRow({ range: [min, max], step = 1, label, ...props }: NumberProps) {
  return (
    <div className="control-row control-row--track">
      <ValueTrack open name={label} label={label} min={min} max={max} step={step} {...props} />
    </div>
  )
}

