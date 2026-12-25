import { parsePath, pathBounds } from '../../src/shape/path'
import { mergedOutlineTool } from '../../src/tools/merged-outline'
import { buildToolRequest } from '../../src/tools/request'
import { readToolAsset } from '../toolAssets'
import { assert, fc, holds, type Property } from './harness'

const asked = fc.record({
  word: fc.constantFrom('OK', '夜', '一起玩', '春夏秋冬', 'RIPE FRUIT ONLY', 'gym · 3PM', 'INTERNATIONALISATION', '🙂'),
  bands: fc.integer({ min: 1, max: 9 }),
  width: fc.integer({ min: 5, max: 55 }).map((half) => half * 2),
  loose: fc.constantFrom(0, 0.5, 1),
  shapes: fc.constantFrom('mixed', 'none', 'dots', 'sparks', 'flowers', 'drops'),
  face: fc.constantFrom('heavy', 'narrow', 'wide'),
  ratio: fc.constantFrom('4:5' as const, '16:9' as const, '9:16' as const),
  seed: fc.integer({ min: 1, max: 99 }),
})
type Asked = typeof asked extends fc.Arbitrary<infer T> ? T : never

const draw = ({ word, bands, width, loose, shapes, face, ratio, seed }: Asked, push = 0) =>
  mergedOutlineTool.run(buildToolRequest(mergedOutlineTool, {
    seed, ratio, inputs: { word },
    parameters: { 'merge.bands': bands, 'merge.width': width, 'merge.loose': loose, 'merge.shapes': shapes, 'merge.face': face, 'merge.push': push },
  }))
const prepare = async () => {
  for (const face of ['heavy', 'narrow', 'wide']) await mergedOutlineTool.prepareFor?.({ 'merge.face': face }, readToolAsset, { word: 'OK夜一起玩春夏秋冬RIPEFRUITONLYgym·3PMSAZ🙂' })
}

export const properties: Property[] = [
  {
    name: 'merged outline: pushed by whole numbers it is the same picture, and every number in it is one',
    fix: 'no past bug: written with the tool',
    check: async () => {
      await prepare()
      holds(fc.record({ given: asked, rounds: fc.integer({ min: 1, max: 6 }) }), 60, ({ given, rounds }) => {
        const still = draw(given).svg
        assert(still === draw(given, rounds).svg, `${rounds} on is another picture`)
        if (given.word !== '🙂') assert(still !== draw(given, 0.4).svg, 'it stands still')
        // On the way round too there is a band to see beside the ground.
        const moving = draw(given, 0.34).svg
        const ground = /<rect[^>]*fill="([^"]+)"/.exec(moving)?.[1]
        if (given.word !== '🙂') assert([...moving.matchAll(/stroke="([^"]+)"/g)].some(([, color]) => color !== ground), 'the letters stand bare')
        assert(!/NaN|undefined|Infinity/.test(still + draw(given, 0.4).svg), 'a number is missing')
      })
    },
  },
  {
    name: 'merged outline: every letter is on the page, and one band more is one more to see',
    fix: 'no past bug: written with the tool',
    check: async () => {
      await prepare()
      holds(asked, 60, (given) => {
        if (given.word === '🙂') return
        const { svg, width, height, stats } = draw(given)
        assert(stats.glyphCount === [...given.word.replace(/\s/g, '')].length, `${stats.glyphCount} letters of ${given.word}`)
        const box = pathBounds([parsePath([...svg.matchAll(/ d="([^"]+)"/g)].map(([, d]) => d).find((d) => d.length > 0) ?? '') ?? []])
        assert(box.x >= 0 && box.y >= 0 && box.x + box.w <= width && box.y + box.h <= height, `the word leaves the page: ${JSON.stringify(box)}`)
        // Twenty letters in a row are small, but each is still there to read.
        assert(box.w > Math.min(width, height) * 0.2, `the word is ${box.w} wide`)
        // The outermost band never has the ground's colour, or it could not be seen.
        const [ground, outer] = [/<rect[^>]*fill="([^"]+)"/.exec(svg)?.[1], /stroke="([^"]+)"/.exec(svg)?.[1]]
        assert(outer !== undefined && outer !== ground, 'the outermost band has the colour of the ground')
      })
    },
  },
]
