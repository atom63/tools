import { SliderField, SwitchField } from '../components/fields'
import { KeyButton } from '../components/KeyButton'
import { effectsSupported } from '../effects/browser'
import { effectDefaults, EFFECT_IDS, EFFECTS, type EffectId, type EffectParameter } from '../effects/effects'
import { useCompact } from '../hooks/useCompact'
import { useI18n } from '../i18n/context'
import type { MessageKey } from '../i18n/messages/zh'
import { dropLostTracks, effectsAt, effectTarget, holdStill, setTimeline, takeKey } from '../page/motion'
import type { AxisPage } from '../page/types'
import { findTrack, frameCount, keyState, setKey, snapTime } from '../tools/timeline'
import { without } from './document'
import { useFrame, type Playhead } from './playhead'
import { Section } from './rows'
import { isFinished } from './sheets'
import type { LayoutEditor } from './useLayoutEditor'

function shown(value: number, unit: EffectParameter['unit']) {
  if (unit === '%') return `${Math.round(value * 100)}%`
  return unit === 'px' ? `${Math.round(value * 10) / 10} px` : `${value}${unit ?? ''}`
}

/** The effects over the whole page: a switch for each, in the order they are applied, and its numbers while it is on. How strong one is can be keyed. */
export function EffectsPanel({ editor: { resolved, edit, inside }, playhead }: { editor: LayoutEditor; playhead: Playhead }) {
  const { t } = useI18n()
  const compact = useCompact()
  const frame = useFrame(playhead)
  if (!resolved) return null
  const { effects, timeline } = resolved
  const loops = isFinished(inside)
  const at = snapTime(timeline, Math.min(frame, frameCount(timeline) - 1) / frameCount(timeline))
  const now = effectsAt(resolved, at)
  const set = (id: EffectId, values: Record<string, number> | undefined, touched?: string) =>
    edit((page) => {
      const next = without({ ...page.effects, [id]: values })
      return dropLostTracks(without({ ...page, effects: Object.keys(next).length ? next : undefined }))
    }, touched)
  const row = (id: EffectId, values: Record<string, number>, parameter: EffectParameter) => {
    const label = t(`page.effect.${parameter.id}` as MessageKey)
    const keyed = parameter.id === 'amount'
    const track = keyed ? findTrack(timeline, effectTarget(id)) : undefined
    const value = keyed ? Math.min(parameter.max, Math.max(parameter.min, now[id]!.amount)) : values[parameter.id]
    const key = (next: number) => edit((page) => setTimeline(page, setKey(timeline, effectTarget(id), at, next)), `effect:${id}:key:${at}`)
    const state = keyState(timeline, effectTarget(id), at)
    const take = (held: number) => {
      const seen = (rest: AxisPage) => ({ ...rest, effects: { ...rest.effects, [id]: { ...values, amount: held } } })
      edit((page) => (compact ? holdStill(page, timeline, effectTarget(id), seen) : takeKey(page, timeline, effectTarget(id), at, seen)))
    }
    return (
      <SliderField
        key={parameter.id}
        id={`layout-effect-${id}-${parameter.id}`}
        label={label}
        name={label}
        value={value}
        min={parameter.min}
        max={parameter.max}
        step={parameter.step}
        format={(next) => shown(next, parameter.unit)}
        action={keyed && loops ? <KeyButton label={`${t(`page.effect.${id}`)} ${label}`} state={state} onClick={() => (state === 'keyed' || compact ? take(value) : key(value))} /> : undefined}
        onChange={(next) => (track && !track.muted ? key(next) : set(id, { ...values, [parameter.id]: next }, `effect:${id}:${parameter.id}`))}
      />
    )
  }
  return (
    <Section title={t('page.effects')}>
      {EFFECT_IDS.map((id) => {
        const values = effects[id]
        return (
          <div key={id} className="layout-effect" role="group" aria-label={t(`page.effect.${id}`)}>
            <SwitchField id={`layout-effect-${id}`} label={t(`page.effect.${id}`)} checked={!!values} onChange={(on) => set(id, on ? effectDefaults(id) : undefined)} />
            {values ? EFFECTS[id].map((parameter) => row(id, values, parameter)) : null}
          </div>
        )
      })}
      {Object.keys(effects).length ? <p className="layout-generate__note" data-problem={!effectsSupported() || undefined}>{effectsSupported() ? t('page.effects.svg') : t('page.effects.unsupported')}</p> : null}
    </Section>
  )
}
