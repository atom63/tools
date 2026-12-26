import { Spinner } from '@atom63/ui-react'
import { useI18n } from '../i18n/context'

/** Says that a page is on its way; CSS holds it back for a moment, as most waits are too short to read. */
export function Opening() {
  const { t } = useI18n()
  return (
    <p className="studio-opening" role="status">
      <Spinner aria-hidden />
      {t('page.opening')}
    </p>
  )
}
