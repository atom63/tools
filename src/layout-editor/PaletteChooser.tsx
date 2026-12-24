import { useI18n } from '../i18n/context'
import { Chooser } from './Chooser'
import { PalettePicture, PaletteSwatch } from './PalettePicture'
import type { useGraphic } from './useGraphic'

/** The palette a picture is drawn in: the page's, or one of its own. */
export function PaletteChooser({ id, palette, boxed }: { id: string; palette: ReturnType<typeof useGraphic>['palette']; boxed?: boolean }) {
  const { t } = useI18n()
  const current = palette.options.find(({ id: option }) => option === palette.value) ?? palette.options[0]
  return (
    <Chooser
      id={id}
      as="tiles"
      boxed={boxed}
      label={t('page.elementPalette')}
      value={palette.value}
      named={current.label}
      options={palette.options.map(({ id: option, label, roles }) => ({
        value: option,
        label,
        look: (
          <span className="chooser__tile">
            <PalettePicture roles={roles} />
            <span className="chooser__name">{label}</span>
          </span>
        ),
      }))}
      onPreview={palette.preview}
      onChange={palette.set}
    >
      <PaletteSwatch roles={current.roles} />
      <span className="chooser__name">{current.label}</span>
    </Chooser>
  )
}
