import { readConfigFile } from '../../src/config/sidecar'
import { readOpenedFile } from '../../src/layout-editor/openFile'
import { laysType, presetVersion, typedPage } from '../../src/layout-editor/typedConfig'
import { composePage } from '../../src/page/render'
import { innerAt, innerParameters } from '../../src/page/motion'
import { resolvePage } from '../../src/page/resolve'
import { LAYOUT_TEXTS } from '../../src/page/types'
import { configPage } from '../../src/layout-editor/storage'
import { tools } from '../../src/tools'
import { CAMERA_TRACK, EASES, evaluateTimeline, SEED_TRACK, type Timeline } from '../../src/tools/timeline'
import { DEFAULT_SEPARATION } from '../../src/separation/settings'
import { loadFaces } from '../../src/tools/layout/face'
import { RATIO_SIZES, toolRatios } from '../../src/tools/ratios'
import { readToolAsset } from '../toolAssets'
import { assert, fc, holds, type Property } from './harness'

const WORDS = {
  title: ['一盏灯的重量', '夜读', 'PENDANT 吊灯', 'The Weight of a Lamp', ''],
  subtitle: ['Lights of the City', '十二盏灯', ''],
  meta: ['ATOM63 · 2026', ''],
  body: ['灯不只照亮房间，也决定房间从哪里开始变暗。这次展出十二盏灯，每一盏都由字组成。', '灯不只照亮房间，也决定房间从哪里开始变暗。'.repeat(14).slice(0, 280), 'A lamp decides where a room begins to go dark. '.repeat(5), ''],
}
const typed = tools.filter((tool) => tool.parameters.some(({ id }) => id === 'layout.mode')).map(({ id }) => id)

const input = fc.record({
  tool: fc.constantFrom(...typed),
  ratio: fc.nat(),
  mode: fc.constantFrom('avoid', 'overprint'),
  margin: fc.integer({ min: 2, max: 14 }).map((value) => value / 100),
  palette: fc.nat(),
  seed: fc.integer({ min: 1, max: 999 }),
  title: fc.constantFrom(...WORDS.title),
  subtitle: fc.constantFrom(...WORDS.subtitle),
  meta: fc.constantFrom(...WORDS.meta),
  body: fc.constantFrom(...WORDS.body),
})

