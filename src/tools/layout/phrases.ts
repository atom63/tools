/**
 * Where Chinese text may break: a line, a title split or a stagger cut goes between words, never
 * inside one. Two segmenters vote, since each alone splits some words wrongly (BudouX: 博物|馆,
 * 光|影实验室; the ICU dictionary: 极|简):
 * - BudouX (Google's Simplified Chinese phrase model, vendored as budouxZhHans.generated.ts by
 *   scripts/layout/sync-budoux-model.ts, scored below as BudouX's own Parser does), loaded lazily
 *   with the layout faces (`loadPhrases` in the layer's prepareFor);
 * - `Intl.Segmenter` word boundaries (the ICU dictionary every browser and Node ships).
 * A gap both mark is a strong break (2). The dictionary is the surer of the two on short words, so a
 * gap only it marks is a fair break (1.5) and a gap only BudouX marks a poor one (0.5, 城市更|新计划).
 * Lines break at 1 and above; title cuts weigh the strength against balance. Latin is not affected:
 * it breaks at spaces as before.
 */

interface PhraseParser {
  parseBoundaries(sentence: string): number[]
}

/** BudouX's boundary scorer (Apache-2.0, github.com/google/budoux), for one model and BMP-only text. */
export function budouxParser(model: Record<string, Record<string, number>>): PhraseParser {
  const groups = new Map(Object.entries(model).map(([k, v]) => [k, new Map(Object.entries(v))]))
  let total = 0
  for (const group of groups.values()) for (const value of group.values()) total += value
  const get = (group: string, key: string) => groups.get(group)?.get(key) ?? 0
  return {
    parseBoundaries(sentence) {
      const chars = Array.from(sentence)
      const offsets: number[] = []
      let unit = 0
      for (const ch of chars) {
        offsets.push(unit)
        unit += ch.length
      }
      const out: number[] = []
      for (let i = 1; i < chars.length; i += 1) {
        const c = (k: number) => chars[i + k]
        let score = -total
        if (i > 2) score += 2 * (get('UW1', c(-3)) + get('TW1', c(-3) + c(-2) + c(-1)))
        if (i > 1) score += 2 * (get('UW2', c(-2)) + get('BW1', c(-2) + c(-1)) + get('TW2', c(-2) + c(-1) + c(0)))
        score += 2 * (get('UW3', c(-1)) + get('UW4', c(0)) + get('BW2', c(-1) + c(0)))
        if (i + 1 < chars.length) score += 2 * (get('UW5', c(1)) + get('BW3', c(0) + c(1)) + get('TW3', c(-1) + c(0) + c(1)))
        if (i + 2 < chars.length) score += 2 * (get('UW6', c(2)) + get('TW4', c(0) + c(1) + c(2)))
        if (score > 0 && !/^\p{M}$/u.test(c(0))) out.push(offsets[i])
      }
      return out
    },
  }
}

let parser: PhraseParser | undefined
let loading: Promise<void> | undefined

/** Loads the phrase model; undefined once it is loaded. */
export function loadPhrases(): Promise<void> | undefined {
  if (parser) return undefined
  loading ??= import('./budouxZhHans.generated').then(({ model }) => {
    parser = budouxParser(model)
    memo.clear()
  })
  return loading
}

const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter('zh-Hans', { granularity: 'word' }) : undefined

/** Code-point offsets from UTF-16 ones. */
function toPoints(text: string, units: Iterable<number>): number[] {
  const wanted = new Set(units)
  const out: number[] = []
  let unit = 0
  let point = 0
  for (const char of text) {
    if (wanted.has(unit) && point > 0) out.push(point)
    unit += char.length
    point += 1
  }
  return out
}

const memo = new Map<string, Map<number, number> | undefined>()
const PARTICLES = new Set(Array.from('的了着们'))

/**
 * Break strength by code-point offset (a break before that character): 2 where both segmenters
 * mark a boundary, 1 where one does. Undefined when neither is available: then any gap may break.
 */
export function breakStrengths(text: string): Map<number, number> | undefined {
  if (memo.has(text)) return memo.get(text)
  let out: Map<number, number> | undefined
  if (parser || segmenter) {
    out = new Map()
    const phrase = new Set(parser ? toPoints(text, parser.parseBoundaries(text)) : [])
    const word = new Set(segmenter ? toPoints(text, Array.from(segmenter.segment(text), (s) => s.index)) : [])
    for (const offset of new Set([...phrase, ...word])) {
      // With one segmenter only, its breaks count as strong.
      const strength = !parser || !segmenter ? 2 : word.has(offset) ? (phrase.has(offset) ? 2 : 1.5) : 0.5
      out.set(offset, strength)
    }
    // A structural particle stays with the word before it: 书店里的|旅行, never 书店里|的旅行.
    const chars = Array.from(text)
    for (const offset of out.keys()) if (PARTICLES.has(chars[offset])) out.delete(offset)
  }
  if (memo.size > 2048) memo.clear()
  memo.set(text, out)
  return out
}

/** The break strength before code point `index` of `text`: 0 inside a word, up to 2 for a sure break. */
export function breakStrength(text: string, index: number): number {
  const strengths = breakStrengths(text)
  return strengths ? (strengths.get(index) ?? 0) : 2
}

/** Whether a line may break before code point `index` of `text`. */
export function phraseBreakAt(text: string, index: number) {
  return breakStrength(text, index) >= 1
}
