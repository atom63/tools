import type { ParameterDefinition, ParameterValue } from '../engine/parameterSchema'
import { migrateRetiredConfig } from '../tools/retired'
import { SAMPLE_IMAGES } from '../tools/image/store'
import { defaultRatio, RATIO_SIZES, ratioForSize, toolRatios } from '../tools/ratios'
import { defaultToolInputs, defaultToolParameters } from '../tools/request'
import { normalizeSeed } from '../tools/seed'
import { CAMERA_TRACK, EASES, emptyTimeline, SEED_TRACK, snapTime, type Ease, type Keyframe, type Timeline } from '../tools/timeline'
import type { ToolDefinition } from '../tools/types'
import { CONFIG_FORMAT, DEFAULT_OUTPUT, type ConfigIssue, type ConfigOutput, type ImageRef, type ResolvedConfig } from './types'
import { readSeparation } from '../separation/settings'

const KEYS = new Set(['format', 'tool', 'preset', 'seed', 't', 'inputs', 'parameters', 'timeline', 'canvas', 'output'])
const SAMPLE_IDS = new Set(SAMPLE_IMAGES.map((sample) => sample.key.replace(/^sample:/, '')))

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The source an image key names (a preset's or a tool's default). */
export function refFromKey(key: string): ImageRef {
  return key.startsWith('upload:') ? { upload: key } : { sample: key.replace(/^sample:/, '') }
}

function readRef(value: unknown): ImageRef | undefined {
  if (!isRecord(value)) return undefined
  const keys = Object.keys(value)
  const text = (key: string) => typeof value[key] === 'string' && (value[key] as string).length > 0
  if (keys.length === 1 && text('file')) return { file: value.file as string }
  if (keys.length === 1 && text('sample') && SAMPLE_IDS.has(value.sample as string)) return { sample: value.sample as string }
  if (keys.length === 1 && text('from')) return { from: value.from as string }
  if (text('upload') && (value.upload as string).startsWith('upload:') && keys.every((key) => key === 'upload' || (key === 'file' && text('file')))) {
    return text('file') ? { upload: value.upload as string, file: value.file as string } : { upload: value.upload as string }
  }
  return undefined
}

/** A select's value under its current name (`formerOptions`); anything else as it is. */
function currentValue(definition: ParameterDefinition | undefined, value: unknown): unknown {
  if (definition?.kind !== 'select' || typeof value !== 'string' || !definition.formerOptions) return value
  return Object.hasOwn(definition.formerOptions, value) ? definition.formerOptions[value] : value
}

function validValue(definition: ParameterDefinition, value: unknown): value is ParameterValue {
  if (definition.kind === 'range') return typeof value === 'number' && Number.isFinite(value) && value >= definition.min && value <= definition.max
  if (definition.kind === 'select') return typeof value === 'string' && definition.options.includes(value)
  return typeof value === 'boolean'
}

function readTimeline(tool: ToolDefinition, raw: unknown, issues: ConfigIssue[]): Timeline {
  if (raw === undefined) return emptyTimeline()
  if (!isRecord(raw) || typeof raw.seconds !== 'number' || raw.seconds <= 0 || typeof raw.fps !== 'number' || raw.fps <= 0 || !Array.isArray(raw.tracks)) {
    issues.push({ level: 'warning', path: 'timeline', message: 'needs seconds > 0, fps > 0 and a tracks list; ignored' })
    return emptyTimeline()
  }
  const targets = new Set([SEED_TRACK, CAMERA_TRACK, ...tool.parameters.map((parameter) => parameter.id)])
  const timeline: Timeline = { seconds: raw.seconds, fps: raw.fps, tracks: [] }
  raw.tracks.forEach((track, index) => {
    const ok = isRecord(track) && typeof track.target === 'string' && targets.has(track.target) && Array.isArray(track.keys)
    if (!ok) {
      issues.push({ level: 'warning', path: `timeline.tracks.${index}`, message: 'not a track of this tool; dropped' })
      return
    }
    const keys = readKeys(tool, timeline, track.target as string, track.keys as unknown[], `timeline.tracks.${index}`, issues)
    if (keys.length === 0) {
      issues.push({ level: 'warning', path: `timeline.tracks.${index}`, message: 'has no valid keys; dropped' })
      return
    }
    timeline.tracks.push({ target: track.target as string, keys, ...(track.muted === true ? { muted: true } : {}) })
  })
  return timeline
}

