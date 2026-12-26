import { Button } from '@atom63/ui-react'
import { EyeOff, GripVertical, Image, Lock, Scroll, StickyNote, Triangle, Type } from 'lucide-react'
import { useRef, type CSSProperties } from 'react'
import { useI18n } from '../i18n/context'
import { isGraphic, isSheet, isShape, isText, moveElement, type PageElement } from './document'
import { useAcrylicSwatches } from './finishSwatches'
import type { LayoutEditor } from './useLayoutEditor'
import { elementsOn } from './sheets'
import { useElementName } from './useElementName'
import { useRowDrag } from './useRowDrag'

interface PhoneLayersProps {
  /** As the canvas sees it. */
  editor: LayoutEditor
  selected?: string
  onSelect: (id: string) => void
  /** To what everything lies on. */
  onPaper: () => void
}

/** What is on the page, nearest first, beside it: a touch chooses, also what other things cover, and the grip puts it over or under them. */
export function PhoneLayers({ editor, selected, onSelect, onPaper }: PhoneLayersProps) {
  const { t } = useI18n()
  const nameOf = useElementName()
  const list = useRef<HTMLOListElement>(null)
  const { page, inside, setDraft, edit } = editor
  const elements = new Map(elementsOn(page, inside.side).map((element) => [element.id, element]))
  const farthest = [...elements.keys()]
  /** The page as it was when the drag began, which its draft is made from. */
  const base = useRef(page)
  const last = farthest.length - 1
  const drag = useRowDrag({
    list,
    ids: farthest.toReversed(),
    onOver: (id, place) => setDraft(moveElement(base.current, id, last - place, elementsOn(base.current, inside.side).map((element) => element.id))),
    onDrop: (id, place) => {
      setDraft(undefined)
      edit((now) => moveElement(now, id, last - place, elementsOn(now, inside.side).map((element) => element.id)))
    },
  })
  return (
    <ol className="phone-layers" ref={list} aria-label={t('page.layers')} data-dragging={drag.held ? true : undefined}>
      {drag.ids.map((id) => {
        const element = elements.get(id)
        if (!element) return null
        const name = nameOf(element, page.sheets)
        const { hidden, locked } = page.overrides?.[id] ?? {}
        const grip = drag.grip(id)
        return (
          // eslint-disable-next-line atom63/no-inline-style -- where a drag has the row, as a custom property
          <li key={id} className="phone-layer" data-row={id} data-selected={id === selected || undefined} data-held={id === drag.held || undefined} style={{ '--layer-by': `${drag.offset(id)}px` } as CSSProperties}>
            <Button variant="ghost" tone={id === selected ? undefined : 'muted'} className="phone-layer__name" aria-pressed={id === selected} onClick={() => onSelect(id)}>
              <LayerPicture editor={editor} element={element} />
              <span className="phone-layer__label">{name}</span>
              {hidden ? <EyeOff aria-label={t('page.hide')} /> : locked ? <Lock aria-label={t('page.lock')} /> : null}
            </Button>
            <Button
              variant="ghost"
              tone="muted"
              size="icon-sm"
              className="phone-layer__grip"
              // Only a finger can use it: the row and the buttons under the list do the same.
              aria-hidden
              tabIndex={-1}
              {...grip}
              onPointerDown={(event) => {
                base.current = page
                onSelect(id)
                grip.onPointerDown(event)
              }}
            >
              <GripVertical />
            </Button>
          </li>
        )
      })}
      <li className="phone-layer phone-layer--fixed">
        <Button variant="ghost" tone="muted" className="phone-layer__name" onClick={onPaper}>
          <span className="phone-layer__picture">
            <Scroll aria-hidden />
          </span>
          <span className="phone-layer__label">{t('page.paper')}</span>
        </Button>
      </li>
    </ol>
  )
}

function LayerPicture({ editor: { pictures, resolved }, element }: { editor: LayoutEditor; element: PageElement }) {
  const swatches = useAcrylicSwatches()
  const picture = isGraphic(element) ? pictures[element.id]?.href : isShape(element) && element.acrylic ? swatches[element.acrylic.kind] : undefined
  const Kind = isText(element) ? Type : isShape(element) ? Triangle : isSheet(element) ? StickyNote : Image
  return (
    // eslint-disable-next-line atom63/no-inline-style -- the page's own colour, as a custom property
    <span className="phone-layer__picture" style={{ '--layer-ground': resolved?.palette.roles.background } as CSSProperties} data-ground={(picture && isGraphic(element)) || undefined}>
      {picture ? <img src={picture} alt="" draggable={false} /> : <Kind aria-hidden />}
    </span>
  )
}
