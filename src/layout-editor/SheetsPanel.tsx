import { Button } from '@atom63/ui-react'
import { Plus } from 'lucide-react'
import { useI18n } from '../i18n/context'
import { RATIO_SIZES } from '../tools/ratios'
import { freeId } from './document'
import { Section } from './rows'
import { addSheet, newSheet } from './sheets'
import type { LayoutEditor } from './useLayoutEditor'

/** Of the page's width and height, what a new sheet may take. */
const SHARE = 0.7

/** Lays another folded sheet on the page. */
export function SheetsPanel({ editor: { page, resolved, edit }, onAdded }: { editor: LayoutEditor; onAdded: (id: string) => void }) {
  const { t } = useI18n()
  if (!resolved) return null
  const { width, height } = RATIO_SIZES[resolved.canvas]
  function add() {
    const id = freeId(page, 'sheet')
    const [w, h] = [Math.round(width * SHARE), Math.round(height * SHARE)]
    const frame = { x: Math.round((width - w) / 2), y: Math.round((height - h) / 2), w, h }
    edit((now) => addSheet(now, newSheet({ front: t('page.sheet.front'), back: t('page.sheet.back') }), { id, frame }))
    onAdded(id)
  }
  return (
    <Section title={t('page.sheets')}>
      <p className="layout-generate__note">{t('page.sheets.hint')}</p>
      <div className="layout-fold__actions">
        <Button variant="secondary" size="sm" onClick={add}>
          <Plus aria-hidden />
          {t('page.sheet.add')}
        </Button>
      </div>
    </Section>
  )
}
