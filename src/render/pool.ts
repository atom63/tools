import { fetchToolAsset } from '../tools/assets'
import { decodeUpload } from '../lib/imageUpload'
import { decodeImageFile, offscreenDecodeSupported } from './decodeImageFile'
import { prepareAndList, receiveImage, runTool, separatePreview, type ImageTransfer } from './executor'
import type { FromWorker, RenderTask, RenderTaskResult, ToWorker } from './protocol'

/**
 * A small pool of render workers. Lane 0 is the picture on the stage: it always runs on the
 * first worker, whose caches (subject masks, faces) stay warm for the next slider step. Lanes
 * 1 (playback and loop export) and 2 (grids, index previews) spread over every worker, and the
 * extra workers start only when such work arrives, so a session that never plays or browses
 * seeds pays for one worker.
 *
 * Without module workers (or if the first worker fails to start) the pool falls back to one
 * inline slot that runs the same executor on the main thread, so every caller keeps working.
 */

export type RenderLane = 0 | 1 | 2

export interface RenderOptions {
  lane: RenderLane
  /** Drops the task while it waits in the queue. A task already running finishes; its result is cached. */
  signal?: AbortSignal
}

export interface RenderTicket<T> {
  promise: Promise<T>
  /** Moves a queued task to a more urgent lane; its first caller's signal then no longer drops it. */
  promote: (lane: RenderLane) => void
}

interface Job {
  task: RenderTask
  lane: RenderLane
  order: number
  signal?: AbortSignal
  resolve: (value: unknown) => void
  reject: (error: unknown) => void
}

interface Slot {
  busy: boolean
  run: (job: Job) => void
  send: (image: ImageTransfer) => void
  /** Stops the slot and returns the task it was running, if any. */
  terminate: () => Job | undefined
}

const MAX_WORKERS = 3

export function abortError() {
  return new DOMException('Render cancelled', 'AbortError')
}

export function isAbort(error: unknown) {
  return error instanceof DOMException && error.name === 'AbortError'
}

async function performInline(task: RenderTask): Promise<unknown> {
  // Let the page paint the state that asked for this before the main thread is busy.
  await new Promise((resolve) => setTimeout(resolve, 0))
  switch (task.type) {
    case 'prepare':
      return prepareAndList(task.toolId, fetchToolAsset)
    case 'run':
      return runTool(task.toolId, task.request, fetchToolAsset)
    case 'decode': {
      const image = offscreenDecodeSupported() ? await decodeImageFile(task.file, task.label) : await decodeUpload(new File([task.file], task.label, { type: task.file.type }))
      receiveImage(image)
      return image
    }
    case 'separate':
      return separatePreview(task.raster, task.options, task.plates)
  }
}

export class RenderPool {
  readonly maxSize: number
  private slots: Slot[] = []
  private queue: Job[] = []
  private order = 0
  private inline = false
  /** Every upload decoded, newest first: a worker that starts later gets them all, as the running ones have them. */
  private uploads: ImageTransfer[] = []

  constructor(options: { workers?: number; inline?: boolean } = {}) {
    const cores = typeof navigator === 'undefined' ? 2 : navigator.hardwareConcurrency || 2
    this.maxSize = Math.max(1, Math.min(MAX_WORKERS, options.workers ?? cores - 1))
    this.inline = options.inline ?? typeof Worker === 'undefined'
  }

  /** How many tasks can run at once right now (the grids size their batches by it). */
  get parallelism() {
    return this.inline ? 1 : this.maxSize
  }

  /** Previews wait for a worker. */
  get previewsWait() {
    return this.queue.some((job) => job.lane === 2)
  }

  get usesWorkers() {
    return !this.inline
  }

  schedule<K extends RenderTask['type']>(task: Extract<RenderTask, { type: K }>, options: RenderOptions): RenderTicket<RenderTaskResult[K]> {
    let job!: Job
    const promise = new Promise<RenderTaskResult[K]>((resolve, reject) => {
      job = { task, lane: options.lane, order: this.order++, signal: options.signal, resolve: resolve as (value: unknown) => void, reject }
    })
    if (job.signal?.aborted) {
      job.reject(abortError())
    } else {
      this.queue.push(job)
      job.signal?.addEventListener('abort', () => this.pump(), { once: true })
      this.pump()
    }
    return {
      promise,
      promote: (lane) => {
        if (lane >= job.lane) return
        job.signal = undefined
        job.lane = lane
        this.pump()
      },
    }
  }

  run<K extends RenderTask['type']>(task: Extract<RenderTask, { type: K }>, options: RenderOptions) {
    return this.schedule(task, options).promise
  }

  /** True when every worker has this upload, or gets it as it starts. */
  holds(key: string) {
    return this.uploads.some((image) => image.key === key)
  }

  /** Decodes an upload in a worker and hands its pixels to every other renderer. */
  async decode(file: File) {
    let image: ImageTransfer
    try {
      image = await this.run({ type: 'decode', file, label: file.name }, { lane: 0 })
    } catch (error) {
      // A worker without OffscreenCanvas: decode on the page, then hand the pixels to every worker.
      if (!this.usesWorkers || !file.type.startsWith('image/')) throw error
      image = await decodeUpload(file)
      this.slots[0]?.send(image)
    }
    this.uploads = [image, ...this.uploads.filter((item) => item.key !== image.key)]
    // Slot 0 decoded it and keeps it; the others get a copy.
    this.slots.slice(1).forEach((slot) => slot.send(image))
    return image
  }

