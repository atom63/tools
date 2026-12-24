import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { I18nContext, type I18n } from './context'
import { ago } from './ago'
import { format } from './format'
import { detectLocale, htmlLang, storeLocale, type Locale } from './locale'
import { localizeTool, TOOL_TEXTS } from './localizeTool'
import { MESSAGES } from './messages'

/** Holds the studio's language. Everything that shows text reads it through `useI18n()`. */
export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(detectLocale)

  useEffect(() => {
    document.documentElement.lang = htmlLang(locale)
  }, [locale])

  const setLocale = useCallback((next: Locale) => {
    storeLocale(next)
    setLocaleState(next)
  }, [])

  const value = useMemo<I18n>(() => {
    const messages = MESSAGES[locale]
    const texts = TOOL_TEXTS[locale]
    return {
      locale,
      setLocale,
      t: (key, vars) => format(messages[key], vars),
      tool: (tool) => localizeTool(tool, locale),
      text: (key, fallback) => (key in messages ? messages[key as keyof typeof messages] : fallback),
      sample: (key, fallback) => texts.shared.samples[key] ?? fallback,
      ago: (at) => ago(locale, at, Date.now()) || messages['index.justNow'],
    }
  }, [locale, setLocale])

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}
