import { FAMILIES, faceIn, familyOf, WEIGHTS, weightsOf } from '../../src/layout-editor/families'
import { onStep, sum } from '../../src/lib/sum'
import { FACE_NAMES } from '../../src/tools/layout/face'
import { assert, fc, holds, type Property } from './harness'

/* What the editor's number fields and its typeface list do with what a hand gives them. */

const near = (a: number | undefined, b: number) => a !== undefined && Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b))
const numbers = fc.integer({ min: 0, max: 99_999 }).map((value) => value / 10)

export const properties: Property[] = [
  {
    name: 'layout controls: every face is one weight of one typeface, and a change of typeface keeps the nearest weight',
    fix: 'no past bug: written with the controls',
    check: () => {
      const listed = FAMILIES.flatMap(({ faces }) => Object.values(faces))
      assert(JSON.stringify([...listed].sort()) === JSON.stringify([...FACE_NAMES].sort()), `faces in no typeface, or in two: ${FACE_NAMES.filter((face) => listed.filter((item) => item === face).length !== 1).join(', ')}`)
      return holds(fc.record({ face: fc.constantFrom(...FACE_NAMES), to: fc.constantFrom(...FAMILIES) }), 300, ({ face, to }) => {
        const { family, weight } = familyOf(face)
        assert(faceIn(family, weight) === face, `${face} is not found again`)
        const next = familyOf(faceIn(to, weight))
        assert(next.family === to, `${face} to ${to.id} lands in ${next.family.id}`)
        const far = (item: (typeof WEIGHTS)[number]) => Math.abs(WEIGHTS.indexOf(item) - WEIGHTS.indexOf(weight))
        assert(weightsOf(to).every((item) => far(item) >= far(next.weight)), `${face} to ${to.id} has a nearer weight than ${next.weight}`)
      })
    },
  },
  {
    name: 'layout controls: a sum typed in a number field is worked out as written',
    fix: 'no past bug: written with the controls',
    check: () =>
      holds(fc.record({ now: numbers, a: numbers, b: numbers, c: fc.integer({ min: 1, max: 500 }) }), 1000, ({ now, a, b, c }) => {
        for (const [typed, value] of [
          [`${a}`, a],
          [`-${a}`, -a],
          [`${a}%`, a],
          [`+${a}`, now + a],
          [`*${c}`, now * c],
          [`/${c}`, now / c],
          [`${a} + ${b}*${c}`, a + b * c],
          [`(${a}-${b})/${c}`, (a - b) / c],
          [`${a}-${b}-${c}`, a - b - c],
          [`${a}×${b}÷${c}`, (a * b) / c],
        ] as const)
          assert(near(sum(typed, now), value), `"${typed}" from ${now} is ${String(sum(typed, now))}, not ${value}`)
        for (const typed of ['', 'abc', `${a}+`, `(${a}`, `${a})`, `${a}//${c}`, `${a}/0`]) assert(sum(typed, now) === undefined, `"${typed}" is taken as ${String(sum(typed, now))}`)
      }),
  },
  {
    name: 'layout controls: a value on its steps stays inside the ends and moves by no more than half a step',
    fix: 'no past bug: written with the controls',
    check: () =>
      holds(fc.record({ min: fc.integer({ min: -100, max: 100 }), steps: fc.integer({ min: 1, max: 400 }), step: fc.constantFrom(1, 0.5, 0.05, 0.01, 0.001, 10), share: fc.integer({ min: -200, max: 1200 }) }), 1000, ({ min, steps, step, share }) => {
        const max = min + steps * step
        const value = min + (share / 1000) * (max - min)
        const put = onStep(value, min, max, step)
        assert(put >= min - 1e-9 && put <= max + 1e-6, `${value} lands at ${put}, outside ${min} to ${max}`)
        assert(Math.abs(put - Math.min(max, Math.max(min, value))) <= step / 2 + 1e-6, `${value} lands at ${put}, over half a step of ${step} away`)
        assert(near(onStep(put, min, max, step), put), `${put} does not stay on its step`)
      }),
  },
]
