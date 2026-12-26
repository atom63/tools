import { MediaTile, Skeleton } from '@atom63/ui-react'
import { ACRYLIC, ACRYLIC_KINDS, acrylicDefaults, TOUCHES, type Acrylic, type AcrylicKind, type AcrylicNumber, type Touch } from '../acrylic/acrylic'
import { SelectField, SliderField } from '../components/fields'
import { effectsSupported } from '../effects/browser'
import { useI18n } from '../i18n/context'
import { dropLostTracks } from '../page/motion'
import type { ResolvedElement } from '../page/types'
import { RATIO_SIZES } from '../tools/ratios'
import { addElement, freeId, patchElement, removeElement } from './document'
import { LightRows } from './FinishPanel'
import { useAcrylicSwatches } from './finishSwatches'
import { KindTiles } from './KindTiles'
import { Another, PixelNote } from './LookTiles'
import type { Playhead } from './playhead'
import { Section } from './rows'
import { SHAPE_STYLES } from './shapeStyles'
import type { LayoutEditor } from './useLayoutEditor'

const CHOICES = ['none', ...ACRYLIC_KINDS] as const
const STEM = 'acrylic'
/** Laid over the page as acrylic, so without it nothing is left of it: a plain shape would only cover the page. */
const isSheet = (id: string) => new RegExp(`^${STEM}(-\\d+)*$`).test(id)
const ROWS = ['tint', 'frost', 'gap', 'thick', 'scratches', 'prints', 'shine'] as const satisfies AcrylicNumber[]

function AcrylicTiles<K extends 'none' | AcrylicKind>({ kinds, chosen, onChoose }: { kinds: readonly K[]; chosen?: K; onChoose: (kind: K) => void }) {
  const { t } = useI18n()
  const pictures = useAcrylicSwatches()
  return (
    <KindTiles>
      {kinds.map((kind) => {
        const picture = kind === 'none' ? undefined : pictures[kind as AcrylicKind]
        return (
          <MediaTile
            key={kind}
            size="sm"
            media={kind === 'none' ? <span className="finish-none" aria-hidden /> : picture ? <img src={picture} alt="" draggable={false} /> : effectsSupported() ? <Skeleton className="library-paper" /> : null}
            label={t(`page.acrylic.${kind}`)}
            {...(chosen ? { pressed: kind === chosen, onPressedChange: () => onChoose(kind) } : { onActivate: () => onChoose(kind) })}
          />
        )
      })}
    </KindTiles>
  )
}

/** Turns the chosen shape into a piece of acrylic, and says what kind. */
export function AcrylicPanel({ editor, playhead, element: { id, acrylic } }: { editor: LayoutEditor; playhead: Playhead; element: Extract<ResolvedElement, { kind: 'shape' }> }) {
  const { t } = useI18n()
  const { edit } = editor
  const set = (next: Acrylic | undefined, touched?: string) => edit((now) => dropLostTracks(patchElement(now, id, { acrylic: next })), touched && `${id}:acrylic:${touched}`)
  return (
    <Section title={t('page.acrylic')}>
      <AcrylicTiles kinds={CHOICES} chosen={acrylic?.kind ?? 'none'} onChoose={(kind) => kind === 'none' && isSheet(id) ? edit((now) => removeElement(now, id)) : set(kind === 'none' ? undefined : kind === acrylic?.kind ? acrylic : { ...acrylicDefaults(kind), seed: acrylic?.seed ?? 1 })} />
      {acrylic ? (
        <>
          <p className="layout-generate__note">{t('page.acrylic.hint')}</p>
          {ROWS.map((part) => (
            <SliderField
              key={part}
              id={`layout-acrylic-${part}`}
              label={t(`page.acrylic.${part}`)}
              name={t(`page.acrylic.${part}`)}
              {...ACRYLIC[part]}
              value={acrylic[part]}
              home={acrylicDefaults(acrylic.kind)[part]}
              format={(value) => `${Math.round(value * 100)}%`}
              onChange={(value) => set({ ...acrylic, [part]: value }, part)}
            />
          ))}
          <SelectField id="layout-acrylic-touch" label={t('page.acrylic.touch')} value={acrylic.touch} options={TOUCHES.map((item) => ({ value: item, label: t(`page.acrylic.touch.${item}`) }))} onChange={(next) => set({ ...acrylic, touch: next as Touch })} />
          <LightRows editor={editor} playhead={playhead} />
          <Another label={t('page.acrylic.another')} seed={acrylic.seed} range={ACRYLIC.seed} onChange={(seed) => set({ ...acrylic, seed })} />
        </>
      ) : null}
      <PixelNote on={!!acrylic} text="page.acrylic.svg" />
    </Section>
  )
}

/** Lays a sheet of acrylic over the whole page: a shape like any other from then on. */
export function AcrylicSheets({ editor: { page, resolved, edit }, onAdded }: { editor: LayoutEditor; onAdded: (id: string) => void }) {
  const { t } = useI18n()
  if (!resolved) return null
  const { width: w, height: h } = RATIO_SIZES[resolved.canvas]
  function add(kind: AcrylicKind) {
    const id = freeId(page, STEM)
    const { shape, fit } = SHAPE_STYLES.block
    edit((now) => addElement(now, { id, shape: shape.map((part) => ({ ...part, fill: kind === 'tinted' ? 'accent' : 'background' })), fit, frame: { x: 0, y: 0, w, h }, acrylic: { kind } }))
    onAdded(id)
  }
  return (
    <Section title={t('page.acrylic')}>
      <p className="layout-generate__note">{t('page.acrylic.add')}</p>
      <AcrylicTiles kinds={ACRYLIC_KINDS} onChoose={add} />
    </Section>
  )
}
