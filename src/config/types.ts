import type { ParameterValue } from '../engine/parameterSchema'
import type { RatioId } from '../tools/ratios'
import type { Timeline } from '../tools/timeline'
import type { ToolDefinition } from '../tools/types'
import type { SeparationConfig, SeparationSettings } from '../separation/settings'

/**
 * Where an image input's picture comes from. `file` is a path relative to the configuration;
 * `from` is another configuration whose rendered picture is the input; `upload` is a photo held
 * by one browser (its image key), with the file name it had.
 */
export type ImageRef = { file: string } | { sample: string } | { from: string } | { upload: string; file?: string }

export interface ConfigOutput {
  png: { scale: 1 | 2 | 4 } | false
  svg: boolean
  video: { format: 'mp4' } | null
  /** Spot-colour separation; null = off. */
  separation: SeparationSettings | null
}

/** A configuration file (`*.axis.json`): one procedure with its values, stored sparse. */
export interface AxisConfig {
  format: 'axis/1'
  tool: string
  preset?: string
  seed?: number
  /** Where in the loop a still is taken when the timeline has tracks: 0 (start) to 1 (exclusive), as the studio's playhead. */
  t?: number
  inputs?: Record<string, string | ImageRef>
  parameters?: Record<string, ParameterValue>
  timeline?: Timeline
  /** One of the procedure's ratio sizes (`axis describe … ratios`); absent = its default. */
  canvas?: { width: number; height: number }
  output?: Partial<Omit<ConfigOutput, 'separation'>> & { separation?: SeparationConfig | null }
}

export interface ConfigIssue {
  level: 'error' | 'warning'
  /** Where in the file, e.g. `parameters.levels`. */
  path: string
  message: string
}

/** A configuration with every value filled in, ready to render. */
export interface ResolvedConfig {
  tool: ToolDefinition
  preset?: string
  seed: number
  t: number
  /** Every input value that is not a picture (text inputs and the image inputs' mask and crop keys). */
  texts: Record<string, string>
  /** One source per image input. */
  images: Record<string, ImageRef>
  parameters: Record<string, ParameterValue>
  timeline: Timeline
  /** The canvas ratio: the file's `canvas`, or the procedure's default when it has none. */
  ratio: RatioId
  output: ConfigOutput
  issues: ConfigIssue[]
}

export const CONFIG_FORMAT = 'axis/1'

export const DEFAULT_OUTPUT: ConfigOutput = { png: { scale: 2 }, svg: false, video: null, separation: null }
