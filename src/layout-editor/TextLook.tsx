import { SelectField } from '../components/fields'
import { ControlRow } from '../components/ControlRow'
import { useI18n } from '../i18n/context'
import { TEXT_RANGES } from '../page/resolve'
import type { ResolvedText } from '../page/types'
import type { ToolPalettePreset } from '../tools/types'
import { ColorSwatches } from './ColorSwatches'
import type { ElementPatch } from './document'
import { FaceChooser } from './FaceChooser'
import { faceIn, familyOf, weightsOf, type Weight } from './families'
import { NumberInput, NumberRow } from './rows'

interface TextLookProps {
  /** Starts the fields' ids. */
  id: string
  text: ResolvedText
  /** The page's, for the colours as they are on it. */
  palette: ToolPalettePreset
  onChange: (patch: ElementPatch, touched?: string) => void
  /** Shows a change on the page while it is pointed at; `undefined` ends it. */
  onPreview: (patch?: ElementPatch) => void
  /** Only the controls, for the parameter bar; their names are for assistive tech. */
  bare?: boolean
}

/** Typeface, weight, colour and size: what every text is set with. */
export function TextLook({ id, text, palette, onChange, onPreview, bare }: TextLookProps) {
  const { t } = useI18n()
  const { family, weight } = familyOf(text.face)
  const weights = weightsOf(family)
  const face = <FaceChooser id={`${id}-face`} boxed={bare} value={text.face} words={text.text} onPreview={(next) => onPreview(next && { face: next })} onChange={(next) => onChange({ face: next })} />
  const color = <ColorSwatches id={`${id}-color`} value={text.color} palette={palette} onPreview={(next) => onPreview(next && { color: next })} onChange={(next) => onChange({ color: next })} />
  const size = { id: `${id}-size`, label: t('page.size'), value: text.size, range: TEXT_RANGES.size, onChange: (next: number) => onChange({ size: next }, 'size') }
  return (
    <>
      {bare ? <span className="context-bar__face">{face}</span> : <ControlRow label={t('page.face')}>{face}</ControlRow>}
      {weights.length > 1 ? (
        <SelectField
          bare={bare}
          className={bare ? 'context-bar__weight' : undefined}
          id={`${id}-weight`}
          label={t('page.weight')}
          value={weight}
          options={weights.map((item) => ({ value: item, label: t(`page.weight.${item}`) }))}
          onChange={(next) => onChange({ face: faceIn(family, next as Weight) })}
        />
      ) : null}
      {bare ? color : <ControlRow label={t('page.color')}>{color}</ControlRow>}
      {bare ? null : (
        <ControlRow label={t('page.shape.textOver')}>
          <ColorSwatches
            id={`${id}-text-over`}
            label={t('page.shape.textOver')}
            value={text.textOver}
            none={t('page.shape.textOwn')}
            palette={palette}
            onPreview={(next) => onPreview(next && { textOver: next })}
            onChange={(next) => onChange({ textOver: next })}
            onNone={() => onChange({ textOver: undefined })}
          />
        </ControlRow>
      )}
      {bare ? <NumberInput letter={t('page.size')} {...size} /> : <NumberRow {...size} />}
    </>
  )
}
