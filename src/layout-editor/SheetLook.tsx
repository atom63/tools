import { Button } from '@atom63/ui-react'
import { Copy, FlipVertical2, SquarePen } from 'lucide-react'
import { ValueTrack } from '../components/ValueTrack'
import { useCompact } from '../hooks/useCompact'
import { FOLD_AMOUNT } from '../fold/fold'
import { useI18n } from '../i18n/context'
import type { ResolvedElement } from '../page/types'
import { patchElement } from './document'
import { ownSheet, patchSheet, sharesSheet } from './sheets'
import type { LayoutEditor } from './useLayoutEditor'

interface SheetLookProps {
  editor: LayoutEditor
  element: Extract<ResolvedElement, { kind: 'sheet' }>
  /** In the bar over the page, with a name before it. */
  bare?: boolean
}

/** A folded sheet as it lies on the page: how far it is folded, which side is up, and the way into it. */
export function SheetLook({ editor: { page, edit, enter }, element: { id, flip, sheet }, bare }: SheetLookProps) {
  const { t } = useI18n()
  const compact = useCompact()
  const { fold } = sheet
  const amount = fold ? (
    <ValueTrack
      id={`${bare ? 'bar' : 'layout'}-sheet-amount`}
      name={t('page.fold.amount')}
      label={t('page.fold.amount')}
      {...FOLD_AMOUNT}
      value={fold.amount}
      home={FOLD_AMOUNT.value}
      format={(value) => `${Math.round(value * 100)}%`}
      onChange={(value) => edit((now) => patchSheet(now, id, { fold: { ...fold, amount: value } }), `${id}:amount`)}
    />
  ) : null
  const actions = (
    <>
      {/* A phone changes no sheet from the inside. */}
      {compact ? null : (
        <Button variant="secondary" size="sm" onClick={() => enter({ element: id, side: flip ? 'back' : 'front' })}>
          <SquarePen aria-hidden />
          {t('page.sheet.edit')}
        </Button>
      )}
      <Button variant="outline" size="sm" aria-pressed={flip} onClick={() => edit((now) => patchElement(now, id, { flip: flip ? undefined : true }))}>
        <FlipVertical2 aria-hidden />
        {t('page.sheet.flip')}
      </Button>
      {sharesSheet(page, id) ? (
        <Button variant="outline" size="sm" onClick={() => edit((now) => ownSheet(now, id))}>
          <Copy aria-hidden />
          {t('page.sheet.own')}
        </Button>
      ) : null}
    </>
  )
  if (bare)
    return (
      <>
        <h2 className="context-bar__name">{t('page.sheet')}</h2>
        {actions}
        {amount ? <div className="context-bar__slider">{amount}</div> : null}
      </>
    )
  return (
    <>
      {amount ? <div className="control-row control-row--track">{amount}</div> : null}
      <div className="layout-fold__actions">{actions}</div>
      {compact ? null : <p className="layout-generate__note">{t(sharesSheet(page, id) ? 'page.sheet.shared' : 'page.sheet.hint')}</p>}
    </>
  )
}
