import type { Finish } from '../finish/finish'
import type { AxisPage, TextElement } from '../page/types'
import list from './formulas.json'

/*
 * The short names a poster can be asked for with: idea + look + fx + deco. `formulas.json` is the one list of them;
 * the CLI, the poster-layout skill and any page that shows them read it.
 */

export const FORMULA_KINDS = ['idea', 'look', 'fx', 'deco'] as const
export type FormulaKind = (typeof FORMULA_KINDS)[number]

export interface Formula {
  id: string
  kind: FormulaKind
  /** What people type. */
  name: string
  en: string
  aliases?: string[]
  /** For a name with a gap in it (「拆开看 X」): what a request that means it looks like. */
  match?: string
  /** One line in Chinese for a person who picks. */
  says: string
  /** How it is built, for whoever makes the page. */
  how: string
  fits: string
  watch?: string
  /** The page keys that make it, where keys alone do. */
  page?: Partial<Pick<AxisPage, 'paper' | 'effects' | 'wear' | 'film' | 'light'>>
  /** The finish of the title. */
  title?: Finish
  /** Other words for it that change the finish of the title. */
  variants?: Record<string, Partial<Finish>>
  /** Ids it does not go with. */
  never?: string[]
  /** A page file to start from, from the root of the repository. */
  example?: string
  /** The recipe in full. */
  doc?: string
  /** A tool or field it waits for: until then it cannot be made here. */
  needs?: string
}

export const FORMULAS = list as unknown as Formula[]

export interface FormulaRequest {
  formulas: Formula[]
  subject?: string
  count?: number
  /** `layout`: many facts round one structure; `fx`: five or six surface layers. */
  dense: ('layout' | 'fx')[]
  /** 「平印」: no fx and no deco. */
  plain: boolean
  /** 「留白」: few words, much room. */
  sparse: boolean
  /** Parts of the request that name nothing known. */
  unknown: string[]
  /** What does not go together, or cannot be made yet. */
  notes: string[]
}

const QUOTED = '「[^」]*」|“[^”]*”|"[^"]*"|《[^》]*》'
const SUBJECT_WORD = '(?:题目|主题|subject)\\s*[:是]?\\s*'
const QUOTED_SUBJECT = new RegExp(`${SUBJECT_WORD}(${QUOTED})`, 'i')
const SUBJECT = new RegExp(`${SUBJECT_WORD}([^|,。;+]+)`, 'i')
/** 「3 张」, not 「3 张床」. */
const COUNT = /(\d+)\s*(?:张(?!\p{Script=Han})|posters?\b)/iu

const escaped = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** A Latin word is matched whole, so that "card" is not found in "discard"; Han has no word edges. */
const wordPattern = (name: string) => {
  const word = name.normalize('NFKC').toLowerCase()
  return /^[\x20-\x7e]+$/.test(word) ? `(?<![a-z0-9-])${escaped(word)}(?![a-z0-9-])` : escaped(word)
}

interface Name {
  pattern: RegExp
  length: number
  formula: Formula
}

/** Longest first: 「蓝图档案」 is a look, and 「蓝图」 inside it is not the fx. */
const NAMES: Name[] = FORMULAS.flatMap((formula) => {
  const words = [formula.name, formula.en, formula.id, ...(formula.aliases ?? []), ...Object.keys(formula.variants ?? {})]
  return words.map((word) => ({ pattern: new RegExp(wordPattern(word)), length: word.length, formula }))
}).sort((a, b) => b.length - a.length)
/** Before the names, so that what fills the gap (「拆开看一张蓝图」) is not read as one. */
const SHAPES = FORMULAS.filter((formula) => formula.match).map((formula) => ({ pattern: new RegExp(`${wordPattern(formula.name)}|[^|+,]*?(?:${formula.match})[^|+,]*`.toLowerCase()), formula }))

function withVariant(formula: Formula, text: string): Formula {
  const word = Object.keys(formula.variants ?? {}).find((variant) => text.includes(variant))
  return word ? { ...formula, title: { ...formula.title!, ...formula.variants![word] } } : formula
}

