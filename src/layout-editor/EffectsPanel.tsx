import { SliderField, SwitchField } from '../components/fields'
import { effectsSupported } from '../effects/browser'
import { effectDefaults, EFFECT_IDS, EFFECTS, type EffectId, type EffectParameter } from '../effects/effects'
import { useI18n } from '../i18n/context'
import { without } from './document'
import { Section } from './rows'
import type { LayoutEditor } from './useLayoutEditor'

function shown(value: number, unit: EffectParameter['unit']) {
  if (unit === '%') return `${Math.round(value * 100)}%`
  return unit === 'px' ? `${value} px` : `${value}${unit ?? ''}`
}

/** The effects over the whole page: a switch for each, in the order they are applied, and its numbers while it is on. */
export function EffectsPanel({ editor: { resolved, edit } }: { editor: LayoutEditor }) {
  const { t } = useI18n()
  if (!resolved) return null
  const { effects } = resolved
  const set = (id: EffectId, values: Record<string, number> | undefined, touched?: string) =>
    edit((now) => {
      const next = without({ ...now.effects, [id]: values })
      return without({ ...now, effects: Object.keys(next).length ? next : undefined })
    }, touched)
  return (
    <Section title={t('page.effects')}>
      {EFFECT_IDS.map((id) => {
          const values = effects[id]
          return (
            <div key={id} className="layout-effect" role="group" aria-label={t(`page.effect.${id}`)}>
              <SwitchField id={`layout-effect-${id}`} label={t(`page.effect.${id}`)} checked={!!values} onChange={(on) => set(id, on ? effectDefaults(id) : undefined)} />
              {values
                ? EFFECTS[id].map((parameter: EffectParameter) => {
                    const label = t(`page.effect.${parameter.id as 'amount' | 'length' | 'angle' | 'waves' | 'cell' | 'size'}`)
                    return (
                      <SliderField
                        key={parameter.id}
                        id={`layout-effect-${id}-${parameter.id}`}
                        label={label}
                        name={label}
                        value={values[parameter.id]}
                        min={parameter.min}
                        max={parameter.max}
                        step={parameter.step}
                        format={(value) => shown(value, parameter.unit)}
                        onChange={(value) => set(id, { ...values, [parameter.id]: value }, `effect:${id}:${parameter.id}`)}
                      />
                    )
                  })
                : null}
            </div>
          )
        })}
        {Object.keys(effects).length ? <p className="layout-generate__note" data-problem={!effectsSupported() || undefined}>{effectsSupported() ? t('page.effects.svg') : t('page.effects.unsupported')}</p> : null}
    </Section>
  )
}
