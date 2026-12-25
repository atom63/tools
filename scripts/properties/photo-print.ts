import { light, printPhoto } from '../../src/tools/photo-print/engine'
import { assert, fc, holds, type Property } from './harness'

const channel = fc.double({ min: 0, max: 1, noNaN: true })
const colour = fc.tuple(channel, channel, channel)

export const properties: Property[] = [
  {
    name: 'photo print: on a receipt and a carbon copy the dark of a photo takes the ink, on a black card and a blueprint its light does, whatever the palette',
    fix: 'the ten papers: photos came out as negatives where a paper turns the ink',
    check: () =>
      holds(fc.record({ method: fc.constantFrom('thermal', 'carbon', 'black', 'blueprint'), ink: colour, ground: colour, white: fc.double({ min: 0.55, max: 1, noNaN: true }) }), 40, ({ method, ink, ground: any, white }) => {
        // A black card shows bare on a plain light page; a coloured ground is ink on it, and the ink keeps its own light.
        const ground = method === 'black' ? [white, white, white] : any
        if (Math.abs(light(ink) - light(ground)) < 0.05) return
        const size = 64
        const data = new Uint8ClampedArray(size * size * 4).fill(255)
        for (let i = 0; i < size * size; i += 1) data.fill(i % size < size / 2 ? 30 : 225, i * 4, i * 4 + 3)
        const [plate] = printPhoto({ width: size, height: size, data } as never, size, size, { x: 0, y: 0, s: 1 }, undefined, { method: method as 'thermal', subject: false, detail: 1, tone: 0, cell: 1, seed: 1, ink, ground })
        const wide = Math.sqrt(plate.cover.length)
        const [dark, lit] = [0, 0]
          .map((_, side) => plate.cover.reduce((sum, value, i) => (i % wide < wide / 2 === (side === 0) ? sum + value : sum), 0))
        assert(method === 'thermal' || method === 'carbon' ? dark > 2 * lit : lit > 2 * dark, `${method}: ${dark} of ink on the dark half, ${lit} on the light one`)
      }),
  },
  {
    name: 'photo print: a photo that is nearly all white prints nearly nothing',
    fix: 'an overexposed photo came out as a slab of solid ink',
    check: () =>
      holds(fc.record({ method: fc.constantFrom('newsprint', 'riso', 'stipple', 'xuan', 'screen'), white: fc.integer({ min: 250, max: 255 }) }), 20, ({ method, white }) => {
        const size = 64
        const data = new Uint8ClampedArray(size * size * 4).fill(255)
        for (let i = 0; i < size * size; i += 1) data.fill(white, i * 4, i * 4 + 3)
        const plates = printPhoto({ width: size, height: size, data } as never, size, size, { x: 0, y: 0, s: 1 }, undefined, { method: method as 'riso', subject: false, detail: 1, tone: 0, cell: 1, seed: 1, ink: [0, 0, 0], ground: [1, 1, 1] })
        for (const { cover } of plates) {
          const share = cover.reduce((sum, value) => sum + value, 0) / 255 / cover.length
          assert(share < 0.12, `${method}: ${Math.round(share * 100)}% ink for a photo of ${white}`)
        }
      }),
  },
  {
    name: 'photo print: a cut-out that moves leaves a trail along its angle, of its own tone and not of its backdrop',
    fix: 'written with the code',
    check: () =>
      holds(fc.record({ far: fc.integer({ min: 16, max: 60 }), down: fc.boolean(), backdrop: fc.integer({ min: 0, max: 255 }), method: fc.constantFrom('duotone', 'xuan', 'gold') }), 30, ({ far, down, backdrop, method }) => {
        const size = 128
        const [from, to] = [54, 74]
        const within = (x: number, y: number) => x >= from && x < to && y >= from && y < to
        const print = (behind: number, move: [number, number]) => {
          const data = new Uint8ClampedArray(size * size * 4).fill(255)
          for (let i = 0; i < size * size; i += 1) data.fill(within(i % size, Math.floor(i / size)) ? (i % 2 ? 20 : 70) : behind, i * 4, i * 4 + 3)
          const [plate] = printPhoto({ width: size, height: size, data } as never, size, size, { x: 0, y: 0, s: 1 }, (x, y) => (within(x, y) ? 1 : 0), { method: method as 'duotone', subject: true, detail: 1, tone: 0, cell: 1, seed: 1, move, ink: [0, 0, 0], ground: [1, 1, 1] })
          const wide = Math.sqrt(plate.cover.length)
          // The share of ink in a small window about a place, in units.
          return (x: number, y: number) => {
            let sum = 0
            for (let j = -4; j < 4; j += 1) for (let i = -4; i < 4; i += 1) sum += plate.cover[(Math.round(y * 2) + j) * wide + Math.round(x * 2) + i]
            return sum / 64 / 255
          }
        }
        const at = (ink: (x: number, y: number) => number, along: number, across: number) => (down ? ink(across, along) : ink(along, across))
        const moved = print(backdrop, down ? [0, far] : [far, 0])
        const mid = size / 2
        for (const side of [from - far / 4, to + far / 4]) {
          assert(at(moved, side, mid) > 0.05, `${method}: no trail ${far} long at ${side}`)
          assert(at(moved, mid, side) < 0.02, `${method}: ink beside the trail at ${side}`)
          const plain = print(255 - backdrop, down ? [0, far] : [far, 0])
          assert(Math.abs(at(plain, side, mid) - at(moved, side, mid)) < 0.02, `${method}: the backdrop shows in the trail`)
        }
      }),
  },
  {
    name: 'photo print: a cut-out that moves keeps its dark and its light parts apart, however thin it is',
    fix: 'written with the code',
    check: () =>
      holds(fc.record({ thick: fc.integer({ min: 6, max: 30 }), far: fc.integer({ min: 10, max: 60 }), onDark: fc.boolean() }), 30, ({ thick, far, onDark }) => {
        const size = 128
        const from = Math.round((size - thick) / 2)
        const data = new Uint8ClampedArray(size * size * 4).fill(255)
        for (let i = 0; i < size * size; i += 1) data.fill(i < (size * size) / 2 ? 40 : 200, i * 4, i * 4 + 3)
        const [ink, ground] = onDark ? [1, 0] : [0, 1]
        const [plate] = printPhoto({ width: size, height: size, data } as never, size, size, { x: 0, y: 0, s: 1 }, (x) => (x >= from && x < from + thick ? 1 : 0), { method: 'duotone', subject: true, detail: 1, tone: 0, cell: 1, seed: 1, move: [far, 0], ink: [ink, ink, ink], ground: [ground, ground, ground] })
        const half = plate.cover.length / 2
        const [dark, lit] = [plate.cover.slice(0, half), plate.cover.slice(half)].map((part) => part.reduce((sum, value) => sum + value, 0))
        assert(onDark ? lit > 2 * dark : dark > 2 * lit, `a bar ${thick} wide moved ${far}: ${dark} of ink on its dark half, ${lit} on its light one`)
      }),
  },
  {
    name: 'photo print: more ink makes the one line thicker where it lies and does not move it',
    fix: 'the spiral was wound from a middle that moved with the ink',
    check: () =>
      holds(fc.record({ from: fc.integer({ min: 0, max: 40 }), dark: fc.integer({ min: 0, max: 120 }), pale: fc.integer({ min: 150, max: 255 }), less: fc.double({ min: -1, max: 0, noNaN: true }), more: fc.double({ min: 0.1, max: 1, noNaN: true }) }), 30, ({ from, dark, pale, less, more }) => {
        const size = 64
        const data = new Uint8ClampedArray(size * size * 4).fill(255)
        // A grey ramp with a dark band, off the middle.
        for (let i = 0; i < size * size; i += 1) data.fill(i % size >= from && i % size < from + 12 ? dark : pale - Math.floor(i / size), i * 4, i * 4 + 3)
        const print = (tone: number) => printPhoto({ width: size, height: size, data } as never, size, size, { x: 0, y: 0, s: 1 }, undefined, { method: 'spiral', subject: false, detail: 1, tone, cell: 1, seed: 1, ink: [0, 0, 0], ground: [1, 1, 1] })[0].cover
        const [thin, thick] = [print(less), print(more)]
        assert(thin.every((value, i) => value <= thick[i] + 1), 'a place that has ink loses it when there is more')
      }),
  },
]
