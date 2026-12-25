import { access, mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { resolveConfig } from '../src/config/resolve'
import type { ConfigOutput, ImageRef } from '../src/config/types'
import { toConfig } from '../src/config/write'
import { SAMPLE_IMAGES } from '../src/tools/image/store'
import { findTool, tools } from '../src/tools'
import { RATIO_IDS, RATIO_SIZES, toolRatios, type RatioId } from '../src/tools/ratios'
import { animatableParameters, videoSize } from '../src/tools/timeline'
import { lazySession } from './browser'
import { applyFormulas, FORMULA_KINDS, FORMULAS, readFormulas, type Formula } from '../src/formulas/formulas'
import { isPage, resolvePage } from '../src/page/resolve'
import type { AxisPage } from '../src/page/types'
import { effectPass, pageMoves } from '../src/page/effects'
import { describePage, loadPage, packPage, unpackPage } from './page'
import { changesText, generatePages, generateSeriesPages, inspectPage, pageChanges, verdictLines } from './loop'
import { formatIssues, loadConfig, renderSvg, toolSize } from './load'
import { pageSeparation } from '../src/page/plates'
import { printedPage, separatedPngs, separationOptions } from './separate'
import { encodeTimeline, renderVideo } from './video'
import type { CliIO } from './main'

/** Splits flags from positional arguments; `--set` may repeat. */
export function parseArgs(argv: string[]) {
  const positional: string[] = []
  const flags: Record<string, string | true> = {}
  const sets: string[] = []
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--set') sets.push(argv[++i] ?? '')
    else if (arg === '-o' || arg === '--out' || arg === '--preset' || arg === '--seed' || arg === '--canvas' || arg === '--pick' || arg === '--count') flags[arg.replace(/^-+/, '')] = argv[++i] ?? ''
    else if (arg.startsWith('--')) flags[arg.slice(2)] = true
    else positional.push(arg)
  }
  return { positional, flags, sets }
}

function toolOrThrow(id: string | undefined) {
  const tool = id ? findTool(id) : undefined
  if (!tool) throw new Error(`unknown tool ${JSON.stringify(id ?? '')}; see \`axis tools\``)
  return tool
}


export function toolsCommand(io: CliIO) {
  for (const tool of tools) io.stdout(`${tool.id}\t${tool.name}\t${tool.description}\t${[...new Set(tool.inputs.map((input) => input.kind))].join(',')}\n`)
  return 0
}

export function describeCommand(argv: string[], io: CliIO) {
  if (argv[0] === 'page') {
    io.stdout(`${JSON.stringify(describePage(), null, 2)}\n`)
    return 0
  }
  const tool = toolOrThrow(argv[0])
  const described = {
    id: tool.id,
    name: tool.name,
    description: tool.description,
    canvas: { width: tool.canvas?.width ?? 1600, height: tool.canvas?.height ?? 1600 },
    ratios: toolRatios(tool).map((ratio) => ({ ratio, ...RATIO_SIZES[ratio] })),
    inputs: tool.inputs.map((input) =>
      input.kind === 'text'
        ? { id: input.id, kind: input.kind, label: input.label, default: input.defaultValue, minLength: input.minLength, maxLength: input.maxLength }
        : { id: input.id, kind: input.kind, label: input.label, default: { sample: input.defaultValue.replace(/^sample:/, '') } },
    ),
    parameters: tool.parameters.map((parameter) => ({
      id: parameter.id,
      kind: parameter.kind,
      label: parameter.label,
      ...(parameter.hint ? { hint: parameter.hint } : {}),
      default: parameter.defaultValue,
      ...(parameter.kind === 'range' ? { min: parameter.min, max: parameter.max, step: parameter.step } : {}),
      ...(parameter.kind === 'select' ? { options: parameter.options } : {}),
    })),
    presets: tool.presets.map((preset) => ({ id: preset.id, label: preset.label })),
    animatable: animatableParameters(tool).map((parameter) => parameter.id),
    samples: SAMPLE_IMAGES.map((sample) => sample.key.replace(/^sample:/, '')),
  }
  io.stdout(`${JSON.stringify(described, null, 2)}\n`)
  return 0
}

/**
 * A `--set` value: an image input takes `sample:<id>`, `from:<file>` or a file path, typed from the
 * shell's folder and written relative to the configuration; a parameter a number, true / false or text.
 */
