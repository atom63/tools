import { SegmentedControl } from '@atom63/ui-react'
import { useI18n } from '../i18n/context'
import { elementsOn, type Side } from './sheets'
import type { LayoutEditor } from './useLayoutEditor'

/** Which side of the paper is edited: there on a sheet, and on a page that folds or has something on its back. */
export function SideSwitch({ editor: { page, inside, enter } }: { editor: LayoutEditor }) {
  const { t } = useI18n()
  if (inside.element === undefined && inside.side === 'front' && !page.fold && !elementsOn(page, 'back').length) return null
  return (
    <SegmentedControl
      size="sm"
      aria-label={t('page.side')}
      value={inside.side}
      onValueChange={(side) => enter({ ...inside, side: side as Side })}
      items={[
        { value: 'front', label: t('page.side.front') },
        { value: 'back', label: t('page.side.back') },
      ]}
    />
  )
}
