import { ControlRow } from '../components/ControlRow'
import { useI18n } from '../i18n/context'
import type { ResolvedPage, ShapeElement } from '../page/types'
import { isRole, recolor, shapeColors } from '../shape/shape'
import { ColorSwatches } from './ColorSwatches'
import { isShape, patchElement } from './document'
import type { LayoutEditor } from './useLayoutEditor'

/** A drawing in more colours than this keeps them: a row for each would say nothing. */
const MOST_COLORS = 4

interface ShapeLookProps {
  /** Starts the fields' ids. */
  id: string
  editor: LayoutEditor
  /** The shape's element id. */
  shape: string
  /** For the parameter bar: names stand before their swatches. */
  bare?: boolean
}

/** The colours a shape is drawn in, and the one text takes over it. */
export function ShapeLook({ id, editor: { page, resolved, edit, preview }, shape, bare }: ShapeLookProps) {
  const { t } = useI18n()
  const element = page.elements.find((item) => item.id === shape)
  if (!element || !isShape(element)) return null
  const { palette } = resolved as ResolvedPage
  const all = shapeColors(element.shape)
  const colors = all.length > MOST_COLORS ? [] : all
  const patch = (fields: Partial<ShapeElement>) => (now: typeof page) => patchElement(now, shape, fields)
  const row = (name: string, control: React.ReactElement, key: string) =>
    bare ? (
      <span key={key} className="context-bar__named">
        <span aria-hidden>{name}</span>
        {control}
      </span>
    ) : (
      <ControlRow key={key} label={name}>
        {control}
      </ControlRow>
    )
  return (
    <>
      {colors.map((color, index) => {
        const name = colors.length > 1 ? t('page.shape.color', { n: index + 1 }) : t('page.color')
        const set = (next: typeof color) => patch({ shape: recolor(element.shape, color, next) })
        return row(name, <ColorSwatches id={`${id}-color-${index}`} label={name} value={isRole(color) ? color : undefined} palette={palette} onPreview={(next) => preview(next && set(next))} onChange={(next) => edit(set(next))} />, `color-${index}`)
      })}
      {row(
        t('page.shape.textOver'),
        <ColorSwatches
          id={`${id}-text-over`}
          label={t('page.shape.textOver')}
          value={element.textOver}
          none={t('page.shape.textOwn')}
          palette={palette}
          onPreview={(next) => preview(next && patch({ textOver: next }))}
          onChange={(next) => edit(patch({ textOver: next }))}
          onNone={() => edit(patch({ textOver: undefined }))}
        />,
        'over',
      )}
    </>
  )
}
