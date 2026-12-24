/**
 * Checks the Chinese and English dictionaries (`src/i18n`) so nothing ships untranslated:
 *
 * - every tool's name, description, inputs, parameters (label, hint, options), presets, palettes
 *   and stat tiles has text in both languages, and no entry is left over from a removed id;
 * - the UI messages have the same keys and the same `{placeholders}` in both languages;
 * - English text has no Chinese in it, except a preset label quoting the characters it draws;
 * - the UI source (`src/components`, `src/pages`, `src/hooks`, `src/lib`, `src/layout-editor` and the root files) has no Chinese and no literal English labels left
 *   outside the dictionaries.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { placeholders } from '../src/i18n/format'
import { LOCALES, type Locale } from '../src/i18n/locale'
import { inputText, parameterText, TOOL_TEXTS } from '../src/i18n/localizeTool'
import { MESSAGES } from '../src/i18n/messages'
import { tools } from '../src/tools'
import { SAMPLE_IMAGES } from '../src/tools/image/store'
import { PALETTE_PARAMETER } from '../src/tools/request'

const CJK = /[\u3400-\u9fff\uf900-\ufaff\u3000-\u303f\uff00-\uffef]/
const failures: string[] = []
const fail = (message: string) => failures.push(message)

/** Words a stat tile can show instead of a number (Subject Mask's mask source). */
const STAT_WORDS = ['alpha', 'backdrop', 'full frame']

for (const locale of LOCALES) {
  const texts = TOOL_TEXTS[locale]
  const where = (path: string) => `${locale}: ${path}`
  const need = (value: string | undefined, path: string) => {
    if (!value || !value.trim()) fail(where(`missing ${path}`))
  }

  for (const tool of tools) {
    const own = texts.tools[tool.id]
    if (!own) {
      fail(where(`missing tool ${tool.id}`))
      continue
    }
    need(own.name, `${tool.id}.name`)
    need(own.description, `${tool.id}.description`)
    for (const input of tool.inputs) need(inputText(texts, tool.id, input.id), `${tool.id}.inputs.${input.id}`)
    for (const parameter of tool.parameters) {
      const text = parameterText(texts, tool.id, parameter.id)
      need(text.label, `${tool.id}.params.${parameter.id}.label`)
      if (parameter.hint) need(text.hint, `${tool.id}.params.${parameter.id}.hint`)
      if (parameter.kind === 'select') {
        const options = parameter.id === PALETTE_PARAMETER ? texts.shared.palettes : text.options
        for (const option of parameter.options) need(options?.[option], `${tool.id}.params.${parameter.id}.options.${option}`)
      }
    }
    for (const preset of tool.presets) need(own.presets[preset.id], `${tool.id}.presets.${preset.id}`)
    for (const palette of tool.palettes) need(texts.shared.palettes[palette.id], `palettes.${palette.id}`)
    for (const tile of tool.summarize?.({}) ?? []) need(texts.shared.stats[tile.label], `stats.${tile.label}`)

    // Entries for ids the tool no longer has are stale text nobody will see.
    const inputs = new Set(tool.inputs.map((input) => input.id))
    const parameters = new Set(tool.parameters.map((parameter) => parameter.id))
    const presets = new Set(tool.presets.map((preset) => preset.id))
    for (const id of Object.keys(own.inputs)) if (!inputs.has(id)) fail(where(`${tool.id}.inputs.${id} has no input`))
    for (const id of Object.keys(own.params)) if (!parameters.has(id)) fail(where(`${tool.id}.params.${id} has no parameter`))
    for (const id of Object.keys(own.presets)) if (!presets.has(id)) fail(where(`${tool.id}.presets.${id} has no preset`))
  }
  for (const id of Object.keys(texts.tools)) if (!tools.some((tool) => tool.id === id)) fail(where(`tools.${id} has no tool`))
  const allInputs = new Set(tools.flatMap((tool) => tool.inputs.map((input) => input.id)))
  const allParameters = new Set(tools.flatMap((tool) => tool.parameters.map((parameter) => parameter.id)))
  const allPalettes = new Set(tools.flatMap((tool) => tool.palettes.map((palette) => palette.id)))
  for (const id of Object.keys(texts.shared.inputs)) if (!allInputs.has(id)) fail(where(`shared.inputs.${id} has no input`))
  for (const id of Object.keys(texts.shared.params)) if (!allParameters.has(id)) fail(where(`shared.params.${id} has no parameter`))
  for (const id of Object.keys(texts.shared.palettes)) if (!allPalettes.has(id)) fail(where(`shared.palettes.${id} has no palette`))

  for (const sample of SAMPLE_IMAGES) need(texts.shared.samples[sample.key], `samples.${sample.key}`)
  for (const word of STAT_WORDS) need(texts.shared.statValues[word], `statValues.${word}`)
}

