import { ToggleGroup, ToggleGroupItem } from '@atom63/ui-react'
import { Check, X } from 'lucide-react'
import { useI18n } from '../i18n/context'
import { VERDICT_REASONS, type Verdict, type VerdictReason } from '../workspace/verdict'

/** Yes or no to one version, and what a "no" is about. Pressing the answer again takes it back. */
export function VerdictBar({ name, verdict, onChange }: { name: string; verdict?: Verdict; onChange: (verdict?: Verdict) => void }) {
  const { t } = useI18n()
  return (
    <div className="verdict">
      <ToggleGroup variant="ghost" size="sm" aria-label={t('verdict.label', { name })} value={verdict ? [verdict.verdict] : []} onValueChange={([next]) => onChange(next === 'yes' || next === 'no' ? { verdict: next } : undefined)}>
        <ToggleGroupItem value="yes">
          <Check aria-hidden />
          {t('verdict.yes')}
        </ToggleGroupItem>
        <ToggleGroupItem value="no">
          <X aria-hidden />
          {t('verdict.no')}
        </ToggleGroupItem>
      </ToggleGroup>
      {verdict?.verdict === 'no' ? (
        <ToggleGroup multiple variant="pills" size="sm" className="verdict__reasons" aria-label={t('verdict.reasons', { name })} value={verdict.reasons ?? []} onValueChange={(reasons) => onChange({ verdict: 'no', reasons: reasons as VerdictReason[] })}>
          {VERDICT_REASONS.map((reason) => (
            <ToggleGroupItem key={reason} value={reason}>
              {t(`verdict.reason.${reason}`)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      ) : null}
    </div>
  )
}
