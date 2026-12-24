import type { ParameterDefinition } from '../engine/parameterSchema'
import { PALETTE_PARAMETER } from '../tools/request'
import type { ToolDefinition } from '../tools/types'
import type { Locale } from './locale'
import { enTools } from './tools/en'
import type { ParameterText, ToolTexts } from './tools/types'
import { zhTools } from './tools/zh'

export const TOOL_TEXTS: Record<Locale, ToolTexts> = { zh: zhTools, en: enTools }

/** A parameter's text: the tool's own entry over the shared one, field by field. */
export function parameterText(texts: ToolTexts, toolId: string, parameterId: string): ParameterText {
  const own = texts.tools[toolId]?.params[parameterId]
  const shared = texts.shared.params[parameterId]
  return {
    label: own?.label ?? shared?.label,
    hint: own?.hint ?? shared?.hint,
    options: { ...shared?.options, ...own?.options },
  }
}

export function inputText(texts: ToolTexts, toolId: string, inputId: string) {
  return texts.tools[toolId]?.inputs[inputId] ?? texts.shared.inputs[inputId]
}

function localizeParameter(texts: ToolTexts, toolId: string, parameter: ParameterDefinition): ParameterDefinition {
  const text = parameterText(texts, toolId, parameter.id)
  const label = text.label ?? parameter.label
  const hint = text.hint ?? parameter.hint
  if (parameter.kind !== 'select') return { ...parameter, label, hint }
  const options = parameter.id === PALETTE_PARAMETER ? texts.shared.palettes : text.options
  return {
    ...parameter,
    label,
    hint,
    optionLabels: Object.fromEntries(parameter.options.map((option) => [option, options?.[option] ?? parameter.optionLabels?.[option] ?? option])),
  }
}

const cache = new WeakMap<ToolDefinition, Partial<Record<Locale, ToolDefinition>>>()

/**
 * The tool as the studio shows it in one language: the same definition (same ids, values and
 * `run`) with its names, labels, hints, option labels, presets, palettes and stat tiles taken from
 * the dictionary. Text the tool draws into its picture is untouched. Missing entries fall back to
 * the definition's own text; `npm run verify:i18n` keeps that from happening.
 */
export function localizeTool(tool: ToolDefinition, locale: Locale): ToolDefinition {
  const cached = cache.get(tool)?.[locale]
  if (cached) return cached
  const texts = TOOL_TEXTS[locale]
  const own = texts.tools[tool.id]
  const summarize = tool.summarize
  const localized: ToolDefinition = {
    ...tool,
    name: own?.name ?? tool.name,
    description: own?.description ?? tool.description,
    inputs: tool.inputs.map((input) => ({ ...input, label: inputText(texts, tool.id, input.id) ?? input.label })),
    parameters: tool.parameters.map((parameter) => localizeParameter(texts, tool.id, parameter)),
    palettes: tool.palettes.map((palette) => ({ ...palette, label: texts.shared.palettes[palette.id] ?? palette.label })),
    presets: tool.presets.map((preset) => ({ ...preset, label: own?.presets[preset.id] ?? preset.label })),
    summarize: summarize
      ? (stats) =>
          summarize(stats).map((tile) => ({
            label: texts.shared.stats[tile.label] ?? tile.label,
            value: texts.shared.statValues[tile.value] ?? tile.value,
          }))
      : undefined,
  }
  cache.set(tool, { ...cache.get(tool), [locale]: localized })
  return localized
}