// The two message sets: same keys, same placeholders.
{
  const [first, ...others] = LOCALES
  const keys = Object.keys(MESSAGES[first])
  for (const locale of others) {
    const otherKeys = Object.keys(MESSAGES[locale])
    for (const key of keys) if (!(key in MESSAGES[locale])) fail(`${locale}: missing message ${key}`)
    for (const key of otherKeys) if (!(key in MESSAGES[first])) fail(`${first}: missing message ${key}`)
    for (const key of keys) {
      const a = placeholders(MESSAGES[first][key as keyof (typeof MESSAGES)[Locale]]).join(',')
      const b = placeholders(MESSAGES[locale][key as keyof (typeof MESSAGES)[Locale]] ?? '').join(',')
      if (a !== b) fail(`message ${key}: placeholders differ (${first} {${a}} vs ${locale} {${b}})`)
    }
  }
}

// English has no Chinese, except preset labels quoting the characters the preset draws.
{
  const walk = (value: unknown, path: string, allowed = '') => {
    if (typeof value === 'string') {
      const stray = [...value].filter((char) => CJK.test(char) && !allowed.includes(char))
      if (stray.length > 0) fail(`en: ${path} has Chinese text: ${value}`)
    } else if (value && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) walk(child, `${path}.${key}`, allowed)
    }
  }
  walk(MESSAGES.en, 'messages')
  const { tools: perTool, ...shared } = TOOL_TEXTS.en
  walk(shared, 'shared')
  for (const [toolId, text] of Object.entries(perTool)) {
    const { presets, ...rest } = text
    walk(rest, `tools.${toolId}`)
    const tool = tools.find((item) => item.id === toolId)
    for (const [presetId, label] of Object.entries(presets)) {
      const preset = tool?.presets.find((item) => item.id === presetId)
      walk(label, `tools.${toolId}.presets.${presetId}`, Object.values(preset?.inputs ?? {}).join(''))
    }
  }
}

// The UI source keeps its text in the dictionaries.
{
  const root = new URL('../src/', import.meta.url).pathname
  const files: string[] = ['main.tsx', 'router.tsx', 'theme.tsx'].map((name) => join(root, name))
  const collect = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name)
      if (statSync(path).isDirectory()) collect(path)
      else if (/\.tsx?$/.test(name)) files.push(path)
    }
  }
  for (const dir of ['components', 'pages', 'hooks', 'lib', 'layout-editor']) collect(join(root, dir))
  // Attributes a person reads; brand names are allowed as they are.
  const literalLabel = /\b(aria-label|label|name|title|alt|placeholder|description)="([^"]*[A-Za-z][^"]*)"/g
  const allowedLiterals = new Set(['ATOM63 Tools'])
  for (const file of files) {
    const source = readFileSync(file, 'utf8')
    const code = source
      .replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '))
      .replace(/(^|[^:])\/\/.*$/gm, '$1')
    code.split('\n').forEach((line, index) => {
      const at = `${file.slice(root.length - 4)}:${index + 1}`
      if (CJK.test(line)) fail(`${at}: Chinese text outside the dictionaries: ${line.trim()}`)
      for (const match of line.matchAll(literalLabel)) {
        if (!allowedLiterals.has(match[2])) fail(`${at}: literal ${match[1]}="${match[2]}"; put it in src/i18n/messages`)
      }
      const jsxText = file.endsWith('.tsx') ? line.match(/(?<![=-])>\s*([A-Za-z][A-Za-z ]{2,})\s*</) : null
      if (jsxText && !allowedLiterals.has(jsxText[1].trim())) fail(`${at}: literal text "${jsxText[1].trim()}"; put it in src/i18n/messages`)
    })
  }
}

if (failures.length > 0) {
  console.error(failures.join('\n'))
  console.error(`\n${failures.length} i18n problem(s). Dictionaries: src/i18n/messages/{zh,en}.ts and src/i18n/tools/{zh,en}.ts.`)
  process.exit(1)
}
console.log(`i18n ok: ${LOCALES.join(' + ')}, ${tools.length} tools, ${Object.keys(MESSAGES.zh).length} UI strings each`)
