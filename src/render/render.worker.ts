/// <reference lib="webworker" />
import type { ToolAssetLoader } from '../tools/types'
import { decodeImageFile } from './decodeImageFile'
import { prepareAndList, receiveImage, runTool, separatePreview } from './executor'
import type { FromWorker, RenderTask, ToWorker } from './protocol'

/**
 * Render worker: runs tools off the main thread. Holds its own fonts, sample images, uploads
 * and mask cache; the page sends uploads here as pixels. One task at a time (the pool never
 * sends a second before the first replies), so caches are warm and order is simple.
 */

declare const self: DedicatedWorkerGlobalScope

const loadAsset: ToolAssetLoader = async (path) => {
  const response = await fetch(new URL(`${import.meta.env.BASE_URL}${path}`, self.location.href))
  if (!response.ok) throw new Error(`Unable to load ${path}: ${response.status}`)
  return response.arrayBuffer()
}

async function perform(task: RenderTask): Promise<{ value: unknown; transfer?: Transferable[] }> {
  switch (task.type) {
    case 'prepare':
      return { value: await prepareAndList(task.toolId, loadAsset) }
    case 'run':
      return { value: await runTool(task.toolId, task.request, loadAsset) }
    case 'decode': {
      const image = await decodeImageFile(task.file, task.label)
      receiveImage(image)
      // A copy goes back: this worker keeps its own pixels for the runs that follow.
      return { value: image }
    }
    case 'separate': {
      const value = separatePreview(task.raster, task.options, task.plates)
      return { value, transfer: [value.preview.data.buffer, ...value.plates.map((plate) => plate.raster.data.buffer)] }
    }
  }
}

self.onmessage = (event: MessageEvent<ToWorker>) => {
  const message = event.data
  if (message.id === undefined) {
    receiveImage(message.image)
    return
  }
  // Exactly one reply per task: a result that cannot be posted (not cloneable, a buffer moved twice) is answered as
  // an error, so the page's slot never waits for a reply that will not come.
  perform(message.task)
    .then(({ value, transfer }) => self.postMessage({ id: message.id, ok: true, value } satisfies FromWorker, transfer ?? []))
    .catch((error: unknown) => self.postMessage({ id: message.id, ok: false, error: error instanceof Error ? error.message : String(error) } satisfies FromWorker))
}