/** Reads a request such as 「满色大字 + 错版 + 电工胶带，题目 夜班，1 张」. The words of the subject are never read as names. */
export function readFormulas(request: string): FormulaRequest {
  let rest = request.normalize('NFKC')
  const take = (pattern: RegExp) => {
    const found = rest.match(pattern)
    // What was read becomes a break, so that the text on both sides does not grow together into another name.
    if (found) rest = rest.replace(pattern, '|')
    return found
  }
  const quoted = take(QUOTED_SUBJECT)?.[1]
  const count = take(COUNT)?.[1]
  const subject = (quoted?.slice(1, -1) ?? take(SUBJECT)?.[1])?.trim()
  rest = rest.toLowerCase()
  const dense: FormulaRequest['dense'] = []
  if (take(/dense\s+(layout|排法|mode)/)) dense.push('layout')
  if (take(/dense\s+fx/)) dense.push('fx')
  const plain = take(/平印/) !== null
  // The look 「诗集留白」 has the word in its name.
  const sparse = /(?<!诗集)留白/.test(rest) && take(/(?<!诗集)留白/) !== null

  const found = new Set<Formula>()
  for (const { pattern, formula } of SHAPES) if (take(pattern)) found.add(formula)
  for (const { pattern, formula } of NAMES) while (take(pattern)) found.add(formula)
  const formulas = FORMULAS.filter((formula) => found.has(formula)).map((formula) => withVariant(formula, request))
  const unknown = rest.split(/[|+,。;\n]/).map((part) => part.trim()).filter((part) => /[\p{L}\p{N}]/u.test(part))
  return { formulas, subject: subject || undefined, count: count ? Number(count) : undefined, dense, plain, sparse, unknown, notes: clashes(formulas) }
}

function clashes(formulas: Formula[]): string[] {
  const notes = formulas.filter((formula) => formula.needs).map((formula) => `${formula.name} needs "${formula.needs}": check \`axis tools\` and \`axis describe page\` for it first`)
  for (const [index, a] of formulas.entries()) {
    for (const b of formulas.slice(index + 1)) {
      if (a.never?.includes(b.id) || b.never?.includes(a.id)) notes.push(`${a.name} and ${b.name} do not go together`)
      else if (a.page?.film && b.page?.film) notes.push(`${a.name} and ${b.name} are both a film: only one can lie on the page`)
      else if (a.page?.paper && b.page?.paper) notes.push(`${a.name} and ${b.name} both choose the paper: only one can`)
    }
  }
  return notes
}

/** The texts a finish goes on: the largest, all of them when the title is set in pieces of one size. */
function titleOf(page: AxisPage): Set<unknown> {
  const texts = page.elements.filter((element): element is TextElement => 'text' in element)
  const largest = Math.max(...texts.map((text) => text.size ?? 0))
  return new Set(texts.filter((text) => (text.size ?? 0) === largest))
}

export interface AppliedFormulas {
  page: AxisPage
  applied: Formula[]
  /** These are pieces on the page and have to be built by hand. */
  byHand: Formula[]
}

/**
 * Puts the named fx and films on a page. An fx takes the place of the surface the page had, a film that of its film;
 * words, pictures and pieces stay.
 */
export function applyFormulas(page: AxisPage, formulas: Formula[]): AppliedFormulas {
  const surface = formulas.filter((formula) => formula.kind === 'fx' || formula.kind === 'deco')
  const applied = surface.filter((formula) => formula.page || formula.title)
  const next: AxisPage = { ...page }
  if (applied.some((formula) => formula.kind === 'fx')) {
    for (const key of ['paper', 'effects', 'wear', 'light', 'finish'] as const) delete next[key]
    next.elements = next.elements.map((element) => {
      if (!('text' in element)) return element
      const plain = { ...element }
      delete plain.finish
      return plain
    })
  }
  for (const { page: keys, title } of applied) {
    Object.assign(next, keys, keys?.effects ? { effects: { ...next.effects, ...keys.effects } } : {})
    if (!title) continue
    const titles = titleOf(next)
    next.elements = next.elements.map((element) => (titles.has(element) ? { ...element, finish: title } : element))
  }
  return { page: next, applied, byHand: surface.filter((formula) => !applied.includes(formula)) }
}