  dispose() {
    this.slots.forEach((slot) => slot.terminate()?.reject(abortError()))
    this.slots = []
    this.queue.splice(0).forEach((job) => job.reject(abortError()))
  }

  private pump() {
    this.queue = this.queue.filter((job) => {
      if (!job.signal?.aborted) return true
      job.reject(abortError())
      return false
    })
    if (this.queue.length === 0) return
    if (this.slots.length === 0) this.slots.push(this.createSlot(0))
    // Extra workers only for work the first slot may not hold up: anything off the stage lane, and every
    // separation. A separation can never run on the first slot, so an idle first slot is no worker for it.
    const offStage = this.queue.filter((job) => job.lane > 0 || job.task.type === 'separate')
    const separations = offStage.filter((job) => job.task.type === 'separate').length
    while (!this.inline && this.slots.length < this.maxSize) {
      const idleOthers = this.slots.filter((slot, index) => index > 0 && !slot.busy).length
      const idleFirst = this.slots[0] && !this.slots[0].busy ? 1 : 0
      // The idle first slot can take one job off the stage lane, but no separation.
      if (offStage.length <= idleOthers + Math.min(idleFirst, offStage.length - separations)) break
      this.slots.push(this.createSlot(this.slots.length))
    }
    this.slots.forEach((slot, index) => {
      if (slot.busy) return
      const job = this.take(index)
      if (job) slot.run(job)
    })
  }

  /**
   * The most urgent job this slot may run: the stage lane only runs on the first slot, and a spot separation
   * (hundreds of ms, seconds at 4x) never does while there is another, so the stage keeps answering.
   */
  private take(index: number) {
    let best: Job | undefined
    for (const job of this.queue) {
      if (job.task.type === 'separate' && !this.inline && this.maxSize > 1) {
        if (index === 0) continue
      } else if (job.lane === 0 && index !== 0 && !this.inline) continue
      if (!best || job.lane < best.lane || (job.lane === best.lane && job.order < best.order)) best = job
    }
    if (best) this.queue.splice(this.queue.indexOf(best), 1)
    return best
  }

  private createSlot(index: number): Slot {
    if (this.inline) return this.inlineSlot()
    try {
      return this.workerSlot(index)
    } catch {
      this.fallBackToInline()
      return this.inlineSlot()
    }
  }

  private inlineSlot(): Slot {
    const slot: Slot = {
      busy: false,
      run: (job) => {
        slot.busy = true
        performInline(job.task)
          .then(job.resolve, job.reject)
          .finally(() => {
            slot.busy = false
            this.pump()
          })
      },
      send: receiveImage,
      terminate: () => undefined,
    }
    return slot
  }

  private workerSlot(index: number): Slot {
    // Written out in full so Vite sees the worker and bundles it.
    const worker = new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module', name: `axis-render-${index}` })
    let current: Job | undefined
    let answered = false
    const slot: Slot = {
      busy: false,
      run: (job) => {
        slot.busy = true
        current = job
        // A raster to separate moves to the worker rather than being copied.
        worker.postMessage({ id: job.order, task: job.task } satisfies ToWorker, job.task.type === 'separate' ? [job.task.raster.data.buffer] : [])
      },
      send: (image) => worker.postMessage({ image } satisfies ToWorker),
      terminate: () => {
        worker.terminate()
        const job = current
        current = undefined
        return job
      },
    }
    worker.onmessage = (event: MessageEvent<FromWorker>) => {
      const job = current
      if (!job || event.data.id !== job.order) return
      answered = true
      current = undefined
      slot.busy = false
      if (event.data.ok) job.resolve(event.data.value)
      else job.reject(new Error(event.data.error))
      this.pump()
    }
    worker.onerror = (event) => {
      event.preventDefault()
      const job = current
      current = undefined
      worker.terminate()
      if (!answered) {
        // The worker never started (no module workers, blocked script): render on the main thread.
        if (job) this.requeue([job])
        this.fallBackToInline()
        return
      }
      // A worker that crashed mid-session is replaced; its task fails once and its uploads are re-sent.
      if (job) job.reject(new Error(event.message || 'Render worker crashed'))
      const position = this.slots.indexOf(slot)
      if (position >= 0) {
        const replacement = this.workerSlot(position)
        this.uploads.forEach((image) => replacement.send(image))
        this.slots[position] = replacement
      }
      this.pump()
    }
    // Uploads made before this worker started.
    this.uploads.forEach((image) => slot.send(image))
    return slot
  }

  /**
   * Puts tasks a stopped worker held back at the front of the queue. A separation's raster moved to that
   * worker and is gone from this thread, so it cannot run again here: it fails, and its caller asks again.
   */
  private requeue(jobs: Job[]) {
    const again = jobs.filter((job) => {
      if (job.task.type !== 'separate' || job.task.raster.data.byteLength > 0) return true
      job.reject(new Error('Render worker stopped during a separation'))
      return false
    })
    this.queue.unshift(...again)
  }

  private fallBackToInline() {
    if (this.inline) return
    this.inline = true
    // Whatever the workers were running goes back to the front of the queue.
    this.requeue(this.slots.map((slot) => slot.terminate()).filter((job): job is Job => Boolean(job)))
    this.slots = []
    this.uploads.forEach(receiveImage)
    queueMicrotask(() => this.pump())
  }
}

let shared: RenderPool | undefined

/** The page's render pool, created on first use. */
export function renderPool() {
  shared ??= new RenderPool()
  return shared
}
