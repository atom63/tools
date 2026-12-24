import { useI18n } from '../../i18n/context'
import type { ToolSession } from '../../hooks/useToolSession'
import { PresetGrid } from '../PresetGrid'

/** The tool's presets: the one the picture still matches is current, the one applied last says Edited once the picture drifts. */
export function PresetCards({ session }: { session: ToolSession }) {
  const { t: tr } = useI18n()
  return (
    <section className="preset-list" aria-label={tr('presets.label')}>
      <PresetGrid tool={session.tool} status={(preset) => session.presetStatus(preset)} onPick={session.applyPreset} />
    </section>
  )
}
