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
]