const EASE_NAMES = new Set<string>(EASES.map((ease) => ease.value))

/**
 * A track's keys, held to what the studio itself writes: a loop position in [0, 1) on a whole frame, a value the
 * target accepts (a valid parameter value, a seed, a camera string) and a known ease. Two keys never share a frame;
 * of two that do, the later one in the file stays.
 */
function readKeys(tool: ToolDefinition, timeline: Timeline, target: string, raw: unknown[], path: string, issues: ConfigIssue[]): Keyframe[] {
  const definition = tool.parameters.find((parameter) => parameter.id === target)
  const byFrame = new Map<number, Keyframe>()
  raw.forEach((key, index) => {
    const at = `${path}.keys.${index}`
    if (!isRecord(key) || typeof key.t !== 'number' || !(key.t >= 0 && key.t < 1)) {
      issues.push({ level: 'warning', path: at, message: 'needs a loop position t from 0 to below 1; dropped' })
      return
    }
    let value: ParameterValue
    if (target === SEED_TRACK) {
      if (typeof key.value !== 'number' || !Number.isFinite(key.value)) {
        issues.push({ level: 'warning', path: `${at}.value`, message: 'a seed key needs a number; dropped' })
        return
      }
      value = normalizeSeed(key.value)
    } else if (target === CAMERA_TRACK) {
      if (typeof key.value !== 'string') {
        issues.push({ level: 'warning', path: `${at}.value`, message: 'a camera key needs a "zoom|cx|cy" string; dropped' })
        return
      }
      value = key.value
    } else if (definition && validValue(definition, currentValue(definition, key.value))) {
      value = currentValue(definition, key.value) as ParameterValue
    } else {
      issues.push({ level: 'warning', path: `${at}.value`, message: `${JSON.stringify(key.value)} is not a valid value for ${target}; dropped` })
      return
    }
    let ease: Ease = 'smooth'
    if (typeof key.ease === 'string' && EASE_NAMES.has(key.ease)) ease = key.ease as Ease
    else if (key.ease !== undefined) issues.push({ level: 'warning', path: `${at}.ease`, message: `not one of ${[...EASE_NAMES].join(', ')}; smooth is used` })
    const t = snapTime(timeline, key.t)
    if (byFrame.has(t)) issues.push({ level: 'warning', path: at, message: 'shares a frame with an earlier key; the earlier one is dropped' })
    byFrame.set(t, { t, value, ease })
  })
  return [...byFrame.values()].sort((a, b) => a.t - b.t)
}

export function readOutput(raw: unknown, issues: ConfigIssue[]): ConfigOutput {
  const output = { ...DEFAULT_OUTPUT }
  if (raw === undefined) return output
  if (!isRecord(raw)) {
    issues.push({ level: 'warning', path: 'output', message: 'not an object; ignored' })
    return output
  }
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'png' && (value === false || (isRecord(value) && [1, 2, 4].includes(value.scale as number)))) output.png = value === false ? false : { scale: value.scale as 1 | 2 | 4 }
    else if (key === 'svg' && typeof value === 'boolean') output.svg = value
    else if (key === 'separation') output.separation = readSeparation(value, issues)
    else if (key === 'video' && (value === null || (isRecord(value) && value.format === 'mp4'))) output.video = value === null ? null : { format: 'mp4' }
    else issues.push({ level: 'warning', path: `output.${key}`, message: 'not understood; ignored' })
  }
  return output
}

/**
 * Reads a configuration: errors (wrong format, unknown tool or preset, another canvas) stop it;
 * anything else it does not understand is a warning and falls back to the preset or the default.
 */
