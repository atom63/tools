import { resolveConfig } from '../config/resolve'
import type { AxisConfig, ImageRef } from '../config/types'
import { svgToPngBlob } from '../engine/rasterize'
import { holdUpload } from '../lib/keptUploads'
import { sanitizeVersion, type Version } from '../lib/versions'
import { renderOutput } from '../render/outputs'
import { renderPool } from '../render/pool'
import { tools } from '../tools'
import { applyCamera } from '../tools/camera'
import { registerToolImageInfo, toolImageInfo } from '../tools/image/store'
import type { RatioId } from '../tools/ratios'
import { buildToolRequest } from '../tools/request'
import { evaluateTimeline } from '../tools/timeline'
import type { ToolCanvas, ToolDefinition, ToolInputValues } from '../tools/types'
import { besideConfig, configName, onWorkspaceChange, readConfig, readFile, workspaceEnabled } from './api'

/*
 * Opens a configuration from the workspace folder the way `cli/load.ts` does: samples by key,
 * `file` photos decoded from the folder, `from` inputs rendered from the other configuration.
 */

export interface OpenedConfig {
  path: string
  tool: ToolDefinition
  version: Version
  /** The file as it was read, and the modified time it was read at. */
  text: string
  mtime: string
  config: AxisConfig
  /** Per image input, the source the file names (kept as is, even when it could not load). */
  refs: Record<string, ImageRef>
  /** Per image input, the image key on stage. */
  keys: Record<string, string>
  /** Every configuration this one renders from, transitively (folder paths). */
  deps: string[]
  /** The file's warnings, one line each. */
  issues: string[]
  /** Photos the file names that are not in the folder (folder paths); their inputs show the sample. */
  missing: string[]
  /** The canvas ratio the file names (the procedure's default when it names none). */
  ratio: RatioId
}

/** Decoded photos by folder path; dropped when the file changes. */
const decoded = new Map<string, Promise<string>>()
if (workspaceEnabled) onWorkspaceChange(({ path }) => decoded.delete(path))

async function decode(file: File): Promise<string> {
  const image = await renderPool().decode(file)
  registerToolImageInfo(toolImageInfo(image))
  return image.key
}

/** Decodes a photo of the folder and gives its key on stage. */
export function decodePhoto(path: string): Promise<string> {
  let pending = decoded.get(path)
  if (!pending) {
    pending = readFile(path).then(async (file) => {
      const key = await decode(file)
      // Undo can ask for it after the file in the folder became another one.
      holdUpload(key, file)
      return key
    })
    pending.catch(() => decoded.delete(path))
    decoded.set(path, pending)
  }
  return pending
}

/** The opened configuration's still, as `axis render` draws it; `canvas` draws it smaller (thumbnails). */
export async function renderStill(opened: OpenedConfig, options: { canvas?: ToolCanvas; lane?: 0 | 2; signal?: AbortSignal } = {}) {
  const { tool, version, config } = opened
  const frame = evaluateTimeline(tool, version.timeline, { seed: version.seed, parameters: version.parameters }, config.t ?? 0)
  const request = buildToolRequest(tool, { seed: frame.seed, seedBlend: frame.seedBlend, inputs: version.inputs, parameters: frame.parameters, ...(options.canvas ? { canvas: options.canvas } : { ratio: opened.ratio }) })
  const output = await renderOutput(tool.id, request, { lane: options.lane ?? 0, signal: options.signal })
  return { svg: applyCamera(output.svg, frame.camera), width: output.width, height: output.height }
}

/** Another configuration's still as an image input: its key on stage, and every configuration it depends on (itself first). */
export async function renderUpstream(path: string, chain: string[]): Promise<{ key: string; deps: string[] }> {
  const upstream = await openWorkspaceConfig(path, chain)
  const still = await renderStill(upstream)
  const png = await svgToPngBlob(still.svg, still.width, still.height)
  const key = await decode(new File([png], `${configName(path)}.png`, { type: 'image/png' }))
  return { key, deps: [path, ...upstream.deps] }
}

/** Every configuration `path` renders from, transitively, read from the files alone (nothing is drawn). */
export async function fromPaths(path: string, seen: Set<string> = new Set()): Promise<Set<string>> {
  let raw: unknown
  try {
    raw = JSON.parse((await readConfig(path)).text)
  } catch {
    return seen
  }
  const inputs = typeof raw === 'object' && raw !== null ? (raw as { inputs?: unknown }).inputs : undefined
  for (const value of Object.values(typeof inputs === 'object' && inputs !== null ? inputs : {})) {
    const from = typeof value === 'object' && value !== null ? (value as { from?: unknown }).from : undefined
    if (typeof from !== 'string') continue
    const upstream = besideConfig(path, from)
    if (seen.has(upstream)) continue
    seen.add(upstream)
    await fromPaths(upstream, seen)
  }
  return seen
}

/** Reads, resolves and loads the configuration at `path` (a folder path); throws when it does not resolve. */
export async function openWorkspaceConfig(path: string, chain: string[] = []): Promise<OpenedConfig> {
  if (chain.includes(path)) throw new Error(`from: cycle ${[...chain, path].join(' → ')}`)
  const { text, mtime } = await readConfig(path)
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (error) {
    throw new Error(`not valid JSON (${(error as Error).message})`, { cause: error })
  }
  const resolved = resolveConfig(raw, tools)
  if (!('tool' in resolved)) throw new Error(resolved.issues.filter((issue) => issue.level === 'error').map((issue) => `${issue.path || '(file)'}: ${issue.message}`).join('; '))
  const { tool } = resolved
  const inputs: ToolInputValues = { ...resolved.texts }
  const keys: Record<string, string> = {}
  const deps: string[] = []
  const missing: string[] = []
  for (const input of tool.inputs) {
    if (input.kind !== 'image') continue
    const ref = resolved.images[input.id]
    let key = input.defaultValue
    if ('sample' in ref) key = `sample:${ref.sample}`
    else if ('from' in ref) {
      const upstream = await renderUpstream(besideConfig(path, ref.from), [...chain, path])
      deps.push(...upstream.deps)
      key = upstream.key
    } else if (ref.file) {
      const photoPath = besideConfig(path, ref.file)
      try {
        key = await decodePhoto(photoPath)
      } catch {
        missing.push(photoPath)
      }
    } else missing.push('upload' in ref ? ref.upload : '')
    keys[input.id] = key
    inputs[input.id] = key
  }
  const version = sanitizeVersion(tool, { inputs, parameters: resolved.parameters, seed: resolved.seed, timeline: resolved.timeline })
  if (!version) throw new Error('cannot be read as a picture')
  return {
    path,
    tool,
    version,
    text,
    mtime,
    config: raw as AxisConfig,
    refs: resolved.images,
    keys,
    deps: [...new Set(deps)],
    issues: resolved.issues.map((issue) => `${issue.path || '(file)'}: ${issue.message}`),
    missing,
    ratio: resolved.ratio,
  }
}
