import { createBlendedRng, createRng, type Rng } from '../engine/rng'

/**
 * The continuous seed axis. A still is an integer seed; between two seeds `a` and `b` a tool
 * runs at `seed = a` with `seedBlend = { to: b, amount }`. Amount 0 is exactly seed `a` and
 * amount 1 exactly seed `b`, byte for byte, so the in-betweens join the stills without a seam.
 */
/**
 * The largest seed. Engines fold a seed into 32 bits (`createRng(seed)` takes `seed >>> 0`, and salts multiply
 * it first), so past this two seeds would draw the same picture, and past 2^53 `seed + 1` is `seed` again.
 * Below it every salt in the tools stays an exact integer, so different seeds are different streams.
 */
export const MAX_SEED = 2 ** 31 - 1

/** A seed as the studio keeps it: a whole number from 1 to MAX_SEED. Anything else lands on the nearest one. */
export function normalizeSeed(value: number) {
  const seed = Math.round(value)
  return Number.isFinite(seed) ? Math.min(MAX_SEED, Math.max(1, seed)) : 1
}

export interface SeedBlend {
  to: number
  /** 0..1, the share of the `to` seed. */
  amount: number
}

/**
 * The generator a tool engine draws from. `salt` maps a seed to the engine's own stream
 * (e.g. `s => s * 7919 + 17`), exactly as the engine called `createRng` before.
 */
export function toolRng(seed: number, blend: SeedBlend | undefined, salt: (seed: number) => number = (s) => s): Rng {
  // `!(amount > 0)` also takes a NaN amount as the start seed, rather than a stream of NaN draws.
  if (!blend || !(blend.amount > 0) || blend.to === seed) return createRng(salt(seed))
  if (blend.amount >= 1) return createRng(salt(blend.to))
  return createBlendedRng(createRng(salt(seed)), createRng(salt(blend.to)), blend.amount)
}

/** Display form of a point on the seed axis: `12`, or `12→13 · 40%`. */
export function formatSeedPoint(seed: number, blend?: SeedBlend) {
  if (!blend || !(blend.amount > 0) || blend.to === seed) return String(seed)
  if (blend.amount >= 1) return String(blend.to)
  return `${seed}→${blend.to} · ${Math.min(99, Math.max(1, Math.round(blend.amount * 100)))}%`
}
