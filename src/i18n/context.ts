import { createContext, useContext } from 'react'
import type { ToolDefinition } from '../tools/types'
import type { Locale } from './locale'
import type { MessageKey } from './messages/zh'

export interface I18n {
  locale: Locale
  setLocale: (locale: Locale) => void
  /** A UI string, with `{name}` placeholders filled from `vars`. */
  t: (key: MessageKey, vars?: Record<string, string | number>) => string
  /** The tool with its names, labels and hints in the current language (see `localizeTool`). */
  tool: (tool: ToolDefinition) => ToolDefinition
  /** A UI string whose key is built at run time (`recipe.<id>`); `fallback` when it is missing. */
  text: (key: string, fallback: string) => string
  /** A bundled sample photo's name. */
  sample: (key: string, fallback: string) => string
  /** How long ago something happened, for a list: "just now", "2 hours ago", and the day after a week. */
  ago: (at: number) => string
}

export const I18nContext = createContext<I18n | undefined>(undefined)

export function useI18n(): I18n {
  const value = useContext(I18nContext)
  if (!value) throw new Error('useI18n needs an <I18nProvider> above it')
  return value
}
