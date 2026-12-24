import { Button, NumberField } from '@atom63/ui-react'
import { Dices } from 'lucide-react'
import { useI18n } from '../i18n/context'

interface SeedBarProps {
  seed: number
  onSeedChange: (seed: number) => void
}

/** Seeds are ids, not quantities: no digit grouping. */
const SEED_FORMAT: Intl.NumberFormatOptions = { useGrouping: false, maximumFractionDigits: 0 }

/**
 * The seed: one number, stepped or typed, and 换一个 (shuffle). Keying it belongs to the timeline.
 */
export function SeedBar({ seed, onSeedChange }: SeedBarProps) {
  const { t } = useI18n()
  return (
    <div className="seed-bar">
      <div className="seed-bar__seed" role="group" aria-label={t('common.seed')}>
        <NumberField
          className="seed-bar__field"
          size="sm"
          aria-label={t('common.seed')}
          decrementLabel={t('seed.previous')}
          incrementLabel={t('seed.next')}
          value={seed}
          min={1}
          step={1}
          largeStep={10}
          format={SEED_FORMAT}
          onValueChange={(value) => {
            if (value !== null && Number.isFinite(value)) onSeedChange(Math.max(1, Math.round(value)))
          }}
        />
      </div>
      <div className="seed-bar__actions">
        <Button variant="secondary" size="sm" onClick={() => onSeedChange(seed + 1)}>
          <Dices size={15} aria-hidden />
          {t('tool.reshuffle')}
        </Button>
      </div>
    </div>
  )
}
