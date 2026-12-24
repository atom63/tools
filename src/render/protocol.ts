import type { ToolImageInfo } from '../tools/image/store'
import type { ToolOutput, ToolRunRequest } from '../tools/types'
import type { ImageTransfer } from './executor'
import type { PlateRole, Raster, SeparationOptions } from '../separation/separate'

/** Messages from the page to a render worker. Every one but `image` gets exactly one reply. */
export type RenderTask =
  | { type: 'prepare'; toolId: string }
  | { type: 'run'; toolId: string; request: ToolRunRequest }
  | { type: 'decode'; file: Blob; label: string }
  | { type: 'separate'; raster: Raster; options: SeparationOptions; plates?: boolean }

export interface RenderTaskResult {
  prepare: ToolImageInfo[]
  run: ToolOutput
  decode: ImageTransfer
  separate: { preview: Raster; plates: { role: PlateRole; raster: Raster }[] }
}

export type ToWorker = { id: number; task: RenderTask } | { id?: undefined; image: ImageTransfer }

export type FromWorker = { id: number; ok: true; value: unknown } | { id: number; ok: false; error: string }