function setValue(tool: ReturnType<typeof toolOrThrow>, id: string, text: string, paths: { cwd: string; configDir: string }): string | number | boolean | ImageRef {
  const input = tool.inputs.find((item) => item.id === id)
  const fromConfig = (value: string) => relative(paths.configDir, resolve(paths.cwd, value))
  if (input?.kind === 'image') return text.startsWith('sample:') ? { sample: text.slice(7) } : text.startsWith('from:') ? { from: fromConfig(text.slice(5)) } : { file: fromConfig(text) }
  if (input || !tool.parameters.some((parameter) => parameter.id === id)) return text
  if (text === 'true' || text === 'false') return text === 'true'
  return text.trim() !== '' && Number.isFinite(Number(text)) ? Number(text) : text
}

export async function newCommand(argv: string[], io: CliIO) {
  const { positional, flags, sets } = parseArgs(argv)
  const tool = toolOrThrow(positional[0])
  if (typeof flags.o !== 'string' || !flags.o) throw new Error('axis new needs -o <file>')
  const path = resolve(io.cwd, flags.o)
  if (!flags.force && (await access(path).then(() => true, () => false))) throw new Error(`${flags.o} exists; add --force to replace it`)
  const canvas = flags.canvas
  if (canvas !== undefined && !RATIO_IDS.includes(canvas as RatioId)) throw new Error('--canvas takes 4:5, 3:4, 1:1, 16:9 or 9:16')
  const inputs: Record<string, unknown> = {}
  const parameters: Record<string, unknown> = {}
  for (const set of sets) {
    const at = set.indexOf('=')
    if (at < 1) throw new Error(`--set needs id=value, got ${JSON.stringify(set)}`)
    const id = set.slice(0, at)
    const target = tool.parameters.some((parameter) => parameter.id === id) ? parameters : inputs
    target[id] = setValue(tool, id, set.slice(at + 1), { cwd: io.cwd, configDir: dirname(path) })
  }
  const raw = {
    format: 'axis/1',
    tool: tool.id,
    ...(typeof flags.preset === 'string' ? { preset: flags.preset } : {}),
    ...(typeof flags.seed === 'string' ? { seed: Number(flags.seed) } : {}),
    inputs,
    parameters,
    ...(canvas !== undefined ? { canvas: RATIO_SIZES[canvas as RatioId] } : {}),
  }
  const result = resolveConfig(raw, tools)
  const issues = result.issues
  // Writing a file that silently drops what was asked for helps no one: every issue stops `new`.
  if (!('tool' in result) || issues.length) throw new Error(formatIssues(flags.o, issues).trimEnd())
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, `${JSON.stringify(toConfig(tool, result, { preset: result.preset }), null, 2)}\n`)
  io.stdout(`${flags.o}\n`)
  return 0
}

export async function checkCommand(argv: string[], io: CliIO) {
  const { positional } = parseArgs(argv)
  if (!positional.length) throw new Error('axis check needs at least one file')
  let failed = false
  for (const file of positional) {
    let raw: unknown
    try {
      raw = JSON.parse(await readFile(resolve(io.cwd, file), 'utf8'))
    } catch (error) {
      io.stdout(`${file}: error (file): ${error instanceof SyntaxError ? `not valid JSON (${error.message})` : 'cannot be read'}\n`)
      failed = true
      continue
    }
    const result = isPage(raw) ? resolvePage(raw, tools) : resolveConfig(raw, tools)
    io.stdout(formatIssues(file, result.issues))
    if (result.issues.some((issue) => issue.level === 'error')) failed = true
  }
  return failed ? 1 : 0
}

/** Where a rewritten page goes: over the file it was read from, or to `-o`, which is not written over unasked. */
async function pageTarget(command: string, argv: string[], io: CliIO) {
  const { positional, flags } = parseArgs(argv)
  if (positional.length !== 1) throw new Error(`axis ${command} needs one page file`)
  const source = resolve(io.cwd, positional[0])
  const target = typeof flags.o === 'string' && flags.o ? resolve(io.cwd, flags.o) : source
  if (target !== source && !flags.force && (await access(target).then(() => true, () => false))) throw new Error(`${flags.o} exists; add --force to replace it`)
  await mkdir(dirname(target), { recursive: true })
  return { source, target }
}

function formulaText(formula: Formula): string {
  const lines = [`${formula.kind}  ${formula.name}  ${formula.en}  (${formula.id})`, `  how: ${formula.how}`, `  fits: ${formula.fits}`]
  if (formula.watch) lines.push(`  watch: ${formula.watch}`)
  if (formula.page || formula.title) lines.push(`  keys: \`axis apply <page> "${formula.name}"\` puts them on a page: ${JSON.stringify({ ...formula.page, ...(formula.title ? { 'finish of the title': formula.title } : {}) })}`)
  if (formula.example) lines.push(`  start from: ${formula.example}`)
  if (formula.doc) lines.push(`  recipe: ${formula.doc}`)
  return `${lines.join('\n')}\n`
}

