/*
 * What the reviewer thinks of a version: yes or no, each version on its own, so a round can keep several. It is stored in
 * `.axis/<name>.verdict.json` beside the file, where an agent reads it (`axis verdicts`).
 */

/** What a "no" can be about. */
export const VERDICT_REASONS = ['structure', 'picture', 'cutout', 'copy', 'paper'] as const
export type VerdictReason = (typeof VERDICT_REASONS)[number]

export interface Verdict {
  verdict: 'yes' | 'no'
  reasons?: VerdictReason[]
}

/** A verdict as it is stored: when it was given, and the SHA-256 of the version it was given on, as its agent wrote it. */
export interface StoredVerdict extends Verdict {
  at: string
  of: string
}

/** Reads a verdict; undefined for anything else. Only a "no" has reasons. */
export function readVerdict(raw: unknown): Verdict | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined
  const { verdict, reasons } = raw as Record<string, unknown>
  if (verdict !== 'yes' && verdict !== 'no') return undefined
  const named = verdict === 'no' && Array.isArray(reasons) ? VERDICT_REASONS.filter((reason) => reasons.includes(reason)) : []
  return { verdict, ...(named.length ? { reasons: named } : {}) }
}
