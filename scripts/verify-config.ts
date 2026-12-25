import assert from 'node:assert/strict'
import { resolveConfig } from '../src/config/resolve'
import { toConfig } from '../src/config/write'
import { exportConfig, readConfigFile } from '../src/config/sidecar'
import type { ResolvedConfig } from '../src/config/types'
import { findTool, tools } from '../src/tools'
import { buildToolRequest, defaultToolInputs, defaultToolParameters } from '../src/tools/request'
import { emptyTimeline } from '../src/tools/timeline'
import { DEFAULT_SEPARATION } from '../src/separation/settings'
import { defaultRatio, RATIO_IDS, RATIO_SIZES, ratioForSize, toolRatios, type RatioId } from '../src/tools/ratios'
import type { RangeParameterDefinition, SelectParameterDefinition } from '../src/engine/parameterSchema'

/*
 * The axis/1 configuration format: resolving (defaults, presets, validation) and writing.
 * Run with `npm run verify:config`; throws on the first failure.
 */

function check(name: string, body: () => void) {
  body()
  console.log(`ok ${name}`)
}

function resolved(raw: unknown): ResolvedConfig {
  const result = resolveConfig(raw, tools)
  assert.ok('tool' in result, `expected a resolved config, got ${JSON.stringify(result.issues)}`)
  return result
}

function errors(raw: unknown) {
  const result = resolveConfig(raw, tools)
  assert.ok(!('tool' in result), 'expected errors')
  return result.issues
}

const contour = findTool('contour')!
const imageInput = contour.inputs.find((input) => input.kind === 'image')!
const range = contour.parameters.find((parameter): parameter is RangeParameterDefinition => parameter.kind === 'range')!
const select = contour.parameters.find((parameter): parameter is SelectParameterDefinition => parameter.kind === 'select')!
const preset = contour.presets[0]
const base = { format: 'axis/1', tool: 'contour' }

check('minimal', () => {
  const config = resolved(base)
  assert.deepEqual(config.parameters, defaultToolParameters(contour))
  assert.equal(config.seed, 1)
  assert.equal(config.t, 0)
  assert.deepEqual(config.images[imageInput.id], { sample: imageInput.defaultValue.replace(/^sample:/, '') })
  assert.equal(config.issues.length, 0)
})

check('preset', () => {
  const config = resolved({ ...base, preset: preset.id })
  assert.deepEqual(config.parameters, { ...defaultToolParameters(contour), ...preset.parameters })
  for (const [id, value] of Object.entries(preset.inputs)) {
    if (id === imageInput.id) assert.deepEqual(config.images[id], { sample: value.replace(/^sample:/, '') })
    else assert.equal(config.texts[id], value)
  }
})

check('override beats preset', () => {
  const value = range.min + range.step
  const config = resolved({ ...base, preset: preset.id, parameters: { [range.id]: value } })
  assert.equal(config.parameters[range.id], value)
})

check('wrong format', () => {
  const issues = errors({ format: 'axis/9', tool: 'contour' })
  assert.ok(issues.some((issue) => issue.level === 'error' && issue.path === 'format'))
})

check('unknown tool', () => {
  const issues = errors({ format: 'axis/1', tool: 'nope' })
  assert.ok(issues.some((issue) => issue.level === 'error' && issue.path === 'tool'))
})

check('unknown preset', () => {
  const issues = errors({ ...base, preset: 'nope' })
  assert.ok(issues.some((issue) => issue.level === 'error' && issue.path === 'preset'))
})

check('canvas', () => {
  resolved({ ...base, canvas: { width: contour.canvas!.width, height: contour.canvas!.height } })
  const issues = errors({ ...base, canvas: { width: 1080, height: 1920 } })
  assert.ok(issues.some((issue) => issue.level === 'error' && issue.path === 'canvas'))
})

check('bad values', () => {
  const config = resolved({ ...base, parameters: { [range.id]: '26', [select.id]: 'not-an-option', nope: 1 } })
  assert.deepEqual(config.parameters, defaultToolParameters(contour))
  for (const id of [range.id, select.id, 'nope']) {
    assert.ok(config.issues.some((issue) => issue.level === 'warning' && issue.path === `parameters.${id}`), `warning for ${id}`)
  }
  const above = resolved({ ...base, parameters: { [range.id]: range.max + 1 } })
  assert.equal(above.parameters[range.id], range.defaultValue)
  assert.ok(above.issues.some((issue) => issue.path === `parameters.${range.id}`))
})