/** Without words the whole list; with a request, what each name in it means and how to build it. */
export function formulasCommand(argv: string[], io: CliIO) {
  const { positional, flags } = parseArgs(argv)
  const request = positional.join(' ')
  if (!request) {
    if (flags.json) io.stdout(`${JSON.stringify(FORMULAS, null, 2)}\n`)
    else {
      for (const kind of FORMULA_KINDS) for (const formula of FORMULAS.filter((item) => item.kind === kind)) io.stdout(`${kind}\t${formula.name}\t${formula.en}\t${formula.says}\n`)
    }
    return 0
  }
  const read = readFormulas(request)
  if (flags.json) io.stdout(`${JSON.stringify(read, null, 2)}\n`)
  else {
    if (read.subject) io.stdout(`subject: ${read.subject}\n`)
    if (read.count) io.stdout(`posters: ${read.count}\n`)
    if (read.dense.includes('layout')) io.stdout('dense layout: .claude/skills/poster-layout/dense-mode.md\n')
    if (read.dense.includes('fx')) io.stdout('dense fx, five or six surface layers: .claude/skills/poster-layout/dense-fx.md\n')
    if (read.plain) io.stdout('平印: no fx, no deco\n')
    if (read.sparse) io.stdout('留白: few words, much room\n')
    for (const formula of read.formulas) io.stdout(`\n${formulaText(formula)}`)
    const missing = [
      ...(read.subject ? [] : ['no subject: ask for one']),
      ...(read.formulas.some((formula) => formula.kind === 'idea') ? [] : ['no idea named: choose one of the nine']),
      ...(read.formulas.some((formula) => formula.kind === 'look' || formula.id === 'idea-pretend') ? [] : ['no look named: choose one by the subject']),
      ...(read.count ? [] : ['no number: nine posters']),
      ...(read.sparse || read.dense.includes('layout') || read.formulas.some((formula) => formula.id === 'look-poetry') ? [] : ['density: dense unless the request says otherwise']),
    ]
    if (missing.length) io.stdout(`\nleft open (.claude/skills/poster-layout/formulas.md):\n${missing.map((line) => `  ${line}\n`).join('')}`)
    for (const note of read.notes) io.stdout(`\nnote: ${note}\n`)
    for (const part of read.unknown) io.stdout(`\nnot a name, read it as plain words: ${part}\n`)
  }
  const named = read.formulas.length || read.dense.length || read.plain || read.sparse
  if (!named) io.stderr('no formula is named there; see `axis formulas`\n')
  return named ? 0 : 1
}

export async function applyCommand(argv: string[], io: CliIO) {
  const [file, ...words] = parseArgs(argv).positional
  const request = words.join(' ')
  if (!file || !request) throw new Error('axis apply needs a page file and the names, for example: axis apply poster.axis.json "错版 + 封膜" -o out.axis.json')
  const { formulas, notes } = readFormulas(request)
  const raw = JSON.parse(await readFile(resolve(io.cwd, file), 'utf8')) as AxisPage
  if (!isPage(raw)) throw new Error(`${file} is not a page (axis/2)`)
  const { page, applied, byHand } = applyFormulas(raw, formulas)
  if (!applied.length) throw new Error(byHand.length ? `${byHand.map((formula) => formula.name).join(', ')}: pieces on the page, built by hand; see \`axis formulas "${request}"\`` : 'no fx or film is named there; see `axis formulas`')
  const { target } = await pageTarget('apply', [file, ...argv.filter((arg) => arg !== file && !words.includes(arg))], io)
  await writeFile(target, `${JSON.stringify(page, null, 2)}\n`)
  io.stdout(`${target}\n`)
  for (const formula of applied) if (formula.watch) io.stderr(`${formula.name}: ${formula.watch}\n`)
  for (const formula of byHand) io.stderr(`${formula.name}: not applied, it is built by hand. ${formula.how}\n`)
  for (const note of notes) io.stderr(`note: ${note}\n`)
  return 0
}

export async function packCommand(argv: string[], io: CliIO) {
  const { source, target } = await pageTarget('pack', argv, io)
  await writeFile(target, `${JSON.stringify(await packPage(source), null, 2)}\n`)
  io.stdout(`${target}\n`)
  return 0
}

