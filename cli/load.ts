import { basename, dirname, resolve } from 'node:path'
import type { ConfigIssue, ResolvedConfig } from '../src/config/types'
import { loadSampleInputs } from '../src/tools/image/store'
import { RATIO_SIZES } from '../src/tools/ratios'
import { buildToolRequest } from '../src/tools/request'
import { applyCamera } from '../src/tools/camera'
import { evaluateTimeline } from '../src/tools/timeline'
import type { ToolInputValues } from '../src/tools/types'
import { readToolAsset } from '../scripts/toolAssets'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import type { RenderSession } from './browser'
import { resolveConfig } from '../src/config/resolve'
import { readPhoto } from '../src/page/photos'
import { tools } from '../src/tools'

export interface LoadedConfig {
  resolved: ResolvedConfig
  /** The tool's own input map: texts plus an image key per image input. */
  inputs: ToolInputValues
  /** The file name without `.axis.json`, used for outputs. */
  name: string
  /** The configuration's folder; paths inside it resolve from here. */
  dir: string
  /** Warnings of this configuration and the ones it takes pictures `from`, one line each. */
  warnings: string
}

export function formatIssues(file: string, issues: ConfigIssue[]) {
  return issues.map((issue) => `${file}: ${issue.level} ${issue.path || '(file)'}: ${issue.message}\n`).join('')
}

/** Reads and resolves a configuration file; throws with its errors. */
export async function readConfig(path: string): Promise<ResolvedConfig> {
  let raw: unknown
  try {
    raw = JSON.parse(await readFile(path, 'utf8'))
  } catch (error) {
    throw new Error(`${path}: ${error instanceof SyntaxError ? `not valid JSON (${error.message})` : 'cannot be read'}`, { cause: error })
  }
  const result = resolveConfig(raw, tools)
  if (!('tool' in result)) throw new Error(formatIssues(path, result.issues).trimEnd())
  return result
}

export function configName(path: string) {
  return basename(path).replace(/\.axis\.json$|\.json$/, '')
}

const IMAGE_TYPES: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif' }

/** The canvas size a configuration draws at. */
export function toolSize(resolved: ResolvedConfig) {
  return RATIO_SIZES[resolved.ratio]
}

/**
 * Reads a configuration and turns its picture sources into image keys this thread holds: samples
 * load from the repository, files decode in the session's Chromium, and `from` renders the other
 * configuration first. `chain` holds the configurations above this one, to stop cycles.
 */
export async function loadConfig(path: string, session?: () => Promise<RenderSession>, chain: string[] = []): Promise<LoadedConfig> {
  const absolute = resolve(path)
  const name = configName(absolute)
  if (chain.includes(absolute)) throw new Error(`from: cycle ${[...chain, absolute].map((item) => basename(item)).join(' → ')}`)
  const resolved = await readConfig(absolute)
  const { inputs, warnings } = await loadPictures(resolved, absolute, session, chain)
  await resolved.tool.prepare?.(readToolAsset)
  return { resolved, inputs, name, dir: dirname(absolute), warnings: formatIssues(basename(absolute), resolved.issues) + warnings }
}

/**
 * The input map of a configuration read from the file `absolute`, its pictures loaded; `warnings` are those of
 * the configurations it takes pictures `from`. `at` goes before the input's name in errors (a page's element);
 * `carried` are the photos the file has in itself, by name.
 */
export async function loadPictures(resolved: ResolvedConfig, absolute: string, session: (() => Promise<RenderSession>) | undefined, chain: string[] = [], at = '', carried: Record<string, string> = {}): Promise<{ inputs: ToolInputValues; warnings: string }> {
  const dir = dirname(absolute)
  const inputs: ToolInputValues = { ...resolved.texts }
  let warnings = ''
  const needSession = () => {
    if (!session) throw new Error(`${basename(absolute)}: photos and chained configurations need a render session`)
    return session()
  }
  for (const [id, ref] of Object.entries(resolved.images)) {
    if ('sample' in ref) {
      inputs[id] = `sample:${ref.sample}`
    } else if ('from' in ref) {
      const upstream = await loadConfig(resolve(dir, ref.from), session, [...chain, absolute])
      warnings += upstream.warnings
      const { width, height } = toolSize(upstream.resolved)
      const png = await (await needSession()).rasterize(await renderSvg(upstream.resolved, upstream.inputs), width, height)
      inputs[id] = (await (await needSession()).decodePhoto(png, `${upstream.name}.png`, 'image/png')).key
    } else if (ref.file && readPhoto(carried[ref.file])) {
      const { type, base64 } = readPhoto(carried[ref.file])!
      inputs[id] = (await (await needSession()).decodePhoto(new Uint8Array(Buffer.from(base64, 'base64')), basename(ref.file), type)).key
    } else if ('upload' in ref && !ref.file) {
      throw new Error(`${basename(absolute)}: ${at}inputs.${id}: a browser upload; give the photo as { "file": … } instead`)
    } else {
      // A browser's export names its upload by file name: the photo is looked for beside the configuration.
      const file = resolve(dir, ref.file!)
      const type = IMAGE_TYPES[extname(file).toLowerCase()]
      if (!type) throw new Error(`${basename(absolute)}: ${at}inputs.${id}: ${ref.file} is not a JPEG, PNG, WebP or GIF image`)
      const bytes = await readFile(file).catch(() => {
        throw new Error(`${basename(absolute)}: ${at}inputs.${id}: ${ref.file} not found (looked in ${dir})`)
      })
      inputs[id] = (await (await needSession()).decodePhoto(new Uint8Array(bytes), basename(file), type)).key
    }
  }
  await loadSampleInputs(inputs, readToolAsset)
  return { inputs, warnings }
}

/** The picture at time `t` (the configuration's own `t` by default), as the browser's still export draws it. */
export async function renderSvg(resolved: ResolvedConfig, inputs: ToolInputValues, t = resolved.t): Promise<string> {
  const { tool } = resolved
  const frame = evaluateTimeline(tool, resolved.timeline, { seed: resolved.seed, parameters: resolved.parameters }, t)
  await tool.prepareFor?.(frame.parameters, readToolAsset, inputs)
  const output = tool.run(buildToolRequest(tool, { seed: frame.seed, seedBlend: frame.seedBlend, inputs, parameters: frame.parameters, premap: resolved.output.separation !== null, ratio: resolved.ratio }))
  return applyCamera(output.svg, frame.camera)
}
