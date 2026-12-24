import { Toaster } from '@atom63/ui-react'
import { useI18n } from '../i18n/context'

/** The DS Toaster for results that finish while their surface is closed (a loop export). */
export function StudioToaster() {
  const { t } = useI18n()
  return (
    <Toaster
      position="bottom-right"
      statusLabels={{ success: t('toast.success'), error: t('toast.error'), info: t('toast.info'), warning: t('toast.warning'), loading: t('toast.loading') }}
    />
  )
}