check('t', () => {
  assert.equal(resolved({ ...base, t: 0.25 }).t, 0.25)
  assert.ok(resolved({ ...base, t: 2 }).issues.some((issue) => issue.path === 't'))
})

check('seed', () => {
  assert.equal(resolved({ ...base, seed: 2.6 }).seed, 3)
  assert.equal(resolved({ ...base, seed: 0 }).seed, 1)
  assert.equal(resolved({ ...base, seed: -5 }).seed, 1)
})

check('image refs', () => {
  for (const ref of [{ file: 'a.jpg' }, { sample: 'chair' }, { from: 'b.axis.json' }]) {
    assert.deepEqual(resolved({ ...base, inputs: { [imageInput.id]: ref } }).images[imageInput.id], ref)
  }
  for (const bad of [3, {}, { sample: 'no-such-sample' }]) {
    const config = resolved({ ...base, inputs: { [imageInput.id]: bad } })
    assert.deepEqual(config.images[imageInput.id], { sample: imageInput.defaultValue.replace(/^sample:/, '') })
    assert.ok(config.issues.some((issue) => issue.level === 'warning' && issue.path === `inputs.${imageInput.id}`))
  }
})

check('text inputs', () => {
  const text = contour.inputs.find((input) => input.kind === 'text')!
  assert.equal(resolved({ ...base, inputs: { [text.id]: '山' } }).texts[text.id], '山')
  assert.equal(resolved({ ...base, inputs: { [`${imageInput.id}.tolerance`]: '12' } }).texts[`${imageInput.id}.tolerance`], '12')
  const config = resolved({ ...base, inputs: { [text.id]: { file: 'x' }, nope: 'x' } })
  assert.ok(config.issues.some((issue) => issue.path === `inputs.${text.id}`))
  assert.ok(config.issues.some((issue) => issue.path === 'inputs.nope'))
})

check('timeline', () => {
  assert.deepEqual(resolved(base).timeline, emptyTimeline())
  const config = resolved({
    ...base,
    timeline: { seconds: 4, fps: 30, tracks: [{ target: range.id, keys: [{ t: 0, value: range.min }] }, { target: 'nope', keys: [] }] },
  })
  assert.deepEqual(
    config.timeline.tracks.map((track) => track.target),
    [range.id],
  )
  assert.ok(config.issues.some((issue) => issue.level === 'warning' && issue.path.startsWith('timeline')))
})

check('unknown keys', () => {
  const config = resolved({ ...base, foo: 1 })
  assert.ok(config.issues.some((issue) => issue.level === 'warning' && issue.path === 'foo'))
})

check('output', () => {
  assert.deepEqual(resolved(base).output, { png: { scale: 2 }, svg: false, video: null, separation: null })
  assert.deepEqual(resolved({ ...base, output: { svg: true } }).output, { png: { scale: 2 }, svg: true, video: null, separation: null })
})

check('round trip', () => {
  for (const tool of tools) {
    for (const item of [undefined, ...tool.presets]) {
      const first = resolved({ format: 'axis/1', tool: tool.id, ...(item ? { preset: item.id } : {}), seed: 7 })
      const again = resolved(JSON.parse(JSON.stringify(toConfig(tool, first, { preset: item?.id }))))
      for (const key of ['parameters', 'texts', 'images', 'seed', 'timeline'] as const) assert.deepEqual(again[key], first[key], `${tool.id} ${item?.id ?? 'defaults'} ${key}`)
    }
  }
})

check('sparse', () => {
  const defaults = resolved(base)
  assert.deepEqual(toConfig(contour, defaults), { format: 'axis/1', tool: 'contour' })
  const value = range.defaultValue === range.min ? range.max : range.min
  assert.deepEqual(toConfig(contour, { ...defaults, parameters: { ...defaults.parameters, [range.id]: value } }), { format: 'axis/1', tool: 'contour', parameters: { [range.id]: value } })
  const withPreset = resolved({ ...base, preset: preset.id })
  assert.deepEqual(toConfig(contour, withPreset, { preset: preset.id }), { format: 'axis/1', tool: 'contour', preset: preset.id })
})

