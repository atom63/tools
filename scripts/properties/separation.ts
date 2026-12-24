import { PLATE_ROLES, overprint, plateOffsets, type PlateRole } from '../../src/separation/separate'
import { assert, fc, hexColour, holds, type Property } from './harness'

const roleSet = fc.subarray([...PLATE_ROLES], { minLength: 1 })
const channels = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16))

export const properties: Property[] = [
  {
    name: 'separation: a plate keeps its misregistration whichever other plates a frame uses',
    fix: 'fix(separation): fixed plate offsets (keyed by role)',
    check: () =>
      holds(
        fc.record({
          a: roleSet,
          b: roleSet,
          mis: fc.integer({ min: 0, max: 12 }),
          seed: fc.integer(),
        }),
        500,
        ({ a, b, mis, seed }) => {
          const offsets = (roles: PlateRole[]) => new Map(plateOffsets(roles, mis, seed).map((offset, i) => [roles[i], offset.join(',')]))
          const left = offsets(a)
          const right = offsets(b)
          for (const role of a) if (right.has(role)) assert(left.get(role) === right.get(role), `${role} moves from ${left.get(role)} to ${right.get(role)} between ${a} and ${b}`)
          if (left.has('ink')) assert(left.get('ink') === '0,0', 'the ink plate is the key and never moves')
        },
      ),
  },
  {
    name: 'separation: a tint lies on the line from paper to ink, for any ink (also with a zero channel)',
    fix: 'fix(separation): tints (overprint is a linear filter per plate)',
    check: () =>
      holds(
        fc.record({
          ink: hexColour,
          paper: hexColour,
          coverage: fc.integer({ min: 0, max: 255 }),
        }),
        1000,
        ({ ink, paper, coverage }) => {
          const plate = {
            role: 'ink' as const,
            coverage: new Uint8ClampedArray([coverage]),
          }
          const out = overprint([plate], 1, 1, [ink], paper).data
          const c = coverage / 255
          channels(ink).forEach((i, ch) => {
            const p = Math.max(channels(paper)[ch], 255 / 1024)
            const expected = p + c * (i - p)
            assert(Math.abs(out[ch] - Math.min(255, Math.max(0, expected))) <= 1, `channel ${ch}: ${out[ch]} at coverage ${coverage} is not the tint ${expected.toFixed(1)} of ${ink} on ${paper}`)
          })
        },
      ),
  },
]
