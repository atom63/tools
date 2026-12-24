import { gradientMapTables, withGradientMap } from '../../src/tools/gradient-map'
import { GRADIENT_MAP_PARAMETER } from '../../src/tools/request'
import type { ToolDefinition, ToolRunRequest } from '../../src/tools/types'
import { assert, fc, hexColour, holds, type Property } from './harness'

const luma = (hex: string) => {
  const n = Number.parseInt(hex.slice(1), 16)
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255
}
const stopLuma = (tables: number[][], i: number) => 0.2126 * tables[0][i] + 0.7152 * tables[1][i] + 0.0722 * tables[2][i]

const palette = fc.record({
  background: hexColour,
  ink: hexColour,
  accent: hexColour,
  secondary: hexColour,
})

/** Attribute text that may hold '>' and the other quote, but not its own quote. */
const attrValue = (quote: '"' | "'") =>
  fc.string({
    unit: fc.constantFrom('a', 'B', '>', '<', ' ', '=', '/', quote === '"' ? "'" : '"', '#', '1'),
    maxLength: 12,
  })
const svgDoc = fc.record({
  dq: fc.array(attrValue('"'), { maxLength: 3 }),
  sq: fc.array(attrValue("'"), { maxLength: 3 }),
  body: fc.string({
    unit: fc.constantFrom('<rect/>', '<g>', '</g>', 'x', '>', ' '),
    maxLength: 10,
  }),
  width: fc.integer({ min: 1, max: 4000 }),
  height: fc.integer({ min: 1, max: 4000 }),
})

export const properties: Property[] = [
  {
    name: 'gradient map: the darker of ink and background takes the shadows, for any palette',
    fix: 'fix(tools): order the gradient map ends by luminance',
    check: () =>
      holds(palette, 500, (roles) => {
        const tables = gradientMapTables(roles)
        const ends = [luma(roles.ink), luma(roles.background)]
        assert(Math.abs(stopLuma(tables, 0) - Math.min(...ends)) < 1e-9, `shadow stop is not the darker end (${roles.ink} / ${roles.background})`)
        assert(Math.abs(stopLuma(tables, 2) - Math.max(...ends)) < 1e-9, `highlight stop is not the lighter end (${roles.ink} / ${roles.background})`)
        assert(stopLuma(tables, 0) <= stopLuma(tables, 2), 'the ramp runs light to dark')
      }),
  },
  {
    name: "gradient map: wraps any art inside its root tag, even when an attribute holds '>'",
    fix: "fix(tools): find the gradient map root tag past quoted '>'",
    check: () =>
      holds(fc.tuple(svgDoc, palette, fc.double({ min: 0.05, max: 1, noNaN: true })), 300, ([doc, roles, strength]) => {
        const attrs = [...doc.dq.map((v, i) => ` d${i}="${v}"`), ...doc.sq.map((v, i) => ` s${i}='${v}'`)].join('')
        const open = `<svg xmlns="http://www.w3.org/2000/svg"${attrs} width="${doc.width}" height="${doc.height}">`
        const art = `${open}${doc.body}</svg>`
        const tool = {
          id: 'fake',
          name: 'fake',
          parameters: [],
          presets: [],
          palettes: [],
          run: () => ({
            svg: art,
            width: doc.width,
            height: doc.height,
            stats: {},
          }),
        } as unknown as ToolDefinition
        const request = {
          seed: 1,
          palette: roles,
          parameters: { [GRADIENT_MAP_PARAMETER]: strength },
          inputs: {},
        } as unknown as ToolRunRequest
        const mapped = withGradientMap(tool).run(request).svg
        assert(mapped.startsWith(`${open}\n<defs>`), `the root tag was cut: ${JSON.stringify(mapped.slice(0, open.length + 8))}`)
        assert(mapped.includes(`)">${doc.body}</g>\n</svg>`), 'the art inside the root is not wrapped whole')
      }),
  },
]