export async function unpackCommand(argv: string[], io: CliIO) {
  const { source, target } = await pageTarget('unpack', argv, io)
  const { page, written } = await unpackPage(source, dirname(target))
  await writeFile(target, `${JSON.stringify(page, null, 2)}\n`)
  for (const path of [target, ...written]) io.stdout(`${path}\n`)
  return 0
}

export async function diffCommand(argv: string[], io: CliIO) {
  const { positional, flags } = parseArgs(argv)
  if (positional.length < 1 || positional.length > 2) throw new Error('axis diff needs a page file, and may take an older one to compare it with')
  const [file, than] = positional
  const found = await pageChanges(resolve(io.cwd, file), than === undefined ? undefined : resolve(io.cwd, than))
  io.stdout(flags.json ? `${JSON.stringify(found, null, 2)}\n` : changesText(file, found, than))
  return 0
}

/** A whole number from 1 after a flag; undefined without the flag. */
function countFlag(flags: Record<string, string | true>, name: string) {
  if (flags[name] === undefined) return undefined
  const value = Number(flags[name])
  if (!Number.isInteger(value) || value < 1) throw new Error(`--${name} takes a whole number from 1`)
  return value
}

export async function generateCommand(argv: string[], io: CliIO) {
  const { positional, flags } = parseArgs(argv)
  if (flags.series ? positional.length < 2 : positional.length !== 1) throw new Error(flags.series ? 'axis generate --series needs two page files or more' : 'axis generate needs one page file')
  if (flags.series && (flags.pick || flags.count)) throw new Error('--series writes every arrangement the pages share, so it takes no --pick or --count')
  const session = lazySession()
  try {
    if (flags.series) {
      const all = await generateSeriesPages(positional.map((path) => resolve(io.cwd, path)), { force: !!flags.force }, session.get)
      for (const { paths } of all) for (const path of paths) io.stdout(`${path}\n`)
      io.stderr(`${all.length} arrangements for ${positional.length} pages: ${all.map(({ kind }) => kind).join(', ')}\n`)
      return 0
    }
    const { written, of } = await generatePages(resolve(io.cwd, positional[0]), { pick: countFlag(flags, 'pick'), count: countFlag(flags, 'count'), force: !!flags.force }, session.get)
    for (const { path } of written) io.stdout(`${path}\n`)
    io.stderr(`${written.length} of ${of} arrangements\n`)
    return 0
  } finally {
    await session.close()
  }
}

export async function verdictsCommand(argv: string[], io: CliIO) {
  const { positional } = parseArgs(argv)
  for (const path of positional.length ? positional : ['.']) io.stdout(await verdictLines(resolve(io.cwd, path), path))
  return 0
}

export async function inspectCommand(argv: string[], io: CliIO) {
  const { positional } = parseArgs(argv)
  if (!positional.length) throw new Error('axis inspect needs at least one page file')
  const session = lazySession()
  let failed = false
  try {
    for (const file of positional) {
      const { problems, facts } = await inspectPage(resolve(io.cwd, file), session.get)
      if (problems.length) failed = true
      io.stdout(`${file}: ${problems.length ? `${problems.length} to put right` : 'nothing to put right'}\n${[...problems.map((line) => `  ! ${line}`), ...facts.map((line) => `  ${line}`)].join('\n')}\n`)
    }
    return failed ? 1 : 0
  } finally {
    await session.close()
  }
}

/** False for a file that cannot be read or parsed: `loadConfig` says what is wrong with it. */
async function isPageFile(path: string) {
  try {
    return isPage(JSON.parse(await readFile(path, 'utf8')))
  } catch {
    return false
  }
}

/** A PNG render replaces the plates: those of an earlier render with more roles, or with separation on, go. */
async function dropPlates(outDir: string, name: string, kept: string[]) {
  const stale = (await readdir(outDir)).filter((file) => file.startsWith(`${name}.plate-`) && file.endsWith('.png') && !kept.includes(file))
  await Promise.all(stale.map((file) => unlink(join(outDir, file))))
}