export function resolveConfig(given: unknown, tools: ToolDefinition[]): ResolvedConfig | { issues: ConfigIssue[] } {
  if (!isRecord(given)) return { issues: [{ level: 'error', path: '', message: 'a configuration is a JSON object' }] }
  const issues: ConfigIssue[] = []
  const migrated = migrateRetiredConfig(given)
  const raw = migrated.raw
  if (migrated.from) {
    issues.push({ level: 'warning', path: 'tool', message: `${migrated.from} was folded into ${raw.tool} (preset ${raw.preset}); read as that` })
  }
  if (raw.format !== CONFIG_FORMAT) issues.push({ level: 'error', path: 'format', message: `must be "${CONFIG_FORMAT}"` })
  const tool = tools.find((item) => item.id === raw.tool)
  if (!tool) {
    issues.push({ level: 'error', path: 'tool', message: `unknown tool ${JSON.stringify(raw.tool)}; see \`axis tools\`` })
    return { issues }
  }
  const preset = raw.preset === undefined ? undefined : tool.presets.find((item) => item.id === raw.preset)
  if (raw.preset !== undefined && !preset) issues.push({ level: 'error', path: 'preset', message: `unknown preset ${JSON.stringify(raw.preset)} for ${tool.id}` })
  const offered = toolRatios(tool)
  const asked = raw.canvas === undefined ? defaultRatio(tool) : ratioForSize(raw.canvas)
  const ratio = asked && offered.includes(asked) ? asked : undefined
  if (!ratio) {
    const sizes = offered.map((r) => `${RATIO_SIZES[r].width}×${RATIO_SIZES[r].height} (${r})`).join(', ')
    issues.push({ level: 'error', path: 'canvas', message: `${tool.id} draws at ${sizes}; got ${JSON.stringify(raw.canvas)}` })
  }
  if (!ratio || issues.some((issue) => issue.level === 'error')) return { issues }

  for (const key of Object.keys(raw)) if (!KEYS.has(key)) issues.push({ level: 'warning', path: key, message: 'unknown key; ignored' })

  // Inputs: defaults, then the preset's, then the file's.
  const imageIds = new Set(tool.inputs.filter((input) => input.kind === 'image').map((input) => input.id))
  const texts: Record<string, string> = {}
  const images: Record<string, ImageRef> = {}
  for (const [id, value] of Object.entries({ ...defaultToolInputs(tool), ...preset?.inputs })) {
    if (imageIds.has(id)) images[id] = refFromKey(value)
    else texts[id] = value
  }
  if (raw.inputs !== undefined && !isRecord(raw.inputs)) issues.push({ level: 'warning', path: 'inputs', message: 'not an object; ignored' })
  for (const [id, value] of Object.entries(isRecord(raw.inputs) ? raw.inputs : {})) {
    if (imageIds.has(id)) {
      const ref = readRef(value)
      if (ref) images[id] = ref
      else issues.push({ level: 'warning', path: `inputs.${id}`, message: 'needs { "file" }, { "sample" } (a known sample) or { "from" }; the default stays' })
    } else if (id in texts) {
      if (typeof value === 'string') texts[id] = value
      else issues.push({ level: 'warning', path: `inputs.${id}`, message: 'needs a string; the default stays' })
    } else {
      issues.push({ level: 'warning', path: `inputs.${id}`, message: `not an input of ${tool.id}; ignored` })
    }
  }

  const parameters: Record<string, ParameterValue> = { ...defaultToolParameters(tool), ...preset?.parameters }
  if (raw.parameters !== undefined && !isRecord(raw.parameters)) issues.push({ level: 'warning', path: 'parameters', message: 'not an object; ignored' })
  for (const [id, given] of Object.entries(isRecord(raw.parameters) ? raw.parameters : {})) {
    const definition = tool.parameters.find((parameter) => parameter.id === id)
    const value = currentValue(definition, given)
    if (!definition) issues.push({ level: 'warning', path: `parameters.${id}`, message: `not a parameter of ${tool.id}; ignored` })
    else if (!validValue(definition, value)) issues.push({ level: 'warning', path: `parameters.${id}`, message: `${JSON.stringify(given)} is not a valid value; see \`axis describe ${tool.id}\`` })
    else parameters[id] = value
  }

  let seed = 1
  if (typeof raw.seed === 'number' && Number.isFinite(raw.seed)) {
    seed = normalizeSeed(raw.seed)
    if (seed !== raw.seed) issues.push({ level: 'warning', path: 'seed', message: `seeds are whole numbers from 1 to 2147483647; ${seed} is used` })
  }
  else if (raw.seed !== undefined) issues.push({ level: 'warning', path: 'seed', message: 'needs a number; 1 is used' })
  let t = 0
  if (typeof raw.t === 'number' && raw.t >= 0 && raw.t < 1) t = raw.t
  else if (raw.t !== undefined) issues.push({ level: 'warning', path: 't', message: 'needs a loop position from 0 to below 1; 0 is used' })

  return {
    tool,
    ...(preset ? { preset: preset.id } : {}),
    seed,
    t,
    texts,
    images,
    parameters,
    timeline: readTimeline(tool, raw.timeline, issues),
    ratio,
    output: readOutput(raw.output, issues),
    issues,
  }
}
