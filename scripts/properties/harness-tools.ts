import { tools } from '../../src/tools'
import { loadAllSampleImages, SAMPLE_IMAGES } from '../../src/tools/image/store'
import type { ToolDefinition } from '../../src/tools/types'
import { readToolAsset } from '../toolAssets'
import { fc } from './harness'

let ready: Promise<void> | undefined

/** Every tool prepared and every sample decoded, once per process, as verify-tools does. */
export function prepareTools() {
  ready ??= (async () => {
    await loadAllSampleImages(readToolAsset)
    for (const tool of tools) {
      await tool.prepare?.(readToolAsset)
      for (const preset of tool.presets) await tool.prepareFor?.(preset.parameters ?? {}, readToolAsset)
      for (const parameter of tool.parameters) {
        if (parameter.kind === 'select') for (const value of parameter.options) await tool.prepareFor?.({ [parameter.id]: value }, readToolAsset)
      }
    }
  })()
  return ready
}

export function tool(id: string): ToolDefinition {
  const found = tools.find((candidate) => candidate.id === id)
  if (!found) throw new Error(`no tool ${id}`)
  return found
}

/** One of a select parameter's options. */
export function option(definition: ToolDefinition, id: string) {
  const parameter = definition.parameters.find((candidate) => candidate.id === id)
  if (!parameter || parameter.kind !== 'select') throw new Error(`${definition.id}: no select ${id}`)
  return fc.constantFrom(...parameter.options.map(String))
}

/** A value on a range parameter's slider steps. */
export function stop(definition: ToolDefinition, id: string) {
  const parameter = definition.parameters.find((candidate) => candidate.id === id)
  if (!parameter || parameter.kind !== 'range') throw new Error(`${definition.id}: no range ${id}`)
  const steps = Math.round((parameter.max - parameter.min) / parameter.step)
  return fc.integer({ min: 0, max: steps }).map((i) => Number((parameter.min + i * parameter.step).toFixed(6)))
}

export const sampleKey = fc.constantFrom(...SAMPLE_IMAGES.filter(({ scene }) => !scene).map((sample) => sample.key))
export const toolSeed = fc.integer({ min: 1, max: 99_999 })

/**
 * Any setting of a tool's controls: every select option and every slider stop. `own` leaves the
 * shared layers (layout.*, post.*) at their defaults.
 */
export function anyParameters(definition: ToolDefinition, options: { own?: boolean } = {}) {
  const entries: [string, fc.Arbitrary<string | number>][] = []
  for (const parameter of definition.parameters) {
    if (options.own && /^(layout|post)\./.test(parameter.id)) continue
    // A third of the time a control keeps its default, so the defaults' neighbourhood is well covered.
    const keep = fc.constant(parameter.defaultValue as string | number)
    if (parameter.kind === 'select') entries.push([parameter.id, fc.oneof({ arbitrary: keep, weight: 1 }, { arbitrary: option(definition, parameter.id), weight: 2 })])
    else if (parameter.kind === 'range') entries.push([parameter.id, fc.oneof({ arbitrary: keep, weight: 1 }, { arbitrary: stop(definition, parameter.id), weight: 2 })])
  }
  return fc.record(Object.fromEntries(entries)) as fc.Arbitrary<Record<string, string | number>>
}
