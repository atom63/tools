import { phraseBreakAt } from '../tools/layout/phrases'
import { isCjk } from '../tools/layout/typeset'
import type { LayoutText } from '../page/types'
import { isAmount, isFigure, nameAt, numberIn, readRows, readTimes, timesAt } from '../tools/data-chart/rows'

/* What a dense poster (dense.ts) says, and how its words are broken into lines. */

export interface DenseWords {
  title: string
  subtitle: string
  /** Short facts: the first is the one that is set large. */
  facts: string[]
  /** A head and what it says, or only the latter. */
  notes: { head?: string; body: string }[]
  /** As a Data Chart is typed. */
  rows: string
}

/** The Chinese faces have no en dash; a hyphen between two times or dates says the same. */
const typed = (text: string) => (han(text) ? text.replace(/–/g, '-') : text)

export const han = (text: string) => [...text].some(isCjk)

/** Particles that belong to what stands before them (de, le, zhe, guo, men, ma, ne, ba). */
const AFTER = /^[\u7684\u4e86\u7740\u8fc7\u4eec\u5417\u5462\u5427]/
const LEANS = /^(a|an|the|of|to|in|on|at|and|or|for|by|with|from|is)$/i

/** A title in `count` lines, broken where the longest is shortest: between words, or between characters where it has no words,
 * never inside a Latin word or a number, and by choice not inside a Chinese one. */
export function titleLines(title: string, most: number): string[] {
  const words = title.trim().split(/\s+/)
  // Three characters are one line: two of them over a third look like a mistake.
  const count = words.length === 1 && han(title) ? Math.min(most, Math.max(1, Math.floor([...title.trim()].length / 2))) : most
  const parts = words.length >= count ? words : (title.replace(/\s+/g, '').match(/[A-Za-zÀ-ɏ0-9.,:'’%+-]+|./gu) ?? [])
  const glue = words.length >= count ? ' ' : ''
  if (parts.length < count || (glue === '' && !han(title))) return words
  const long = (line: string[]) => [...line.join(glue)].reduce((sum, char) => sum + (isCjk(char) ? 1.8 : 1), 0)
  // How many of the breaks fall inside a phrase.
  const inside = (lines: string[][]) => {
    let at = 0
    return lines.slice(0, -1).filter((line) => !phraseBreakAt(parts.join(''), (at += [...line.join('')].length))).length
  }
  let best: { lines: string[][]; cost: number } | undefined
  const split = (from: number, left: number, lines: string[][]) => {
    if (left === 1) {
      const all = [...lines, parts.slice(from)]
      // A line of words ends best where the sentence takes a breath, and badly on a word that leans on the next.
      const ends = glue ? all.slice(0, -1).reduce((sum, line) => sum + (/[,.:;!?\uff0c\u3002\uff1a\uff1b\uff01\uff1f]$/.test(line.at(-1)!) ? -4 : LEANS.test(line.at(-1)!) ? 3 : 0), 0) : inside(all) * 1.9
      const cost = Math.max(...all.map(long)) - Math.min(...all.map(long)) / 100 + ends
      if (!best || cost < best.cost) best = { lines: all, cost }
      return
    }
    for (let to = from + 1; to <= parts.length - left + 1; to += 1) split(to, left - 1, [...lines, parts.slice(from, to)])
  }
  split(0, count, [])
  // A short Chinese title stays whole rather than lose one character to a line of its own, or break inside a phrase.
  if (!glue && parts.length <= 6 && parts.every(isCjk) && (inside(best!.lines) || best!.lines.some((line) => line.length === 1 || AFTER.test(line[0])))) return [parts.join('')]
  return best!.lines.map((line) => line.join(glue))
}

/** The words of a page's layout as a dense poster takes them: a short first line of a paragraph is its head. */
export function denseWords(words: Record<LayoutText, string>, rows: string): DenseWords {
  const notes = typed(words.body).split(/\n\s*\n/).flatMap((paragraph) => {
    const [head, ...rest] = paragraph.trim().split('\n')
    if (!head) return []
    const short = head.length <= (han(head) ? 12 : 30)
    return [short && rest.length ? { head, body: rest.join('\n') } : { body: [head, ...rest].join('\n') }]
  })
  return { title: typed(words.title), subtitle: typed(words.subtitle), facts: words.meta.split(/\s*[·•|\n\u3000]\s*/).filter(Boolean).map(typed), notes, rows }
}

/** What rows can be drawn as, the kind that says most about them first. */
export function kindsOf(rows: string): ('timeline' | 'bars' | 'table' | 'grid')[] {
  const read = readRows(rows).rows
  const column = timesAt(read.map(({ cells }) => cells))
  const times = readTimes(read.map(({ cells }) => cells[column]))
  // Moments without a length are a list: on a line of time they leave most of the page empty.
  const lasts = times.kind !== 'number' && times.spans.filter((span) => span && span.to > span.from).length > read.length / 2
  // Amounts of one thing: three days beside one week, or the hours things start at, are no lengths to compare.
  const units = new Set(read.map(({ cells }) => (cells[1] ?? '').replace(/[\d\s.,:]/g, '').toLowerCase().replace(/(?<=[a-z]{2})s$/, '')))
  const counts = read.length > 1 && units.size === 1 && read.every(({ cells }) => !isAmount(cells[0]) && numberIn(cells[1]) !== undefined) && !read.every(({ cells }) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(cells[1].trim()))
  return [...(lasts ? (['timeline'] as const) : []), ...(counts ? (['bars'] as const) : []), 'table', 'grid']
}

/** The number of the row that stands out, when it is short enough to be set large. */
export function figureOf(rows: string): string | undefined {
  const cells = readRows(rows).rows.find(({ marked }) => marked)?.cells
  if (!cells) return undefined
  const named = nameAt(cells, -1)
  const found = cells.find((cell, i) => i !== named && isFigure(cell) && /\d.*\d/.test(cell) && cell.length > 2 && cell.length <= 8)
  return found && `(${found})`
}
