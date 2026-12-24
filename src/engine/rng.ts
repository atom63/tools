export interface Rng {
  next: () => number
  int: (min: number, max: number) => number
  float: (min: number, max: number) => number
  pick: <T>(values: readonly T[]) => T
  chance: (probability: number) => boolean
}

export function createRng(seed: number): Rng {
  let state = seed >>> 0

  const next = () => {
    state += 0x6d2b79f5
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  return {
    next,
    int(min, max) {
      return Math.floor(next() * (max - min + 1)) + min
    },
    float(min, max) {
      return next() * (max - min) + min
    },
    pick(values) {
      return values[Math.floor(next() * values.length)]
    },
    chance(probability) {
      return next() < probability
    },
  }
}

/**
 * A generator between two seeds: every draw is the same draw of `a` and `b`, mixed by
 * `amount` (0 = all `a`, 1 = all `b`). Both streams advance in lockstep, so an engine that
 * draws in a fixed order sees each of its random values glide from one seed's value to the
 * other's. Continuous values slide; discrete picks (`floor(next() * n)`) change one element
 * at a time, each at its own moment. That is what makes the seed a continuous axis.
 */
export function createBlendedRng(a: Rng, b: Rng, amount: number): Rng {
  const t = Math.min(1, Math.max(0, amount))
  const next = () => {
    const x = a.next()
    const y = b.next()
    // Keep the result inside [0, 1) like a plain draw.
    return Math.min(0.9999999999, x + (y - x) * t)
  }
  return {
    next,
    int(min, max) {
      return Math.floor(next() * (max - min + 1)) + min
    },
    float(min, max) {
      return next() * (max - min) + min
    },
    pick(values) {
      return values[Math.floor(next() * values.length)]
    },
    chance(probability) {
      return next() < probability
    },
  }
}
