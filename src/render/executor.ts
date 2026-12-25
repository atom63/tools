import { findTool } from '../tools'
import { listToolImages, loadSampleInputs, registerToolImage, toolImageInfo, type ToolImage, type ToolImageInfo } from '../tools/image/store'
import { withMissing } from '../tools/missing'
import type { ToolAssetLoader, ToolOutput, ToolRunRequest } from '../tools/types'
import { separate, type PlateRole, type Raster, type SeparationOptions } from '../separation/separate'

/**
 * The work a renderer does, the same in the render worker and in the main-thread fallback.
 * Everything here is the plain tool code the Node verifiers run, so a worker's SVG is
 * byte-for-byte the SVG `tool.run` returns anywhere else.
 */

/** A full image as it travels between threads: the analysis downscale is rebuilt on arrival. */
export type ImageTransfer = Omit<ToolImage, 'analysis'>

const prepared = new Map<string, Promise<void>>()

function requireTool(toolId: string) {
  const tool = findTool(toolId)
  if (!tool) throw new Error(`Unknown tool ${toolId}`)
  return tool
}

/** Loads a tool's assets once per thread. A failed load is retried on the next call. */
export function prepareTool(toolId: string, loadAsset: ToolAssetLoader) {
  const tool = requireTool(toolId)
  let pending = prepared.get(tool.id)
  if (!pending) {
    pending = Promise.resolve(tool.prepare?.(loadAsset)).catch((error: unknown) => {
      prepared.delete(tool.id)
      throw error
    })
    prepared.set(tool.id, pending)
  }
  return pending
}

/** Prepares the tool and returns what the UI shows about the images it loaded (the samples). */
export async function prepareAndList(toolId: string, loadAsset: ToolAssetLoader): Promise<ToolImageInfo[]> {
  await prepareTool(toolId, loadAsset)
  return listToolImages()
    .filter((image) => image.key.startsWith('sample:'))
    .map(toolImageInfo)
}

/**
 * Runs a tool. Assets that only some settings need (the serif faces) are awaited first, so a
 * renderer never draws with a stand-in face: the first picture is already the right one.
 */
export async function runTool(toolId: string, request: ToolRunRequest, loadAsset: ToolAssetLoader): Promise<ToolOutput> {
  const tool = requireTool(toolId)
  await prepareTool(toolId, loadAsset)
  await Promise.all([tool.prepareFor?.(request.parameters, loadAsset, request.inputs), loadSampleInputs(request.inputs, loadAsset)])
  const words = tool.inputs.flatMap(({ id, kind }) => (kind === 'text' ? [request.inputs[id] ?? ''] : []))
  const { value, missing } = withMissing(words, () => tool.run(request))
  return missing.length ? { ...value, missing } : value
}

/** Spot separation off the page's thread: the preview, and the plates when asked (an export). */
export function separatePreview(raster: Raster, options: SeparationOptions, plates = false): { preview: Raster; plates: { role: PlateRole; raster: Raster }[] } {
  const result = separate(raster, options)
  return { preview: result.preview, plates: plates ? result.plates : [] }
}

export function receiveImage(image: ImageTransfer) {
  registerToolImage(image)
}
