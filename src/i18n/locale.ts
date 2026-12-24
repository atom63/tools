/** The studio's two languages. Chinese is `zh` (Simplified), everything else falls back to `en`. */
export type Locale = 'zh' | 'en'

export const LOCALES: Locale[] = ['zh', 'en']

const STORAGE_KEY = 'axis-studio:locale'

function parseLocale(value: string | null | undefined): Locale | undefined {
  if (!value) return undefined
  const lower = value.toLowerCase()
  if (lower.startsWith('zh')) return 'zh'
  if (lower.startsWith('en')) return 'en'
  return undefined
}

/**
 * The language to open in: `?lang=zh|en` in the URL first (links and the verifiers use it), then
 * the visitor's last choice, then the browser languages (any `zh-*` is Chinese), else English.
 */
export function detectLocale(): Locale {
  if (typeof window === 'undefined') return 'en'
  const fromUrl = parseLocale(new URLSearchParams(window.location.search).get('lang'))
  if (fromUrl) return fromUrl
  try {
    const stored = parseLocale(window.localStorage.getItem(STORAGE_KEY))
    if (stored) return stored
  } catch {
    // Private windows may refuse storage; the browser language decides.
  }
  const languages = navigator.languages?.length ? navigator.languages : [navigator.language]
  for (const language of languages) {
    const locale = parseLocale(language)
    if (locale) return locale
  }
  return 'en'
}

/** Remembers a choice, and keeps a `?lang=` in the URL in step so a reload keeps it too. */
export function storeLocale(locale: Locale) {
  try {
    window.localStorage.setItem(STORAGE_KEY, locale)
  } catch {
    // The choice then lasts until the page closes.
  }
  const url = new URL(window.location.href)
  if (url.searchParams.has('lang')) {
    url.searchParams.set('lang', locale)
    window.history.replaceState(window.history.state, '', url)
  }
}

/** The BCP 47 tag for `<html lang>`, which picks CJK glyph forms and screen reader voices. */
export function htmlLang(locale: Locale) {
  return locale === 'zh' ? 'zh-CN' : 'en'
}

/** Each language's own short name, for the switch: the same in both languages. */

/**
 * The switch's accessible name, in the language it switches to, so someone who cannot read the
 * current language can still find it. Like the short names, these are not translations.
 */
export const LOCALE_SWITCH_LABELS: Record<Locale, string> = { zh: '切换到中文', en: 'Switch to English' }