check('key order', () => {
  const ids = contour.parameters.filter((parameter) => parameter.kind === 'range').map((parameter) => parameter.id)
  const defaults = resolved(base)
  const parameters = { ...defaults.parameters }
  // Set the ranges in reverse so the writer, not the caller, decides the order.
  for (const id of [...ids].reverse()) {
    const definition = contour.parameters.find((parameter) => parameter.id === id) as RangeParameterDefinition
    parameters[id] = definition.defaultValue === definition.min ? definition.max : definition.min
  }
  const text = contour.inputs.find((input) => input.kind === 'text')!
  const config = toConfig(
    contour,
    { ...defaults, seed: 3, t: 0.5, texts: { ...defaults.texts, [text.id]: '山' }, parameters, timeline: { seconds: 4, fps: 30, tracks: [{ target: ids[0], keys: [{ t: 0, value: 1 }] }] } },
    { preset: preset.id, output: { svg: true } },
  )
  assert.deepEqual(Object.keys(config), ['format', 'tool', 'preset', 'seed', 't', 'inputs', 'parameters', 'timeline', 'output'])
  const order = contour.parameters.map((parameter) => parameter.id)
  const written = Object.keys(config.parameters!)
  assert.deepEqual(written, [...written].sort((a, b) => order.indexOf(a) - order.indexOf(b)))
})

check('omitted defaults', () => {
  const defaults = resolved(base)
  const config = toConfig(contour, { ...defaults, t: 0, timeline: emptyTimeline() }, { output: { png: { scale: 2 }, svg: false, video: null } })
  assert.deepEqual(config, { format: 'axis/1', tool: 'contour' })
  assert.deepEqual(toConfig(contour, defaults, { output: { png: { scale: 4 }, svg: false, video: null } }).output, { png: { scale: 4 } })
})

// --- output.separation ---

check('separation absent', () => {
  assert.equal(resolved(base).output.separation, null)
})

check('separation defaults', () => {
  const config = resolved({ ...base, output: { separation: {} } })
  assert.deepEqual(config.output.separation, DEFAULT_SEPARATION)
  assert.deepEqual(config.issues, [])
})

const separationValues = { inks: { accent: 'fluorescent-pink' }, paper: '#FFFFFF', misregistration: 4, halftone: true }

check('separation values', () => {
  assert.deepEqual(resolved({ ...base, output: { separation: separationValues } }).output.separation, {
    inks: { ink: 'palette', accent: 'fluorescent-pink', secondary: 'palette' },
    paper: '#FFFFFF',
    misregistration: 4,
    grain: 0.2,
    halftone: { cell: 8 },
  })
})

check('separation bad values', () => {
  const config = resolved({ ...base, output: { separation: { inks: { ink: 'nope' }, misregistration: 40, paper: 'beige', grain: -1, halftone: { cell: 2 } } } })
  assert.deepEqual(config.issues.map((issue) => [issue.level, issue.path]).sort(), [
    ['warning', 'output.separation.grain'],
    ['warning', 'output.separation.halftone'],
    ['warning', 'output.separation.inks.ink'],
    ['warning', 'output.separation.misregistration'],
    ['warning', 'output.separation.paper'],
  ])
  assert.deepEqual(config.output.separation, { ...DEFAULT_SEPARATION, halftone: { cell: 8 } })
  const bad = resolved({ ...base, output: { separation: 5 } })
  assert.deepEqual(bad.issues.map((issue) => issue.path), ['output.separation'])
  assert.equal(bad.output.separation, null)
})

check('separation sparse', () => {
  const defaults = resolved(base)
  assert.deepEqual(toConfig(contour, defaults, { output: { separation: DEFAULT_SEPARATION } }).output, { separation: {} })
  const changed = { ...DEFAULT_SEPARATION, inks: { ...DEFAULT_SEPARATION.inks, accent: 'fluorescent-pink' }, halftone: { cell: 12 } }
  assert.deepEqual(toConfig(contour, defaults, { output: { separation: changed } }).output, {
    separation: { inks: { accent: 'fluorescent-pink' }, halftone: { cell: 12 } },
  })
  assert.equal('output' in toConfig(contour, defaults, { output: { separation: null } }), false)
})

