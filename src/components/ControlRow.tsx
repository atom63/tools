import { Label } from '@atom63/ui-react'
import type { ReactNode } from 'react'
import { Hint } from './Hint'

interface ControlRowProps {
  label: ReactNode
  /** The control the label names. */
  labelFor?: string
  /** What the setting does, as a tooltip on its label. */
  hint?: ReactNode
  /** A small control after the label, such as the keyframe button. */
  action?: ReactNode
  /** The control stands under its label. */
  stacked?: boolean
  className?: string
  children: ReactNode
}

/** One setting on a line of a group: its label at the start, its control at the end. Rows that follow each other share one block. */
export function ControlRow({ label, labelFor, hint, action, stacked, className, children }: ControlRowProps) {
  return (
    <div className={['control-row', className].filter(Boolean).join(' ')} data-stacked={stacked || undefined}>
      <RowLabel label={label} labelFor={labelFor} hint={hint} />
      {action}
      {children}
    </div>
  )
}

function RowLabel({ label, labelFor, hint }: Pick<ControlRowProps, 'label' | 'labelFor' | 'hint'>) {
  const title = !hint && typeof label === 'string' ? label : undefined
  const quiet = labelFor ? (
    <Label className="control-row__label" htmlFor={labelFor} title={title}>
      {label}
    </Label>
  ) : (
    <span className="control-row__label" title={title}>
      {label}
    </span>
  )
  return hint ? <Hint label={hint}>{quiet}</Hint> : quiet
}
