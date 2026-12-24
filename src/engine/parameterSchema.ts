export type ParameterControlKind = 'range' | 'select' | 'toggle'
export type ParameterValue = number | string | boolean

/**
 * UI-facing parameter definition. It carries no knowledge of how the value is applied.
 */
export interface BaseParameterDefinition {
  id: string
  label: string
  defaultValue: ParameterValue
  /** One line under the control on what turning it does to the picture (Tools mode). */
  hint?: string
}

export interface RangeParameterDefinition extends BaseParameterDefinition {
  kind: 'range'
  min: number
  max: number
  step: number
}

export interface SelectParameterDefinition extends BaseParameterDefinition {
  kind: 'select'
  options: string[]
  /** Optional display labels keyed by option value. */
  optionLabels?: Record<string, string>
  /** Options under a former name, by that name: a saved file that says it still opens. */
  formerOptions?: Record<string, string>
}

export interface ToggleParameterDefinition extends BaseParameterDefinition {
  kind: 'toggle'
}

export type ParameterDefinition =
  | RangeParameterDefinition
  | SelectParameterDefinition
  | ToggleParameterDefinition
