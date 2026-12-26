import { Button } from '@atom63/ui-react'
import { RotateCcw } from 'lucide-react'
import type { ParameterDefinition, ParameterValue } from '../engine/parameterSchema'
import { useI18n } from '../i18n/context'
import { formatRange } from '../lib/formatRange'
import { controlId } from '../lib/controlId'
import { SelectField, SliderField, SwitchField } from './fields'
import type { KeyState } from '../tools/timeline'
import { KeyButton } from './KeyButton'

export interface ParameterPanelProps {
  parameters: ParameterDefinition[]
  values: Record<string, ParameterValue>
  resolvedValues: Record<string, number | string | boolean>
  onChange: (id: string, value: number | string | boolean) => void
  onReset: () => void
  /** What the preset in use sets, where a double click puts a number back. */
  homes?: Record<string, ParameterValue>
  /** Keyframe buttons per parameter (Tools mode, where the timeline animates parameters). */
  keyframes?: { state: (id: string) => KeyState; onKey: (id: string) => void }
}

export function ParameterPanel({ parameters, values, resolvedValues, onChange, onReset, homes, keyframes }: ParameterPanelProps) {
  const { t } = useI18n()
  const hasValues = Object.keys(values).length > 0

  return (
    <section className="parameter-panel" aria-label={t('params.label')}>
      <div className="parameter-panel__header">
        <div>
          <h2>{t('params.eyebrow')}</h2>
        </div>
        <Button variant="ghost" tone="muted" size="icon-sm" edge="end" onClick={onReset} disabled={!hasValues} aria-label={t('presets.reset')}>
          <RotateCcw />
        </Button>
      </div>
      <div className="parameter-list">
        {parameters.map((parameter) => (
          <ParameterControl
            key={parameter.id}
            parameter={parameter}
            value={values[parameter.id] ?? resolvedValues[parameter.id] ?? parameter.defaultValue}
            home={homes?.[parameter.id]}
            onChange={onChange}
            keyframes={keyframes}
          />
        ))}
      </div>
    </section>
  )
}

interface ParameterControlProps {
  parameter: ParameterDefinition
  value: number | string | boolean
  /** What the preset has, where a double click puts a number back; without one, the tool's own default. */
  home?: ParameterValue
  onChange: (id: string, value: number | string | boolean) => void
  keyframes?: ParameterPanelProps['keyframes']
}

/** One parameter as its DS control: a slider, a select or a switch, with its keyframe button. */
export function ParameterControl({ parameter, value, home, onChange, keyframes }: ParameterControlProps) {
  const id = controlId(parameter.id)
  const action = keyframes ? <KeyButton label={parameter.label} state={keyframes.state(parameter.id)} onClick={() => keyframes.onKey(parameter.id)} /> : undefined
  if (parameter.kind === 'range') {
    return (
      <SliderField
        id={id}
        label={parameter.label}
        name={parameter.label}
        min={parameter.min}
        max={parameter.max}
        step={parameter.step}
        value={Number(value)}
        home={Number(home ?? parameter.defaultValue)}
        action={action}
        description={parameter.hint}
        format={(next) => formatRange(next, parameter.step)}
        onChange={(next) => onChange(parameter.id, next)}
      />
    )
  }
  if (parameter.kind === 'select') {
    return (
      <SelectField
        id={id}
        label={parameter.label}
        value={String(value)}
        action={action}
        description={parameter.hint}
        options={parameter.options.map((option) => ({ value: option, label: parameter.optionLabels?.[option] ?? option }))}
        onChange={(next) => onChange(parameter.id, next)}
      />
    )
  }
  return <SwitchField id={id} label={parameter.label} checked={Boolean(value)} onChange={(next) => onChange(parameter.id, next)} description={parameter.hint} />
}
