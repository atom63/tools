import { findTool } from '../../src/tools'
import { fitLines, fitSize, loadWords } from '../../src/tools/pieces/words'
import { buildToolRequest, defaultToolParameters } from '../../src/tools/request'
import { readToolAsset } from '../toolAssets'
import { assert, fc, holds, type Property } from './harness'

const LATIN = ['THANKS', 'FOR', 'SHOPPING', 'HERE', 'SALE', 'TODAY', 'A', 'NEW']
const HAN = ['买一送一', '今天', '最后一天', '小心轻放', '不要倒置', '易碎', '免费']

export const properties: Property[] = [
  {
    name: 'sticker: a long line is broken between words where that sets it larger, and no character is lost',
    fix: 'a sentence on a sticker was set on one tiny line',
    check: async () => {
      await loadWords([...LATIN, ...HAN, ' ', '，阿司匹林'], readToolAsset)
      const words = fc.oneof(
        fc.array(fc.constantFrom(...LATIN), { minLength: 1, maxLength: 5 }).map((list) => list.join(' ')),
        fc.array(fc.constantFrom(...HAN), { minLength: 1, maxLength: 5 }).map((list) => list.join('')),
      )
      holds(fc.record({ text: words, w: fc.integer({ min: 180, max: 340 }), h: fc.integer({ min: 90, max: 190 }) }), 150, ({ text, w, h }) => {
        const given = { text, heavy: true, leading: 1.08 }
        const [one, set] = [fitSize(given, w, h), fitLines(given, w, h)]
        assert(set.size >= one - 1e-9, `set at ${set.size}, smaller than on one line at ${one}`)
        assert(set.text.replace(/\s/g, '') === text.replace(/\s/g, ''), `${text} became ${set.text}`)
        assert(set.text.split('\n').every((line) => !line || HAN.join('').includes(line[0]) || line.split(' ').every((word) => LATIN.includes(word))), `a word is broken in ${set.text}`)
        assert(set.size === fitSize({ ...given, text: set.text }, w, h), 'the size is another than that of the lines')
      })
      const given = { heavy: true, leading: 1.08 }
      const sentence = { text: 'THANKS FOR SHOPPING HERE', heavy: true, leading: 1.08 }
      assert(fitLines(sentence, 232, 180).size > 2 * fitSize(sentence, 232, 180), 'a sentence stays on one tiny line')
      for (const [text, broken] of [['买一送一，今天', '买一送一，\n今天'], ['买一送一今天', '买一送一\n今天'], ['阿司匹林', '阿司匹林']]) {
        const { text: set } = fitLines({ ...given, text }, 232, 126)
        assert(set === broken || set === text, `a phrase is cut in two: ${set}`)
      }
      const spaced = fitLines({ ...given, text: '\nTHANKS FOR SHOPPING HERE' }, 330, 126)
      assert(spaced.size === fitLines({ ...given, text: 'THANKS FOR SHOPPING HERE' }, 330, 126).size, 'an empty first line keeps the rest small')
      const own = fitLines({ text: 'THANKS FOR\nSHOPPING HERE TODAY' }, 232, 180)
      assert(own.text === 'THANKS FOR\nSHOPPING HERE TODAY', 'line breaks of its own are not kept')
    },
  },
  {
    name: 'pieces: a masked group with shadows in it covers the canvas, and no light lies inside a filter',
    fix: "in Safari's engine the overlay sheet and the cut card threw no shadow, and a sticker's red came out pale",
    check: async () => {
      for (const id of ['overlay-sheet', 'cut-card', 'sticker']) {
        const tool = findTool(id)!
        for (const preset of tool.presets) {
          const inputs = { ...Object.fromEntries(tool.inputs.map((input) => [input.id, input.defaultValue])), ...preset.inputs }
          const parameters = { ...defaultToolParameters(tool), ...preset.parameters }
          await tool.prepare?.(readToolAsset)
          await tool.prepareFor?.(parameters, readToolAsset, inputs)
          const { svg, width, height } = tool.run(buildToolRequest(tool, { seed: 1, inputs, parameters }))
          for (const [, first] of svg.matchAll(/<g mask="url\(#beside\)">(<[^>]+>)/g)) assert(first === `<rect x="0" y="0" width="${width}" height="${height}" fill="none" />`, `${id} ${preset.id}: the shadows have no room`)
          const lifted = /<g filter="url\(#lift\)">([^]*?)<\/g>/.exec(svg)?.[1] ?? ''
          assert(!/<image|<rect/.test(lifted), `${id} ${preset.id}: more than the plain shape throws the shadow`)
        }
      }
    },
  },
]