export const properties: Property[] = [
  {
    name: 'typed configuration: an axis/1 file with type over its picture opens as a page that reads clean, with the picture as one element without type, every word kept and inside its frame, and the same palette, seed and size',
    fix: 'no past bug: written when the type panel left the tool pages',
    async check() {
      await loadFaces(['hanText', 'grotesk'], readToolAsset, Object.values(WORDS).flat().join(''))
      holds(input, 200, ({ tool: name, ratio: at, mode, margin, palette: nth, seed, ...given }) => {
        const tool = tools.find(({ id }) => id === name)!
        const words = { ...given, body: given.body.trim() }
        const ratios = toolRatios(tool)
        const ratio = ratios[at % ratios.length]
        const palette = tool.palettes[nth % tool.palettes.length].id
        const file = {
          format: 'axis/1',
          tool: tool.id,
          seed,
          canvas: RATIO_SIZES[ratio],
          inputs: Object.fromEntries(LAYOUT_TEXTS.map((part) => [`layout.${part}`, words[part]])),
          parameters: { 'layout.mode': mode, 'layout.margin': margin, 'palette.preset': palette },
        }
        const read = readConfigFile(JSON.stringify(file), tools)
        assert(!!read, 'the file does not open')
        assert(laysType(read!.version.parameters), 'the file is not seen as one with type')
        const page = typedPage(read!)
        const resolved = resolvePage(page, tools)
        assert('elements' in resolved && !resolved.issues.length, `the page has issues: ${JSON.stringify(resolved.issues)}`)
        if (!('elements' in resolved)) return
        const texts = resolved.elements.flatMap((element) => (element.kind === 'text' ? [[element.id, element.text.text]] : []))
        assert(JSON.stringify(texts) === JSON.stringify(LAYOUT_TEXTS.flatMap((part) => (words[part] ? [[part, words[part]]] : []))), `the words changed: ${JSON.stringify(texts)}`)
        const [picture, ...others] = resolved.elements.filter((element) => element.kind === 'graphic')
        assert(!others.length && picture?.kind === 'graphic' && picture.config.tool.id === tool.id && picture.config.seed === seed && picture.config.ratio === ratio, 'the picture changed')
        assert(resolved.canvas === ratio && page.palette === palette, 'the size or the palette changed')
        const { notices } = composePage({ ...resolved, elements: resolved.elements.filter((element) => element.kind === 'text') }, {})
        assert(!notices.length, `text does not fit its frame: ${JSON.stringify(notices)}`)
      })
    },
  },
  {
    name: 'typed configuration: every preset with type opens as a page that reads clean',
    fix: 'no past bug: written when the type panel left the tool pages',
    check() {
      const presets = tools.flatMap((tool) => tool.presets.filter((preset) => laysType(preset.parameters)).map((preset) => ({ tool, preset })))
      assert(presets.length > 0, 'no preset lays type')
      for (const { tool, preset } of presets) {
        const page = typedPage(presetVersion(tool, preset))
        const { issues } = resolvePage(page, tools)
        assert(!issues.length, `${preset.id}: ${JSON.stringify(issues)}`)
        assert(!JSON.stringify(page.elements).includes('layout.'), `${preset.id}: the picture still carries type settings`)
      }
    },
  },
  {
    name: "tool file: a configuration that moves and prints in spot colours opens as a page with the same animation at every frame and the same inks; only the camera stays behind, and is told",
    fix: 'the animation and the spot separation of a file were lost on the way to a page',
    async check() {
      const pictures = tools.filter((tool) => innerParameters(tool).length)
      const moving = fc.record({
        tool: fc.constantFrom(...pictures),
        nth: fc.nat(),
        old: fc.boolean(),
        seconds: fc.constantFrom(2, 3, 4),
        ease: fc.constantFrom(...EASES.map(({ value }) => value)),
        frames: fc.uniqueArray(fc.integer({ min: 0, max: 59 }), { minLength: 2, maxLength: 4 }),
        shares: fc.array(fc.integer({ min: 0, max: 4 }), { minLength: 4, maxLength: 4 }),
        seeds: fc.array(fc.integer({ min: 1, max: 99 }), { minLength: 4, maxLength: 4 }),
        camera: fc.boolean(),
        grain: fc.constantFrom(undefined, 0, 0.5),
      })
      const files = fc.sample(moving, { numRuns: 120, seed: 7 })
      for (const { tool, nth, old, seconds, ease, frames, shares, seeds, camera, grain } of files) {
        const parameter = innerParameters(tool)[nth % innerParameters(tool).length]
        if (parameter.kind !== 'range') continue
        const times = [...frames].sort((a, b) => a - b).map((frame) => frame / (seconds * 30))
        const keyed = (value: (at: number) => number | string) => times.map((t, at) => ({ t, value: value(at), ease }))
        const timeline: Timeline = {
          seconds,
          fps: 30,
          tracks: [
            { target: parameter.id, keys: keyed((at) => parameter.min + ((parameter.max - parameter.min) * shares[at]) / 4) },
            { target: SEED_TRACK, keys: keyed((at) => seeds[at]) },
            ...(camera ? [{ target: CAMERA_TRACK, keys: keyed((at) => `${1 + at / 4}|0.5|0.5`) }] : []),
          ],
        }
        const file = old ? { toolId: tool.id, seed: 3, inputs: {}, parameters: {}, timeline } : { format: 'axis/1', tool: tool.id, seed: 3, timeline, ...(grain === undefined ? {} : { output: { separation: { grain } } }) }
        const opened = await readOpenedFile(new File([JSON.stringify(file)], 'moving.json'))
        const what = `${tool.id} ${parameter.id}${old ? ' (old export)' : ''}`
        assert(opened?.kind === 'config', `${what}: does not open as a picture`)
        if (opened?.kind !== 'config') continue
        assert(opened.stilled === camera, `${what}: what stays behind is not told`)
        const page = configPage(opened.config, opened.carried)
        const resolved = page && resolvePage(page, tools)
        assert(!!resolved && 'elements' in resolved && !resolved.issues.length, `${what}: the page has issues ${JSON.stringify(resolved?.issues)}`)
        if (!resolved || !('elements' in resolved)) continue
        const id = resolved.elements.find((element) => element.kind === 'graphic' && element.config.tool.id === tool.id)?.id ?? ''
        assert(resolved.timeline.seconds === seconds && resolved.timeline.tracks.length === 2, `${what}: the loop changed`)
        for (let frame = 0; frame < seconds * 30; frame += 1) {
          const t = frame / (seconds * 30)
          const was = evaluateTimeline(tool, timeline, { seed: 3, parameters: {} }, t)
          const now = innerAt(resolved.timeline, { id, tool }, t)
          assert(now.seed === was.seed && JSON.stringify(now.seedBlend) === JSON.stringify(was.seedBlend) && now.parameters[parameter.id] === was.parameters[parameter.id], `${what}: frame ${frame} is another picture`)
        }
        const inks = old || grain === undefined ? null : { ...DEFAULT_SEPARATION, grain }
        assert(JSON.stringify(resolved.output.separation) === JSON.stringify(inks), `${what}: the separation changed`)
      }
    },
  },
]
