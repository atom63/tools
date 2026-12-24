import type { ParameterValue } from '../engine/parameterSchema'
import { sanitizeVersion, type Version } from '../lib/versions'
import { getToolImageInfo } from '../tools/image/store'
import { defaultRatio, type RatioId } from '../tools/ratios'
import type { Timeline } from '../tools/timeline'
import type { ToolDefinition, ToolInputValues } from '../tools/types'
import { resolveConfig } from './resolve'
import type { AxisConfig, ConfigOutput, ImageRef } from './types'
import { toConfig } from './write'
import type { SeparationSettings } from '../separation/settings'

/*
 * The studio's side of the configuration format: an export writes the picture as an axis/1
 * configuration, and a dropped or chosen configuration (or an older export's sidecar) opens it,
 * made safe for the tool as it is now.
 */

export interface ImportedSidecar {
  tool: ToolDefinition
  version: Version
  /** The canvas ratio the file names (an older sidecar opens at the procedure's default). */
  ratio: RatioId
  /** The sidecar used a photo this browser no longer holds; the version shows the sample instead. */
  lostUpload: boolean
  /** `output.separation` of an axis/1 file; older sidecars have none. */
  separation: SeparationSettings | null
}

/** Whether a dropped or chosen file is meant as a sidecar rather than a photo. */
export function isJsonFile(file: File) {
  return file.type === 'application/json' || file.name.toLowerCase().endsWith('.json')
}

/** The configuration in `text` (axis/1 or an older sidecar), or undefined when it is not one. */
export function readConfigFile(text: string, tools: ToolDefinition[]): ImportedSidecar | undefined {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return undefined
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined
  if ((raw as Record<string, unknown>).format !== undefined) return readAxisConfig(raw, tools)
  const { toolId, seed, inputs, parameters, timeline } = raw as Record<string, unknown>
  const tool = tools.find((item) => item.id === toolId)
  if (!tool || typeof seed !== 'number' || typeof inputs !== 'object' || inputs === null) return undefined
  const version = sanitizeVersion(tool, { inputs, parameters, seed, timeline })
  if (!version) return undefined
  const given = inputs as Record<string, unknown>
  const lostUpload = tool.inputs.some((input) => input.kind === 'image' && typeof given[input.id] === 'string' && given[input.id] !== version.inputs[input.id])
  return { tool, version, ratio: defaultRatio(tool), lostUpload, separation: null }
}

function readAxisConfig(raw: unknown, tools: ToolDefinition[]): ImportedSidecar | undefined {
  const resolved = resolveConfig(raw, tools)
  if (!('tool' in resolved)) return undefined
  const { tool } = resolved
  const inputs: ToolInputValues = { ...resolved.texts }
  // Only a sample or an upload this browser holds can be shown; a file on disk or another configuration cannot.
  const wanted: Record<string, string | undefined> = {}
  for (const input of tool.inputs) {
    if (input.kind !== 'image') continue
    const ref = resolved.images[input.id]
    wanted[input.id] = 'sample' in ref ? `sample:${ref.sample}` : 'upload' in ref ? ref.upload : undefined
    inputs[input.id] = wanted[input.id] ?? input.defaultValue
  }
  const version = sanitizeVersion(tool, { inputs, parameters: resolved.parameters, seed: resolved.seed, timeline: resolved.timeline })
  if (!version) return undefined
  const lostUpload = Object.entries(wanted).some(([id, key]) => key === undefined || version.inputs[id] !== key)
  return { tool, version, ratio: resolved.ratio, lostUpload, separation: resolved.output.separation }
}

/** The picture an export writes, as a sparse axis/1 configuration. */
export function exportConfig(
  tool: ToolDefinition,
  state: { seed: number; t: number; inputs: ToolInputValues; parameters: Record<string, ParameterValue>; timeline: Timeline; ratio?: RatioId },
  options: { preset?: string; output: Partial<ConfigOutput> },
): AxisConfig {
  const texts: Record<string, string> = {}
  const images: Record<string, ImageRef> = {}
  const imageIds = new Set(tool.inputs.filter((input) => input.kind === 'image').map((input) => input.id))
  for (const [id, value] of Object.entries(state.inputs)) {
    if (!imageIds.has(id)) texts[id] = value
    else if (value.startsWith('upload:')) {
      const label = getToolImageInfo(value)?.label
      images[id] = label ? { upload: value, file: label } : { upload: value }
    } else images[id] = { sample: value.replace(/^sample:/, '') }
  }
  const preset = tool.presets.some((item) => item.id === options.preset) ? options.preset : undefined
  return toConfig(tool, { seed: state.seed, t: state.timeline.tracks.length ? state.t : 0, texts, images, parameters: state.parameters, timeline: state.timeline, ratio: state.ratio }, { preset, output: options.output })
}
