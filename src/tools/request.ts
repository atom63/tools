import type { ParameterValue } from '../engine/parameterSchema'
import { cropKey } from './image/crop'
import { DEFAULT_MASK_OPTIONS } from './mask/extract'
import { toolCanvas, type RatioId } from './ratios'
import type { SeedBlend } from './seed'
import type { ToolCanvas, ToolDefinition, ToolInputValues, ToolParameterValues, ToolRunRequest } from './types'

/** Parameter ids the shared visual system understands. Tools may expose them like any other parameter. */
export const PALETTE_PARAMETER = 'palette.preset'
export const GRAIN_PARAMETER = 'post.grain'
export const GRADIENT_MAP_PARAMETER = 'post.gradientMap'

export function maskToleranceKey(inputId: string) {
  return `${inputId}.tolerance`
}

/** Edge choke of an image input's subject mask, in analysis pixels. */
export function maskChokeKey(inputId: string) {
  return `${inputId}.choke`
}

/** Defringe (colour decontamination) strength of an image input's cut-out, 0..100. */
export function maskDefringeKey(inputId: string) {
  return `${inputId}.defringe`
}

export const DEFAULT_MASK_CHOKE = DEFAULT_MASK_OPTIONS.choke
export const DEFAULT_MASK_DEFRINGE = 100

export function defaultToolInputs(tool: ToolDefinition): ToolInputValues {
  return Object.fromEntries(
    tool.inputs.flatMap((input) =>
      input.kind === 'image'
        ? [
            [input.id, input.defaultValue],
            [maskToleranceKey(input.id), '0'],
            [maskChokeKey(input.id), String(DEFAULT_MASK_CHOKE)],
            [maskDefringeKey(input.id), String(DEFAULT_MASK_DEFRINGE)],
            [cropKey(input.id), ''],
          ]
        : [[input.id, input.defaultValue]],
    ),
  )
}

export function defaultToolParameters(tool: ToolDefinition): ToolParameterValues {
  return Object.fromEntries(tool.parameters.map((parameter) => [parameter.id, parameter.defaultValue]))
}

export function buildToolRequest(
  tool: ToolDefinition,
  options: {
    seed: number
    seedBlend?: SeedBlend
    inputs?: ToolInputValues
    parameters?: Record<string, ParameterValue>
    canvas?: ToolCanvas
    premap?: boolean
    ratio?: RatioId
  },
): ToolRunRequest {
  const parameters = { ...defaultToolParameters(tool), ...options.parameters }
  const inputs = { ...defaultToolInputs(tool), ...options.inputs }
  const paletteId = parameters[PALETTE_PARAMETER]
  const palette = tool.palettes.find((preset) => preset.id === paletteId) ?? tool.palettes[0]
  if (!palette) throw new Error(`${tool.id} declares no palette presets`)
  const grain = Number(parameters[GRAIN_PARAMETER] ?? 0)
  const blend = options.seedBlend && options.seedBlend.to !== options.seed ? options.seedBlend : undefined

  return {
    // A full blend is the end seed itself, so the stills on the seed axis are exactly the integer seeds.
    seed: blend && blend.amount >= 1 ? blend.to : options.seed,
    ...(blend && blend.amount > 0 && blend.amount < 1 ? { seedBlend: blend } : {}),
    canvas: options.canvas ?? toolCanvas(tool, options.ratio),
    palette: palette.roles,
    post: grain > 0 ? { strategy: 'grain', params: { intensity: grain } } : { strategy: 'none', params: { intensity: 0 } },
    inputs,
    parameters,
    ...(options.premap ? { premap: true as const } : {}),
  }
}
