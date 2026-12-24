import { Button } from '@atom63/ui-react'
import { ChevronDown, ChevronUp, Eye, EyeOff, Image, Lock, LockOpen, StickyNote, Triangle, TriangleAlert, Type } from 'lucide-react'
import { Hint } from '../components/Hint'
import { useI18n } from '../i18n/context'
import { isSheet, isShape, isText, patchOverride, shiftElement } from './document'
import { elementsOn } from './sheets'
import type { LayoutEditor } from './useLayoutEditor'
import { useElementName } from './useElementName'

interface LayersPanelProps {
  editor: LayoutEditor
  selected?: string
  onSelect: (id: string) => void
}

/** The page's elements, nearest first: choose one, hide it, lock it, or move it nearer or farther. */
export function LayersPanel({ editor, selected, onSelect }: LayersPanelProps) {
  const { t } = useI18n()
  const nameOf = useElementName()
  const { page, notices, errors, lost, edit } = editor
  const elements = elementsOn(page, editor.inside.side)
  if (elements.length === 0) return <p className="layout-layers__none">{t('page.noLayers')}</p>
  const last = elements.length - 1
  return (
    <ol className="layout-layers" aria-label={t('page.layers')}>
      {elements
        .map((element, index) => {
          const { id } = element
          const { hidden, locked } = page.overrides?.[id] ?? {}
          const name = nameOf(element, page.sheets)
          const wrong = notices.some((notice) => notice.id === id) || id in errors || lost.includes(id)
          const Kind = isText(element) ? Type : isShape(element) ? Triangle : isSheet(element) ? StickyNote : Image
          return (
            <li key={id} className="layout-layer" data-selected={id === selected || undefined} data-hidden={hidden || undefined}>
              <Button variant="ghost" tone={id === selected ? undefined : 'muted'} size="sm" className="layout-layer__name" aria-pressed={id === selected} onClick={() => onSelect(id)}>
                <Kind aria-hidden />
                <span className="layout-layer__label">{name}</span>
                {wrong ? <TriangleAlert className="layout-layer__wrong" aria-label={t('page.needsLook')} /> : null}
              </Button>
              <span className="layout-layer__actions">
                {id === selected ? (
                  <>
                    <Hint label={t('page.nearer')} keys="]">
                      <Button variant="ghost" tone="muted" size="icon-xs" aria-label={t('page.nearer')} disabled={index === last} onClick={() => edit((now) => shiftElement(now, id, 1))}>
                        <ChevronUp aria-hidden />
                      </Button>
                    </Hint>
                    <Hint label={t('page.farther')} keys="[">
                      <Button variant="ghost" tone="muted" size="icon-xs" aria-label={t('page.farther')} disabled={index === 0} onClick={() => edit((now) => shiftElement(now, id, -1))}>
                        <ChevronDown aria-hidden />
                      </Button>
                    </Hint>
                  </>
                ) : null}
                <Hint label={locked ? t('page.unlock') : t('page.lock')}>
                  <Button variant="ghost" tone="muted" size="icon-xs" aria-label={locked ? t('page.unlock') : t('page.lock')} data-on={locked || undefined} onClick={() => edit((now) => patchOverride(now, id, { locked: locked ? undefined : true }))}>
                    {locked ? <Lock aria-hidden /> : <LockOpen aria-hidden />}
                  </Button>
                </Hint>
                <Hint label={hidden ? t('page.show') : t('page.hide')}>
                  <Button variant="ghost" tone="muted" size="icon-xs" aria-label={hidden ? t('page.show') : t('page.hide')} data-on={hidden || undefined} onClick={() => edit((now) => patchOverride(now, id, { hidden: hidden ? undefined : true }))}>
                    {hidden ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
                  </Button>
                </Hint>
              </span>
            </li>
          )
        })
        .reverse()}
    </ol>
  )
}