check('separation round trip', () => {
  const first = resolved({ ...base, output: { separation: separationValues } })
  const again = resolved(toConfig(contour, first, { output: first.output }))
  assert.deepEqual(again.output.separation, first.output.separation)
  const written = toConfig(contour, first, { output: { png: { scale: 4 }, separation: DEFAULT_SEPARATION } })
  assert.deepEqual(Object.keys(written.output!), ['png', 'separation'])
})

check('ratio table', () => {
  assert.deepEqual([...RATIO_IDS], ['4:5', '3:4', '1:1', '16:9', '9:16'])
  assert.deepEqual(RATIO_SIZES, {
    '4:5': { width: 1600, height: 2000 },
    '3:4': { width: 1600, height: 2134 },
    '1:1': { width: 1600, height: 1600 },
    '16:9': { width: 2844, height: 1600 },
    '9:16': { width: 1600, height: 2844 },
  })
  for (const { width, height } of Object.values(RATIO_SIZES)) {
    assert.ok(width % 2 === 0 && height % 2 === 0)
    assert.equal(Math.min(width, height), 1600)
  }
})

check('tool ratios', () => {
  for (const tool of tools) {
    assert.equal(defaultRatio(tool), ['glyph-fill', 'tape', 'sticker', 'object', 'drawing', 'data-chart', 'lettering'].includes(tool.id) ? '1:1' : '4:5', tool.id)
    const ratios = toolRatios(tool)
    assert.ok(ratios.includes(defaultRatio(tool)), tool.id)
    assert.deepEqual(ratios, [...ratios].sort((a, b) => RATIO_IDS.indexOf(a) - RATIO_IDS.indexOf(b)), tool.id)
  }
  assert.throws(() => defaultRatio({ id: 'x', canvas: { width: 1000, height: 1000 } }), /not one of the canvas ratios/)
})

check('ratioForSize', () => {
  assert.equal(ratioForSize({ width: 2844, height: 1600 }), '16:9')
  assert.equal(ratioForSize({ width: 1600, height: 2844 }), '9:16')
  for (const size of [{ width: 2000, height: 1600 }, { width: 1600, height: 2134.4 }, { width: 1600, height: 1600, marginRatio: 0.1 }, null, '16:9']) {
    assert.equal(ratioForSize(size), undefined, JSON.stringify(size))
  }
})

check('request canvas', () => {
  assert.deepEqual(buildToolRequest(contour, { seed: 1, ratio: '16:9' }).canvas, { width: 2844, height: 1600, content: { x: 112, y: 112, w: 2620, h: 1376 } })
  assert.deepEqual(buildToolRequest(contour, { seed: 1 }).canvas, buildToolRequest(contour, { seed: 1, ratio: '4:5' }).canvas)
})

const wide = { ...contour, ratios: ['4:5', '1:1', '16:9'] as RatioId[] }
function resolvedWide(raw: unknown): ResolvedConfig {
  const result = resolveConfig(raw, [wide])
  assert.ok('tool' in result, `expected a resolved config, got ${JSON.stringify(result.issues)}`)
  return result
}
function wideErrors(raw: unknown) {
  const result = resolveConfig(raw, [wide])
  assert.ok(!('tool' in result), `expected errors for ${JSON.stringify(raw)}`)
  return result.issues
}

check('canvas: absent is the default', () => {
  assert.equal(resolved(base).ratio, '4:5')
  assert.equal(resolved({ format: 'axis/1', tool: 'glyph-fill' }).ratio, '1:1')
})

check('canvas: an offered ratio', () => {
  const config = resolvedWide({ ...base, canvas: { width: 2844, height: 1600 } })
  assert.equal(config.ratio, '16:9')
  assert.equal(config.issues.length, 0)
})

check('canvas: not offered', () => {
  const result = resolveConfig({ ...base, canvas: { width: 2844, height: 1600 } }, [{ ...contour, ratios: ['4:5'] }])
  assert.ok(!('tool' in result))
  const issues = result.issues
  assert.ok(issues.some((issue) => issue.level === 'error' && issue.path === 'canvas' && issue.message.includes('1600×2000 (4:5)')), JSON.stringify(issues))
})

