import { Button } from '@atom63/ui-react'
import { Diamond } from 'lucide-react'
import { useI18n } from '../i18n/context'

export type KeyState = 'none' | 'animated' | 'keyed'

interface KeyButtonProps {
  label: string
  state: KeyState
  onClick: () => void
}

/**
 * The keyframe diamond beside an animatable control: hollow and faint when the control is
 * static, hollow when it is animated but has no key at the playhead, filled when it has one.
 * Pressing it keys the current value at the playhead.
 */
export function KeyButton({ label, state, onClick }: KeyButtonProps) {
  const { t } = useI18n()
  return (
    <Button
      type="button"
      variant="ghost"
      tone="muted"
      size="icon-xs"
      className="key-button"
      data-state={state}
      aria-pressed={state === 'keyed'}
      aria-label={state === 'none' ? t('key.animate', { label }) : t('key.keyframe', { label })}
      onClick={onClick}
    >
      <Diamond aria-hidden fill={state === 'keyed' ? 'currentColor' : 'none'} />
    </Button>
  )
}
