import type { PaletteItem } from '../CommandPalette'
import type { ToolSession } from '../../hooks/useToolSession'
import type { I18n } from '../../i18n/context'
import { LOCALE_SWITCH_LABELS, type Locale } from '../../i18n/locale'
import { controlId } from '../../lib/controlId'
import { picturePresets } from '../../layout-editor/libraryTabs'
import { LAYOUT_PREFIX } from '../../tools/layout/layer'

interface PaletteContext {
  session: ToolSession
  tr: I18n['t']
  locale: Locale
  setLocale: (next: Locale) => void
  pickTool: (id: string) => void
  /** Opens a tool, then brings a control into view. */
  goTo: (toolId: string, domId: string) => void
  onHome: () => void
}

/** Everything the command palette can reach from a tool page: actions, tools, parameters and presets. */
export function toolPaletteItems({ session, tr, locale, setLocale, pickTool, goTo, onHome }: PaletteContext): PaletteItem[] {
  const { tool, tools, current } = session
  const other: Locale = locale === 'zh' ? 'en' : 'zh'
  return [
    { id: 'action:reshuffle', group: 'actions', label: tr('tool.reshuffle'), run: () => session.changeSeed(current.seed + 1) },
    { id: 'action:play', group: 'actions', label: session.playing ? tr('timeline.pause') : tr('timeline.play'), shortcut: 'Space', run: session.togglePlay },
    { id: 'action:key-all', group: 'actions', label: tr('search.keyAll'), shortcut: 'Shift K', run: session.keyAll },
    { id: 'action:export', group: 'actions', label: tr('search.exportStill'), run: () => void session.handleExport() },
    { id: 'action:reset', group: 'actions', label: tr('presets.reset'), run: () => session.applyPreset(undefined) },
    { id: 'action:language', group: 'actions', label: LOCALE_SWITCH_LABELS[other], run: () => setLocale(other) },
    { id: 'action:home', group: 'actions', label: tr('search.home'), run: onHome },
    ...tools.map((item, index) => ({ id: `tool:${item.id}`, group: 'tools' as const, label: item.name, path: String(index + 1).padStart(2, '0'), keywords: item.id, shortcut: item.id === tool.id ? tr('search.current') : undefined, run: () => pickTool(item.id) })),
    ...tools.flatMap((item) => [
      ...item.inputs.filter(({ id }) => !id.startsWith(LAYOUT_PREFIX)).map((input) => ({ id: `input:${item.id}:${input.id}`, group: 'parameters' as const, label: input.label, path: `${item.name} / ${tr('step.source')}`, keywords: input.id, run: () => goTo(item.id, `tool-input-${input.id}`) })),
      ...item.parameters.filter(({ id }) => !id.startsWith(LAYOUT_PREFIX)).map((parameter) => ({ id: `param:${item.id}:${parameter.id}`, group: 'parameters' as const, label: parameter.label, path: `${item.name} / ${tr('step.adjust')}`, keywords: parameter.id, run: () => goTo(item.id, controlId(parameter.id)) })),
    ]),
    ...picturePresets(tool).map((preset) => ({ id: `preset:${preset.id}`, group: 'presets' as const, label: preset.label, path: tool.name, run: () => session.applyPreset(preset) })),
  ]
}
