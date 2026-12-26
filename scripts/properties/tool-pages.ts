import { photoHolder, photoInput } from '../../src/layout-editor/photo'
import { toolPage } from '../../src/layout-editor/document'
import { CONFIG_FORMAT } from '../../src/config/types'
import { configPage, ownName } from '../../src/layout-editor/storage'
import { elementRequest } from '../../src/page/render'
import { resolvePage } from '../../src/page/resolve'
import { tools } from '../../src/tools'
import { uncaptioned } from '../../src/tools/annotation'
import { withMissing } from '../../src/tools/missing'
import { buildToolRequest, defaultToolParameters, PALETTE_PARAMETER } from '../../src/tools/request'
import { RATIO_SIZES, toolRatios } from '../../src/tools/ratios'
import { readToolAsset } from '../toolAssets'
import { assert, fc, holds, type Property } from './harness'
import { prepareTools } from './harness-tools'

/** Settings under which a text of a tool is not drawn at all, or only its first character is. */
const QUIET = new Set(['glyph-fill container', 'type-cone top'])

export const properties: Property[] = [
  {
    name: 'a page opened from a tool is in the colours of the picture that opened it, for every preset',
    fix: 'pages of seven tools opened in white and black, not in the colours of their tile',
    check: () => {
      for (const tool of tools) {
        for (const preset of [undefined, ...tool.presets]) {
          const shown = { ...defaultToolParameters(tool), ...(preset ?? tool.presets[0])?.parameters }[PALETTE_PARAMETER]
          const page = resolvePage(toolPage(tool, { preset: preset?.id }), tools)
          assert(page.palette.id === shown, `${tool.id}/${preset?.id}: drawn in ${String(shown)}, opened in ${page.palette.id}`)
        }
      }
    },
  },
  {
    name: 'a picture of a tool on its tile says what the page opened from it says: neither has a caption',
    fix: 'tiles carried a line of caption that the page left out, so Micrographics opened in another arrangement',
    check: () => {
      for (const tool of tools) {
        const element = resolvePage(toolPage(tool), tools).elements.find(({ id }) => id === tool.id)
        assert(element?.kind === 'graphic', `${tool.id} opens without its picture`)
        const page = elementRequest(resolvePage(toolPage(tool), tools), element, element.config.texts).inputs
        const tile = uncaptioned(tool, tool.presets[0]?.inputs)
        assert(tile.caption === page.caption, `${tool.id}: ${tile.caption} on the tile, ${page.caption} on the page`)
      }
    },
  },
  {
    name: 'a page opened from a tool that sets the page’s words has words to show',
    fix: 'Overlay Sheet opened as an empty sheet',
    check: () => {
      for (const tool of tools) {
        if (!tool.piece?.sheet || !tool.piece.words) continue
        const [element] = toolPage(tool).elements
        assert('inputs' in element && Object.values(element.inputs ?? {}).some(Boolean), `${tool.id} opens with nothing on it`)
      }
    },
  },
  {
    name: 'a page opened from a tool that shows only what is under it has something under it, in every ratio and as a configuration too',
    fix: 'Construction Lines opened as a blank page and Ribbed Glass as ribs over nothing',
    check: () => {
      for (const id of ['construction', 'ribbed-glass']) {
        const tool = tools.find((item) => item.id === id)!
        const opened = [toolPage(tool), ...toolRatios(tool).map((ratio) => configPage({ format: CONFIG_FORMAT, tool: id, canvas: RATIO_SIZES[ratio] }))]
        for (const page of opened) {
          assert(page, `${id} does not open`)
          const read = resolvePage(page, tools)
          assert(!read.issues.length, `${id}: ${JSON.stringify(read.issues)}`)
          assert(ownName(page, (named) => named.id) === id, `the page of ${id} is called ${ownName(page, (named) => named.id)}`)
          assert(read.elements.length > 1 && read.elements.at(-1)!.id === id, `${id} opens over nothing`)
        }
      }
    },
  },
  {
    name: 'a photo picked with a tool chosen goes to a picture that is there, for every tool that takes one or shows one under it',
    fix: 'with the glass chosen, a picked photo was laid over the glass as a cut-out',
    check: () => {
      for (const tool of tools) {
        const page = toolPage(tool)
        const holder = photoHolder(page, tool.id)
        const under = page.elements.slice(0, -1).some((element) => 'tool' in element && photoInput(element.tool))
        const wanted = photoInput(tool.id) ? tool.id : tool.piece?.under && under ? 'under' : undefined
        assert(wanted === 'under' ? holder && holder.id !== tool.id && photoInput(holder.tool) : holder?.id === wanted, `${tool.id}: the photo goes to ${holder?.id ?? 'a new picture'}`)
      }
      const glass = toolPage(tools.find(({ id }) => id === 'ribbed-glass')!)
      assert(photoHolder(glass, 'ribbed-glass')?.id === 'photo', 'the photo under the glass is not the one changed')
      assert(!photoHolder({ elements: glass.elements.toReversed() }, 'ribbed-glass'), 'a photo over the glass is changed')
      assert(!photoHolder(glass, undefined), 'with nothing chosen a photo is changed')
    },
  },
  {
    name: 'a character no face has is named, however often the picture is drawn, and nothing else is',
    fix: 'emoji and Arabic vanished from a picture without a word',
    check: async () => {
      await prepareTools()
      const cases = tools.flatMap((tool) => tool.inputs.filter(({ id, kind }) => kind === 'text' && !id.startsWith('layout.') && id !== 'caption' && !QUIET.has(`${tool.id} ${id}`)).map((input) => ({ tool, input })))
      const lacking = fc.constantFrom('🎄', 'ب', '🙂')
      for (const { tool, input } of cases) {
        const parameters = { ...defaultToolParameters(tool), ...tool.presets[0]?.parameters }
        const missing = (text: string) => {
          const request = buildToolRequest(tool, { seed: 1, inputs: { ...tool.presets[0]?.inputs, [input.id]: text }, parameters })
          return withMissing([text], () => tool.run(request)).missing
        }
        await tool.prepareFor?.(parameters, readToolAsset, { [input.id]: 'AB' })
        holds(lacking, 2, (char) => {
          for (let time = 0; time < 2; time += 1) assert(missing(`A${char}B`).join() === char, `${tool.id} ${input.id}: ${JSON.stringify(missing(`A${char}B`))} named for ${char}`)
          assert(!missing('A\u200bB\ufe0f').length, `${tool.id} ${input.id}: a character that cannot be seen is named`)
          assert(!missing('AB').length, `${tool.id} ${input.id}: ${missing('AB').join()} named for AB`)
        })
      }
    },
  },
  {
    name: 'type flake: a character that is drawn is never named as missing, in any face',
    fix: 'found in review: an accent the heavy face lacks was named although the chosen face drew it',
    check: async () => {
      const tool = tools.find(({ id }) => id === 'type-flake')!
      for (const face of ['narrow', 'black', 'hanWide']) {
        const parameters = { ...defaultToolParameters(tool), 'flake.face': face }
        await tool.prepareFor?.(parameters, readToolAsset, { word: 'ESPAÑA' })
        const { value, missing } = withMissing(['ESPAÑA'], () => tool.run(buildToolRequest(tool, { seed: 1, inputs: { word: 'ESPAÑA' }, parameters })))
        assert(value.stats?.glyphCount === 36 && !missing.length, `${face}: ${value.stats?.glyphCount} letters drawn, ${missing.join()} named`)
      }
    },
  },
]
