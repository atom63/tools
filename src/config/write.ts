import type { ParameterValue } from '../engine/parameterSchema'
import { defaultToolInputs, defaultToolParameters } from '../tools/request'
import { defaultRatio, RATIO_SIZES, type RatioId } from '../tools/ratios'
import type { Timeline } from '../tools/timeline'
import type { ToolDefinition } from '../tools/types'
import { refFromKey } from './resolve'
import { writeSeparation } from '../separation/settings'
import { CONFIG_FORMAT, DEFAULT_OUTPUT, type AxisConfig, type ConfigOutput, type ImageRef } from './types'

export interface ConfigState {
  seed: number
  t?: number
  texts: Record<string, string>
  images: Record<string, ImageRef>
  parameters: Record<string, ParameterValue>
  timeline: Timeline
  ratio?: RatioId
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * The configuration for a full state, sparse: only what differs from the preset (when given) and
 * the tool's defaults, in a fixed key order and the tool's parameter order, so a re-save diffs cleanly.
 */
export function toConfig(tool: ToolDefinition, state: ConfigState, options: { preset?: string; output?: Partial<ConfigOutput> } = {}): AxisConfig {
  const preset = tool.presets.find((item) => item.id === options.preset)
  const baseInputs = { ...defaultToolInputs(tool), ...preset?.inputs }
  const baseParameters: Record<string, ParameterValue> = { ...defaultToolParameters(tool), ...preset?.parameters }
  const imageIds = new Set(tool.inputs.filter((input) => input.kind === 'image').map((input) => input.id))

  const inputs: Record<string, string | ImageRef> = {}
  for (const id of Object.keys(baseInputs)) {
    if (imageIds.has(id)) {
      if (state.images[id] && !same(state.images[id], refFromKey(baseInputs[id]))) inputs[id] = state.images[id]
    } else if (id in state.texts && state.texts[id] !== baseInputs[id]) {
      inputs[id] = state.texts[id]
    }
  }
  const parameters: Record<string, ParameterValue> = {}
  for (const { id } of tool.parameters) if (id in state.parameters && state.parameters[id] !== baseParameters[id]) parameters[id] = state.parameters[id]
  const output: AxisConfig['output'] = {}
  for (const key of ['png', 'svg', 'video'] as const) {
    if (options.output && key in options.output && !same(options.output[key], DEFAULT_OUTPUT[key])) Object.assign(output, { [key]: options.output[key] })
  }
  if (options.output?.separation) output.separation = writeSeparation(options.output.separation)

  return {
    format: CONFIG_FORMAT,
    tool: tool.id,
    ...(preset ? { preset: preset.id } : {}),
    ...(state.seed !== 1 ? { seed: state.seed } : {}),
    ...(state.t ? { t: state.t } : {}),
    ...(Object.keys(inputs).length ? { inputs } : {}),
    ...(Object.keys(parameters).length ? { parameters } : {}),
    ...(state.timeline.tracks.length ? { timeline: state.timeline } : {}),
    ...(state.ratio && state.ratio !== defaultRatio(tool) ? { canvas: { ...RATIO_SIZES[state.ratio] } } : {}),
    ...(Object.keys(output).length ? { output } : {}),
  }
}
