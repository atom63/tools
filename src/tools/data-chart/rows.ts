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

/** The first number in a cell, thousands parted by commas or not. */
export function numberIn(cell = ''): number | undefined {
  const found = /-?\d+(?:,\d{3})*(?:\.\d+)?/.exec(cell)
  return found ? Number(found[0].replace(/,/g, '')) : undefined
}

export const isFigure = (cell = '') => /^[^\p{L}]*\d[^\p{L}]*\p{L}{0,3}$/u.test(cell)

export interface Span {
  from: number
  /** The same as `from` for a moment. */
  to: number
}

export interface Times {
  spans: (Span | undefined)[]
  /** Written 19:30, so counted in minutes. */
  clock: boolean
  /** Some of it is after midnight, so 25:00 reads 01:00. */
  overnight: boolean
}

const DAY = 24 * 60
const ONE = /(\d+):(\d{2})|\d+(?:\.\d+)?/g

/** When each row is: one time or two, on one line of time. A clock that goes back has passed midnight. */
export function readTimes(cells: string[]): Times {
  const clock = cells.some((cell) => /\d:\d{2}/.test(cell))
  let overnight = false
  let latest = -Infinity
  const spans = cells.map((cell): Span | undefined => {
    const said = [...cell.matchAll(ONE)].map(([all, hours, minutes]) => (hours ? Number(hours) * 60 + Number(minutes) : clock ? Number(all) * 60 : Number(all)))
    if (!said.length) return undefined
    let [from, to = from] = said
    // Half a day back is another night; less than that is only a list out of order.
    if (clock && from < DAY && latest - from > DAY / 2) {
      from += DAY
      to += DAY
      overnight = true
    }
    if (to < from) {
      if (clock && to < DAY) {
        to += DAY
        overnight = true
      } else [from, to] = [to, from]
    }
    latest = Math.max(latest, from)
    return { from, to }
  })
  return { spans, clock, overnight }
}

/** Round places on a scale, at most `most` of them, all from `from` to `to`. */
export function ticks(from: number, to: number, clock: boolean, most: number): number[] {
  const long = to - from
  if (!(long > 0)) return [from]
  const fits = (step: number) => long / step <= most - 1
  const clocks = [1, 2, 5, 10, 15, 30, 60, 120, 180, 240, 360, 720, 1440]
  let step = clock ? clocks.find(fits) : undefined
  for (let ten = 10 ** Math.floor(Math.log10(long / most)); !step; ten *= 10) step = [1, 2, 5].map((by) => by * ten).find(fits)
  const out: number[] = []
  for (let i = Math.ceil(from / step - 1e-9); i * step <= to + step * 1e-9; i += 1) out.push(Number((i * step).toPrecision(12)))
  return out
}

export function sayTime(at: number, { clock, overnight }: Pick<Times, 'clock' | 'overnight'>): string {
  if (!clock) return String(at)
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
