import { htmlLang, type Locale } from './locale'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0)

/** How long before `now` something happened; empty in the first minute, and the day once a week has passed. */
export function ago(locale: Locale, at: number, now: number): string {
  const lang = htmlLang(locale)
  const passed = now - at
  // Whole days on the calendar: last night is yesterday, however few hours ago. Rounded, as a day can have 23 or 25 hours.
  const days = Math.round((midnight(now) - midnight(at)) / DAY)
  if (passed < MINUTE) return ''
  const relative = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' })
  const text =
    days >= 7
      ? new Intl.DateTimeFormat(lang, { month: 'short', day: 'numeric', ...(new Date(at).getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }) }).format(at)
      : days >= 1
        ? relative.format(-days, 'day')
        : passed >= HOUR
          ? relative.format(-Math.floor(passed / HOUR), 'hour')
          : relative.format(-Math.floor(passed / MINUTE), 'minute')
  // Chinese is set with a space between a number and the words around it.
  return locale === 'zh' ? text.replace(/\s*(\d+)\s*/g, ' $1 ').trim() : text
}
