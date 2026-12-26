import { Button } from '@atom63/ui-react'
import { Diamond } from 'lucide-react'
import { useCompact } from '../hooks/useCompact'
import { useI18n } from '../i18n/context'
import type { KeyState } from '../tools/timeline'

interface KeyButtonProps {
  label: string
  state: KeyState
  onClick: () => void
}

/**
 * The keyframe diamond beside an animatable control: hollow and faint when the control is
 * static, hollow when it is animated but has no key at the playhead, filled when it has one.
 * Pressing it keys the current value at the playhead, and pressing it again takes that key off.
 * A phone has no playhead to key at: there it only marks what moves, and pressing it is for standing still again.
 */
export function KeyButton({ label, state, onClick }: KeyButtonProps) {
  const { t } = useI18n()
  const compact = useCompact()
  if (compact && state === 'none') return null
  return (
    <Button
      type="button"
      variant="ghost"
      tone="muted"
      size="icon-xs"
      className="key-button"
      data-state={state}
      aria-pressed={state === 'keyed'}
      aria-label={t(compact ? 'key.still' : state === 'none' ? 'key.animate' : state === 'keyed' ? 'key.remove' : 'key.keyframe', { label })}
      onClick={onClick}
    >
      <Diamond aria-hidden fill={state === 'keyed' || compact ? 'currentColor' : 'none'} />
    </Button>
  )
}
