import { ToggleGroup, ToggleGroupItem } from '@atom63/ui-react'
import { Check, X } from 'lucide-react'
import { useI18n } from '../i18n/context'
import { VERDICT_REASONS, type Verdict, type VerdictReason } from '../workspace/verdict'
import { Hint } from './Hint'

interface VerdictProps {
  name: string
  verdict?: Verdict
  onChange: (verdict?: Verdict) => void
}

/** Yes or no to one version. Pressing the answer again takes it back. */
export function VerdictChoice({ name, verdict, onChange }: VerdictProps) {
  const { t } = useI18n()
  return (
    <ToggleGroup variant="ghost" size="sm" className="verdict" aria-label={t('verdict.label', { name })} value={verdict ? [verdict.verdict] : []} onValueChange={([next]) => onChange(next === 'yes' || next === 'no' ? { verdict: next } : undefined)}>
      <Hint label={t('verdict.yes')}>
        <ToggleGroupItem value="yes" aria-label={t('verdict.yes')}>
          <Check aria-hidden />
        </ToggleGroupItem>
      </Hint>
      <Hint label={t('verdict.no')}>
        <ToggleGroupItem value="no" aria-label={t('verdict.no')}>
          <X aria-hidden />
        </ToggleGroupItem>
      </Hint>
    </ToggleGroup>
  )
}

/** What a "no" is about. */
export function VerdictReasons({ name, verdict, onChange }: VerdictProps) {
  const { t } = useI18n()
  if (verdict?.verdict !== 'no') return null
  return (
    <ToggleGroup multiple variant="pills" size="sm" className="verdict__reasons" aria-label={t('verdict.reasons', { name })} value={verdict.reasons ?? []} onValueChange={(reasons) => onChange({ verdict: 'no', reasons: reasons as VerdictReason[] })}>
      {VERDICT_REASONS.map((reason) => (
        <ToggleGroupItem key={reason} value={reason}>
          {t(`verdict.reason.${reason}`)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
