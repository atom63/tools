import fc from 'fast-check'

/**
 * A property that guards a past bug fix. `fix` names the commit (and pull request) whose bug the
 * property catches: it fails on the code before that fix. A `(companion)` property holds before the
 * fix too and generalises the example checks the fix added.
 */
export interface Property {
  name: string
  fix: string
  check: () => void | Promise<void>
}

/** Runs per property: FC_RUNS scales them (FC_RUNS=5 for a deeper run), FC_SEED replays a failure. */
const scale = Number(process.env.FC_RUNS ?? 1)
const seed = process.env.FC_SEED === undefined ? undefined : Number(process.env.FC_SEED)

/** `shrink: false` reports the first counterexample as found, for properties whose runs take seconds. */
export function params(numRuns: number, options: { shrink?: boolean } = {}): fc.Parameters<unknown> {
  return {
    numRuns: Math.max(1, Math.round(numRuns * scale)),
    ...(seed === undefined ? {} : { seed }),
    endOnFailure: options.shrink === false,
  }
}

/**
 * Throws with the counterexample unless the predicate holds for every generated value. `examples` run
 * first on every run, whatever the seed: a counterexample the generator found once stays checked.
 */
export function holds<T>(arb: fc.Arbitrary<T>, numRuns: number, predicate: (value: T) => void, options: { shrink?: boolean; examples?: T[] } = {}): void {
  fc.assert(
    fc.property(arb, (value) => {
      predicate(value)
    }),
    { ...params(numRuns, options), examples: (options.examples ?? []).map((value) => [value] as [T]) } as fc.Parameters<[T]>,
  )
}

export async function holdsAsync<T>(arb: fc.Arbitrary<T>, numRuns: number, predicate: (value: T) => Promise<void>): Promise<void> {
  await fc.assert(
    fc.asyncProperty(arb, async (value) => {
      await predicate(value)
    }),
    params(numRuns) as fc.Parameters<[T]>,
  )
}

export function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}

/** A #rrggbb colour. */
export const hexColour = fc.tuple(fc.nat(255), fc.nat(255), fc.nat(255)).map(([r, g, b]) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`)

export { fc }
