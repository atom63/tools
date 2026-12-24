import { ToggleGroup, ToggleGroupItem } from '@atom63/ui-react'
import { Ban } from 'lucide-react'
import type { CSSProperties } from 'react'
import { useI18n } from '../i18n/context'
import { TEXT_COLORS, type TextColor } from '../page/types'
import type { ToolPalettePreset } from '../tools/types'

interface ColorSwatchesProps {
  id: string
  /** Default: colour. */
  label?: string
  /** Undefined = none of them. */
  value?: TextColor
  palette: ToolPalettePreset
  onPreview: (color?: TextColor) => void
  onChange: (color: TextColor) => void
  /** Names a choice of no colour, which comes first. */
  none?: string
  onNone?: () => void
}

const NONE = 'none'

/** The palette's colours a text or a shape can take, as they are on this page. */
export function ColorSwatches({ id, label, value, palette: { roles }, onPreview, onChange, none, onNone }: ColorSwatchesProps) {
  const { t } = useI18n()
  return (
    <ToggleGroup id={id} variant="ghost" size="sm" className="color-swatches" aria-label={label ?? t('page.color')} value={value ? [value] : none ? [NONE] : []} onPointerLeave={() => onPreview()} onValueChange={([next]) => (next === NONE ? onNone?.() : next && onChange(next as TextColor))}>
      {none ? (
        <ToggleGroupItem value={NONE} data-value={NONE} className="color-swatches__item" aria-label={none} title={none} onPointerEnter={() => onPreview()}>
          <Ban aria-hidden />
        </ToggleGroupItem>
      ) : null}
      {TEXT_COLORS.map((color) => (
        <ToggleGroupItem key={color} value={color} data-value={color} className="color-swatches__item" aria-label={t(`page.color.${color}`)} title={t(`page.color.${color}`)} onPointerEnter={() => onPreview(color === value ? undefined : color)}>
          {/* eslint-disable-next-line atom63/no-inline-style -- an artwork colour, as a custom property */}
          <span className="color-swatches__dot" style={{ '--swatch': roles[color] ?? roles.ink } as CSSProperties} />
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
