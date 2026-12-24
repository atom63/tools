import { SliderField, SwitchField } from '../components/fields'
import { useI18n } from '../i18n/context'
import { WEAR, wearDefaults, type WearValues } from '../surface/surface'
import { without } from './document'
import { Another, PixelNote } from './LookTiles'
import { Section } from './rows'
import type { LayoutEditor } from './useLayoutEditor'

const PARTS = ['dirt', 'wear', 'sheen'] as const

/** What handling did to the sheet: how dirty it is, how much ink is gone, how it catches the light. */
export function WearPanel({ editor: { resolved, edit } }: { editor: LayoutEditor }) {
  const { t } = useI18n()
  if (!resolved) return null
  const { wear } = resolved
  const set = (next: WearValues | undefined, touched?: string) => edit((now) => without({ ...now, wear: next }), touched && `wear:${touched}`)
  return (
    <Section title={t('page.wear')}>
      <SwitchField id="layout-wear" label={t('page.wear.on')} description={t('page.wear.hint')} checked={!!wear} onChange={(on) => set(on ? wearDefaults() : undefined)} />
      {wear ? (
        <>
          {PARTS.map((part) => {
            const { value: home, ...range } = WEAR[part]
            return (
              <SliderField
                key={part}
                id={`layout-wear-${part}`}
                label={t(`page.wear.${part}`)}
                name={t(`page.wear.${part}`)}
                {...range}
                value={wear[part]}
                home={home}
                format={(value) => `${Math.round(value * 100)}%`}
                onChange={(value) => set({ ...wear, [part]: value }, part)}
              />
            )
          })}
          <Another label={t('page.wear.another')} seed={wear.seed} range={WEAR.seed} onChange={(seed) => set({ ...wear, seed })} />
        </>
      ) : null}
      <PixelNote on={!!wear} text="page.wear.svg" />
    </Section>
  )
}
