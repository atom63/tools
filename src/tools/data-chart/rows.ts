/* What is typed for a chart, read as rows, times and numbers. */

export interface Row {
  cells: string[]
  /** Typed with a `*` in front: the row that stands out. */
  marked: boolean
}

export interface Rows {
  /** The first line typed with a `#` in front: what the columns are. */
  head?: string[]
  rows: Row[]
}

/** Lines of columns: a tab or two spaces part one column from the next. */
export function readRows(text: string): Rows {
  const out: Rows = { rows: [] }
  for (const line of text.split('\n')) {
    const said = line.trim()
    const sign = /^[*#]/.exec(said)?.[0]
    const rest = said.slice(sign ? 1 : 0).trim()
    if (!rest) continue
    const cells = rest.split(/\t+|\s{2,}/)
    if (sign === '#' && !out.head) out.head = cells
    else out.rows.push({ cells, marked: sign === '*' })
  }
  return out
}

/** What a Chinese keyboard types in place of a colon, a minus and a dash. */
const plain = (text: string) => text.replace(/[：∶]/g, ':').replace(/[−－]/g, '-').replace(/[–—~～〜至到]/g, '-').replace(/，/g, ',')

const NUMBER = String.raw`(?:\d{1,3}(?:[, ]\d{3})+(?!\d)|\d+)(?:\.\d+)?|\.\d+`
const TIMES_AS: Record<string, number> = { 万: 1e4, 亿: 1e8, k: 1e3, K: 1e3 }
const MEASURED = new RegExp(String.raw`(?<![\d.])(-?)[^\p{L}\d.\s-]?(?:(\d+):(\d{2})(?::(\d{2}))?(\.\d+)?|(${NUMBER})(?:\s?([万亿]|[kK](?!\p{L})))?)`, 'u')

/** The first number in a cell. A time counts as how long it is, `1.2万` as 12,000. */
export function numberIn(cell = ''): number | undefined {
  const found = MEASURED.exec(plain(cell))
  if (!found) return undefined
  const [, minus, first, second, third, part = '', number, unit] = found
  const long = number === undefined ? (third === undefined ? Number(first) * 60 + Number(second + part) : Number(first) * 3600 + Number(second) * 60 + Number(third + part)) : Number(number.replace(/[, ]/g, '')) * (TIMES_AS[unit] ?? 1)
  return minus ? -long : long
}

/** Says a number and little more: `31`, `¥12`, `05:40`, `41 cm`. */
export const isFigure = (cell = '') => /^[^\p{L}]*\d[^\p{L}]*\p{L}{0,3}$/u.test(cell)
/** Starts with its number, whatever follows it. */
export const isAmount = (cell = '') => /^[^\p{L}\d]*\d/u.test(cell)

/**
 * Lines typed with one space or a comma before their number, `Mon 12` or `周一，12 杯`, as a name and a number. Where a line
 * has columns, or starts with its number, they stay as they are: `Room 12` is then a name.
 */
export function withAmounts(rows: string[][]): string[][] {
  if (rows.some((cells) => cells.length > 1 || isAmount(cells[0]))) return rows
  return rows.map((cells) => /^(.*\p{L}.*?)[\s,:，：、]+([-−]?[^\p{L}\d\s]?(?:\d{1,3}(?: \d{3})+|\d\S*)(?:\s\p{L}+)?)$/u.exec(cells[0])?.slice(1) ?? cells)
}

/** The column that says what a row is, leaving out `without`: in a numbered list the second. */
export function nameAt(cells: string[], without: number): number {
  const left = cells.map((_, i) => i).filter((i) => i !== without)
  const [first = -1] = left
  return first >= 0 && isFigure(cells[first]) ? (left.find((i) => !isAmount(cells[i])) ?? first) : first
}

export interface Span {
  from: number
  /** The same as `from` for a moment. */
  to: number
}

/** How times are written: 19:30, counted in minutes; 3月5日, 3/5 or 2026-03-05, in days; or a year or any other number. */
export type TimeKind = 'clock' | 'date' | 'number'

export interface Times {
  spans: (Span | undefined)[]
  kind: TimeKind
  /** Some of it is after midnight, so 25:00 reads 1:00. */
  overnight: boolean
}

const DAY = 24 * 60
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const MONTH = String.raw`(${MONTHS.join('|')})[a-z]*\.?`
const DATE = new RegExp(String.raw`(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)|(?:(\d{4})年)?(\d{1,2})月(?:(\d{1,2})[日号]?)?|(\d{1,2})[日号]|\b${MONTH}\s?(\d{1,2})(?!\d)|(\d{1,2})\s?${MONTH}`, 'gi')
const CLOCK = /(\d{1,2})(?::(\d{2}))?\s?(am|pm)?(?![a-z])/gi
const COUNT = new RegExp(String.raw`(?<![\d.])-?(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+(?:\.\d+)?)`, 'g')
/** 3/14 or 12/31/2025, which is a date only where a cell says no more than that, or from one to another: 3/4 of a page is not. */
const SLASHED = String.raw`(1[0-2]|0?[1-9])/(3[01]|[12]\d|0?[1-9])(?:/(\d{4}))?`
const SLASHED_CELL = new RegExp(String.raw`^\s*${SLASHED}(?:\s?-\s?${SLASHED})?\s*$`)
/** A year for dates without one; a leap year, so that every day exists. */
const SOME_YEAR = 2024

const isClock = (cell: string) => /\d:\d{2}|\d\s?[ap]m\b/i.test(plain(cell))
const isDate = (cell: string) => cell.search(DATE) >= 0 || SLASHED_CELL.test(cell)

const kindOf = (cells: string[]): TimeKind => (cells.some(isClock) ? 'clock' : cells.some((cell) => isDate(plain(cell))) ? 'date' : 'number')

/** The column that holds the times: the first with a clock or a date, else the first of all. */
export const timesAt = (rows: string[][]): number => Math.max(0, Array.from({ length: Math.max(...rows.map((cells) => cells.length)) }, (_, i) => i).findIndex((i) => rows.some((cells) => cells[i] && (isClock(cells[i]) || isDate(plain(cells[i]))))))

function datesIn(cell: string): number[] {
  let [year, month] = [SOME_YEAR, 1]
  if (SLASHED_CELL.test(cell))
    return [...cell.matchAll(new RegExp(SLASHED, 'g'))].map(([, m, d, y]) => {
      year = Number(y ?? year)
      return Date.UTC(year, Number(m) - 1, Number(d)) / 864e5
    })
  return [...cell.matchAll(DATE)].map(([, y1, m1, d1, y2, m2, d2, d3, m4, d4, d5, m5]) => {
    year = Number(y1 ?? y2 ?? year)
    const named = m4 ?? m5
    month = named ? MONTHS.indexOf(named.slice(0, 3).toLowerCase()) + 1 : Number(m1 ?? m2 ?? month)
    return Date.UTC(year, month - 1, Number(d1 ?? d2 ?? d3 ?? d4 ?? d5 ?? 1)) / 864e5
  })
}

function clocksIn(cell: string): number[] {
  const found = [...cell.matchAll(CLOCK)]
  return found.map(([, hours, minutes = '0', half], i) => {
    // 9-11am: the first is in the half day of the second.
    const part = (half ?? (found[i + 1]?.[3] && Number(hours) <= Number(found[i + 1][1]) ? found[i + 1][3] : '')).toLowerCase()
    return ((part ? Number(hours) % 12 : Number(hours)) + (part === 'pm' ? 12 : 0)) * 60 + Number(minutes)
  })
}

/** When each row is: one time or two, on one line of time. A clock that goes back has passed midnight. */
export function readTimes(cells: (string | undefined)[]): Times {
  const kind = kindOf(cells.map((cell = '') => cell))
  let overnight = false
  let latest = -Infinity
  const spans = cells.map((cell = ''): Span | undefined => {
    const text = plain(cell)
    const said = kind === 'clock' ? clocksIn(text) : kind === 'date' ? datesIn(text) : [...text.matchAll(COUNT)].map(([number]) => Number(number.replace(/,/g, '')))
    if (!said.length) return undefined
    let [from, to = from] = said
    // Half a day back is another night; less than that is only a list out of order.
    if (kind === 'clock' && from < DAY && latest - from > DAY / 2) {
      from += DAY
      to += DAY
      overnight = true
    }
    if (to < from) {
      if (kind === 'clock' && to < DAY) {
        to += DAY
        overnight = true
      } else [from, to] = [to, from]
    }
    latest = Math.max(latest, from)
    return { from, to }
  })
  return { spans, kind, overnight }
}

const STEPS: Record<TimeKind, number[]> = { clock: [1, 2, 5, 10, 15, 30, 60, 120, 180, 240, 360, 720, 1440], date: [1, 2, 7, 14, 28, 56, 91, 182, 364], number: [] }

/** Round places on a scale, at most `most` of them, all from `from` to `to`; whole ones where the ends are whole. */
export function ticks(from: number, to: number, kind: TimeKind, most: number): number[] {
  const long = to - from
  if (!(long > 0)) return [from]
  const fits = (step: number) => long / step <= most - 1
  const least = Number.isInteger(from) && Number.isInteger(to) ? 1 : 0
  let step = STEPS[kind].find(fits)
  for (let ten = 10 ** Math.floor(Math.log10(long / most)); !step; ten *= 10) step = [1, 2, 5].map((by) => by * ten).find((by) => by >= least && fits(by))
  // Days have no round number, so they are counted from the first one.
  const start = kind === 'date' ? from : Math.ceil(from / step - 1e-9) * step
  const out: number[] = []
  for (let i = 0; start + i * step <= to + step * 1e-9; i += 1) out.push(Number((start + i * step).toPrecision(12)))
  return out
}

export function sayTime(at: number, { kind, overnight }: Pick<Times, 'kind' | 'overnight'>): string {
  if (kind === 'number') return String(at)
  if (kind === 'date') {
    const day = new Date(at * 864e5)
    return `${day.getUTCMonth() + 1}/${day.getUTCDate()}`
  }
  const minutes = Math.round(overnight ? at % DAY : at)
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`
}

/** The column each span stands in, so that none stands on another: the first that is free. */
export function sideBySide(spans: Span[]): number[] {
  const free: number[] = []
  const order = spans.map((_, i) => i).sort((a, b) => spans[a].from - spans[b].from)
  const out = spans.map(() => 0)
  for (const i of order) {
    const { from, to } = spans[i]
    let at = free.findIndex((until) => until <= from)
    if (at < 0) at = free.length
    free[at] = to > from ? to : from + 1e-9
    out[i] = at
  }
  return out
}
