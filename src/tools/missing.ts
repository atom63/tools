/* What a tool was asked to set and has no glyph for. A tool draws what it can and leaves the rest out, so the words alone do not tell. */

const missed = new Set<string>()

/** Called where a glyph is looked up and no face has it. */
export function noteMissing(char: string) {
  if (char.trim()) missed.add(char)
}

/** Runs a tool and returns, beside what it drew, the characters of `words` it had to leave out. */
export function withMissing<T>(words: Iterable<string>, run: () => T): { value: T; missing: string[] } {
  missed.clear()
  const value = run()
  // Only what a person wrote: a tool's own marks are not theirs to change. A tool may have set a word in capitals.
  const asked = new Set(Array.from([...words].join('')))
  const missing = [...asked].filter((char) => missed.has(char) || missed.has(char.toUpperCase()))
  missed.clear()
  return { value, missing }
}
