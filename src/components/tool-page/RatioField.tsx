import { SelectField } from '../fields'
import { useI18n } from '../../i18n/context'
import type { ToolSession } from '../../hooks/useToolSession'
import { RATIO_SIZES, type RatioId } from '../../tools/ratios'

/** The canvas ratio, from the ratios the procedure offers; each option names its size. */
export function RatioField({ session, bare }: { session: ToolSession; bare?: boolean }) {
  const { t: tr } = useI18n()
  return (
    <SelectField
      id="output-ratio"
      bare={bare}
      className="ratio-field"
      label={tr('editor.canvas')}
      value={session.ratio}
      options={session.ratios.map((ratio) => ({ value: ratio, label: tr('editor.ratioOption', { ratio, ...RATIO_SIZES[ratio] }) }))}
      onChange={(value) => session.setRatio(value as RatioId)}
      disabled={session.ratios.length < 2}
      alignItemWithTrigger={false}
    />
  )
}