check('canvas: almost right', () => {
  for (const canvas of [{ width: 1600, height: 2844 }, { width: 2844, height: 1600.5 }, { width: 2844, height: 1600, marginRatio: 0.1 }, '16:9']) {
    assert.ok(wideErrors({ ...base, canvas }).some((issue) => issue.level === 'error' && issue.path === 'canvas'), JSON.stringify(canvas))
  }
})

check('canvas: written only when not the default', () => {
  const state = { ...resolvedWide(base), t: 0, timeline: emptyTimeline() }
  assert.ok(!('canvas' in toConfig(wide, { ...state, ratio: '4:5' })))
  const config = toConfig(wide, { ...state, seed: 4, ratio: '16:9', timeline: { ...emptyTimeline(), tracks: [{ target: range.id, keys: [{ t: 0, value: range.min, ease: 'smooth' }, { t: 0.5, value: range.max, ease: 'smooth' }] }] } }, { output: { svg: true } })
  assert.deepEqual(config.canvas, { width: 2844, height: 1600 })
  const keys = Object.keys(config)
  assert.ok(keys.indexOf('canvas') > keys.indexOf('timeline') && keys.indexOf('timeline') >= 0, keys.join())
  assert.ok(keys.indexOf('canvas') < keys.indexOf('output'), keys.join())
  assert.equal(resolvedWide(config).ratio, '16:9')
  const explicit = resolvedWide({ ...base, canvas: { width: 1600, height: 2000 } })
  assert.equal(explicit.ratio, '4:5')
  assert.ok(!('canvas' in toConfig(wide, { ...explicit, t: 0 })))
})

check('sidecar keeps the ratio', () => {
  const sidecar = exportConfig(wide, { seed: 3, t: 0, inputs: defaultToolInputs(wide), parameters: defaultToolParameters(wide), timeline: emptyTimeline(), ratio: '16:9' }, { output: { svg: true } })
  assert.equal(readConfigFile(JSON.stringify(sidecar), [wide])!.ratio, '16:9')
  assert.equal(readConfigFile(JSON.stringify({ toolId: 'contour', seed: 2, inputs: {} }), tools)!.ratio, '4:5')
})

check('an option under its former name opens as the option it is now', () => {
  const file = (solver: string) => resolved({ format: 'axis/1', tool: 'subject-mask', parameters: { 'layout.mode': 'avoid', 'layout.solver': solver } })
  const former = file('akong')
  assert.equal(former.parameters['layout.solver'], 'interlock')
  assert.deepEqual(former.issues, [])
  assert.equal(file('constructor').parameters['layout.solver'], file('poster').parameters['layout.solver'], 'only the names listed are read')
})

check('a retired Layout Solver configuration opens Subject Mask with the layout solved', () => {
  const result = resolved({
    format: 'axis/1',
    tool: 'layout-solver',
    preset: 'split',
    seed: 4,
    inputs: { subject: { sample: 'pendant' }, title: '吊灯', meta: 'ATOM63' },
    parameters: { 'solver.columns': 8, 'solver.imageShare': 0.64, 'palette.preset': 'paper-moss' },
  })
  assert.equal(result.tool.id, 'subject-mask')
  assert.equal(result.preset, 'layout-solve')
  assert.equal(result.seed, 4)
  assert.equal(result.texts['layout.title'], '吊灯')
  assert.equal(result.texts['layout.meta'], 'ATOM63')
  assert.deepEqual(result.images.subject, { sample: 'pendant' })
  assert.equal(result.parameters['layout.art'], 'solve')
  assert.equal(result.parameters['layout.solver'], 'split')
  assert.equal(result.parameters['layout.columns'], 8)
  assert.equal(result.parameters['layout.artScale'], 0.8)
  assert.equal(result.parameters['palette.preset'], 'paper-moss')
  assert.ok(result.issues.some((issue) => issue.path === 'tool' && issue.level === 'warning'))
  assert.ok(!result.issues.some((issue) => issue.path.startsWith('parameters.') || issue.path.startsWith('inputs.')), JSON.stringify(result.issues))
})