async function renderPageFile(file: string, flags: Record<string, string | true>, session: ReturnType<typeof lazySession>, io: CliIO) {
  const { page, draw, back, name, dir, warnings } = await loadPage(resolve(io.cwd, file), session.get, { guides: flags.grid === true })
  if (warnings) io.stderr(warnings)
  const asked = flags.svg === true || flags.png === true || flags.mp4 === true
  const png = asked ? flags.png === true && (page.output.png || { scale: 2 }) : page.output.png
  const outDir = typeof flags.out === 'string' ? resolve(io.cwd, flags.out) : join(dir, 'out')
  const { width, height } = RATIO_SIZES[page.canvas]
  await mkdir(outDir, { recursive: true })
  const write = async (path: string, content: string | Uint8Array) => {
    await writeFile(path, content)
    io.stdout(`${path}\n`)
  }
  const { svg, print, finishes, acrylics } = draw()
  const effects = effectPass(page, page.t, finishes, acrylics)
  if (asked ? flags.svg === true : page.output.svg) {
    await write(join(outDir, `${name}.svg`), svg)
    if (effects) io.stderr(`${name}.svg: effects, paper, finishes, wear, folds, film and acrylic are pixels, so the SVG is without them (acrylic is a translucent shape there); the PNG and the MP4 have them\n`)
  }
  if (png) {
    const [w, h] = [width * png.scale, height * png.scale]
    const separation = pageSeparation(page, png.scale)
    const printed = separation ? await printedPage(print, w, h, separation, await session.get(), effects, back) : { png: await (await session.get()).rasterize(print, w, h, effects, back), plates: [] }
    const plates = printed.plates.map(([role, plate]): [string, Uint8Array] => [`${name}.plate-${role}.png`, plate])
    await dropPlates(outDir, name, plates.map(([kept]) => kept))
    for (const [file, content] of [[`${name}.png`, printed.png] as const, ...plates]) await write(join(outDir, file), content)
  }
  if (asked ? flags.mp4 === true : page.output.video) {
    const path = join(outDir, `${name}.mp4`)
    const size = videoSize(width, height)
    const chromium = await session.get()
    const separation = pageSeparation(page, size.width / width)
    const frame = async (t: number) => {
      const { print, finishes, acrylics } = draw(t)
      const effects = effectPass(page, t, finishes, acrylics)
      return separation ? (await printedPage(print, size.width, size.height, separation, chromium, effects, back, false)).png : chromium.rasterize(print, size.width, size.height, effects, back)
    }
    await encodeTimeline(page.timeline, frame, path, pageMoves(page))
    io.stdout(`${path}\n`)
  }
}

export async function renderCommand(argv: string[], io: CliIO) {
  const { positional, flags } = parseArgs(argv)
  if (!positional.length) throw new Error('axis render needs at least one file')
  const session = lazySession()
  try {
    for (const file of positional) {
      if (await isPageFile(resolve(io.cwd, file))) {
        await renderPageFile(file, flags, session, io)
        continue
      }
      const loaded = await loadConfig(resolve(io.cwd, file), session.get)
      // Values the configuration could not use fall back to defaults; the agent needs to hear it.
      if (loaded.warnings) io.stderr(loaded.warnings)
      const { output } = loaded.resolved
      const asked = flags.svg === true || flags.png === true || flags.mp4 === true
      const png: ConfigOutput['png'] = asked ? (flags.png === true ? output.png || { scale: 2 } : false) : output.png
      const formats = { svg: asked ? flags.svg === true : output.svg, png, mp4: asked ? flags.mp4 === true : output.video !== null }
      const outDir = typeof flags.out === 'string' ? resolve(io.cwd, flags.out) : join(loaded.dir, 'out')
      const svg = await renderSvg(loaded.resolved, loaded.inputs)
      const written: [string, string | Uint8Array][] = []
      if (formats.svg) written.push([`${loaded.name}.svg`, svg])
      if (formats.png) {
        const { width, height } = toolSize(loaded.resolved)
        const separation = separationOptions(loaded.resolved, formats.png.scale)
        if (separation) {
          const { preview, plates } = await separatedPngs(svg, width * formats.png.scale, height * formats.png.scale, separation, await session.get())
          written.push([`${loaded.name}.png`, preview], ...plates.map(([role, png]): [string, Uint8Array] => [`${loaded.name}.plate-${role}.png`, png]))
        } else {
          written.push([`${loaded.name}.png`, await (await session.get()).rasterize(svg, width * formats.png.scale, height * formats.png.scale)])
        }
      }
      await mkdir(outDir, { recursive: true })
      if (formats.png) await dropPlates(outDir, loaded.name, written.map(([kept]) => kept))
      for (const [name, content] of written) {
        await writeFile(join(outDir, name), content)
        io.stdout(`${join(outDir, name)}\n`)
      }
      if (formats.mp4) {
        const path = join(outDir, `${loaded.name}.mp4`)
        await renderVideo(loaded.resolved, loaded.inputs, await session.get(), path)
        io.stdout(`${path}\n`)
      }
    }
  } finally {
    await session.close()
  }
  return 0
}
