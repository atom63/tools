/**
 * Bounded model check of the render pool (src/render/pool.ts): every interleaving of
 * schedule / abort / promote / worker reply / worker crash / dispose up to a depth, against the
 * real RenderPool with fake workers. Each path is replayed from a fresh pool; states already
 * seen (by their observable shape) are not expanded again.
 *
 * Safety, at every state:
 *  S1 no more slots than maxSize;
 *  S2 a worker never holds two tasks (one task until it replies);
 *  S3 a stage-lane run only goes to worker 0; S4 a separation never goes to worker 0 when there are others;
 *  S5 a job settles with the reply to its own task (no cross-wiring of ids);
 *  S6 a separation never runs on a raster that was already moved to another thread;
 *  S7 work-conserving: no queued job that an idle slot may take, and none left waiting for a worker that could be started.
 * Liveness, from every state: when the workers answer everything, every job settles and the queue empties.
 */
import type { RenderLane } from '../../src/render/pool'

interface Posted { worker: FakeWorker; id: number; tag: string; type: string; detached: boolean; lane: number }

const laneOf = new Map<string, number>()

const live: FakeWorker[] = []
const violations: string[] = []
let created = 0

class FakeWorker {
  readonly index: number
  readonly name: string
  outstanding: Posted[] = []
  terminated = false
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror: ((event: { message: string; preventDefault: () => void }) => void) | null = null
  constructor(_url: URL, options: { name: string }) {
    this.name = options.name
    this.index = created++
    live.push(this)
  }
  postMessage(message: { id?: number; task?: { type: string; toolId?: string; raster?: { data: Uint8ClampedArray } } }, transfer: Transferable[] = []) {
    if (this.terminated) return
    if (message.id === undefined) return
    const task = message.task!
    const detached = task.type === 'separate' && task.raster!.data.byteLength === 0
    if (transfer.length) structuredClone(message, { transfer })
    const tag = task.type === 'separate' ? (task as unknown as { options: { tag: string } }).options.tag : task.toolId!
    this.outstanding.push({ worker: this, id: message.id, tag, type: task.type, detached, lane: laneOf.get(tag)! })
  }
  terminate() {
    this.terminated = true
    this.outstanding = []
  }
}
;(globalThis as unknown as { Worker: unknown }).Worker = FakeWorker

const { RenderPool, isAbort } = await import('../../src/render/pool')

type Kind = 'run0' | 'run1' | 'run2' | 'sep1'
type Op =
  | { op: 'schedule'; kind: Kind }
  | { op: 'abort'; job: number }
  | { op: 'promote'; job: number; lane: RenderLane }
  | { op: 'reply'; worker: number; ok: boolean }
  | { op: 'crash'; worker: number }
  | { op: 'dispose' }

interface JobState { tag: string; kind: Kind; lane: RenderLane; controller: AbortController; promote?: (lane: RenderLane) => void; settled?: 'ok' | 'error' | 'abort'; value?: unknown; settledTwice?: boolean }

interface World { pool: InstanceType<typeof RenderPool>; jobs: JobState[]; disposed: boolean; crashes: number }

const flush = async () => {
  for (let i = 0; i < 3; i += 1) await new Promise((resolve) => setImmediate(resolve))
}

function fail(path: Op[], message: string) {
  violations.push(`${message}\n    path: ${path.map((op) => JSON.stringify(op)).join(' → ')}`)
}

async function replay(maxSize: number, path: Op[]): Promise<World> {
  live.length = 0
  created = 0
  laneOf.clear()
  const pool = new RenderPool({ workers: maxSize, inline: false })
  const world: World = { pool, jobs: [], disposed: false, crashes: 0 }
  for (let step = 0; step < path.length; step += 1) {
    await apply(world, path[step], path.slice(0, step + 1))
  }
  return world
}

async function apply(world: World, op: Op, path: Op[]) {
  const { pool, jobs } = world
  switch (op.op) {
    case 'schedule': {
      const tag = `j${jobs.length}`
      const lane = Number(op.kind.at(-1)) as RenderLane
      const controller = new AbortController()
      const job: JobState = { tag, kind: op.kind, lane, controller }
      jobs.push(job)
      laneOf.set(tag, lane)
      const task =
        op.kind === 'sep1'
          ? ({ type: 'separate', raster: { width: 1, height: 1, data: new Uint8ClampedArray(4) }, options: { tag } } as never)
          : ({ type: 'run', toolId: tag, request: {} } as never)
      const ticket = pool.schedule(task, { lane, signal: controller.signal })
      job.promote = ticket.promote
      ticket.promise.then(
        (value) => {
          if (job.settled) job.settledTwice = true
          job.settled = 'ok'
          job.value = value
        },
        (error: unknown) => {
          if (job.settled) job.settledTwice = true
          job.settled = isAbort(error) ? 'abort' : 'error'
        },
      )
      break
    }
    case 'abort':
      jobs[op.job].controller.abort()
      break
    case 'promote':
      jobs[op.job].promote!(op.lane)
      jobs[op.job].lane = Math.min(jobs[op.job].lane, op.lane) as RenderLane
      laneOf.set(jobs[op.job].tag, jobs[op.job].lane)
      break
    case 'reply': {
      const worker = live[op.worker]
      const posted = worker.outstanding.shift()!
      if (posted.type === 'separate' && posted.detached) fail(path, `S6 separation ${posted.tag} ran on a raster already moved away`)
      const value = posted.type === 'separate' ? { preview: { tag: posted.tag }, plates: [] } : { tag: posted.tag }
      if (op.ok && posted.type === 'separate') (value.preview as unknown as { data: { buffer: ArrayBuffer } }).data = { buffer: new ArrayBuffer(0) }
      worker.onmessage?.({ data: op.ok ? { id: posted.id, ok: true, value } : { id: posted.id, ok: false, error: posted.tag } })
      break
    }
    case 'crash': {
      world.crashes += 1
      const worker = live[op.worker]
      worker.onerror?.({ message: 'crash', preventDefault: () => {} })
      break
    }
    case 'dispose':
      world.disposed = true
      pool.dispose()
      break
  }
  await flush()
}

interface PoolInternals {
  slots: { busy: boolean }[]
  queue: { lane: number; task: { type: string; toolId?: string; options?: { tag: string }; raster?: { data: Uint8ClampedArray } } }[]
  inline: boolean
  maxSize: number
}

function internals(pool: unknown) {
  return pool as PoolInternals
}

function checkSafety(world: World, path: Op[]) {
  const pool = internals(world.pool)
  if (pool.slots.length > pool.maxSize) fail(path, `S1 ${pool.slots.length} slots > maxSize ${pool.maxSize}`)
  for (const worker of live) {
    if (worker.outstanding.length > 1) fail(path, `S2 worker ${worker.index} holds ${worker.outstanding.length} tasks`)
    for (const posted of worker.outstanding) {
      const slotIndex = Number(worker.name.split('-').at(-1))
      if (posted.type === 'run' && posted.lane === 0 && slotIndex !== 0) fail(path, `S3 stage run ${posted.tag} on slot ${slotIndex}`)
      if (posted.type === 'separate' && slotIndex === 0 && pool.maxSize > 1) fail(path, `S4 separation ${posted.tag} on slot 0`)
    }
  }
  for (const job of pool.queue) {
    if (job.task.type === 'separate' && job.task.raster!.data.byteLength === 0) fail(path, `S6 separation ${job.task.options?.tag} queued again with a raster already moved to a worker`)
  }
  for (const job of world.jobs) {
    if (job.settledTwice) fail(path, `S5 ${job.tag} settled twice`)
    if (job.settled === 'ok') {
      const value = job.value as { tag?: string; preview?: { tag: string } }
      const tag = value.tag ?? value.preview?.tag
      if (tag !== job.tag) fail(path, `S5 ${job.tag} resolved with the reply for ${tag}`)
    }
  }
  if (!pool.inline && !world.disposed) {
    for (const [index, slot] of pool.slots.entries()) {
      if (slot.busy) continue
      const takeable = pool.queue.find((job) =>
        job.task.type === 'separate' && pool.maxSize > 1 ? index !== 0 : job.lane === 0 ? index === 0 : true,
      )
      if (takeable) fail(path, `S7 slot ${index} idle while a job it may run waits`)
    }
    if (pool.slots.length < pool.maxSize) {
      const stranded = pool.queue.find((job) => job.lane > 0 || job.task.type === 'separate')
      const anyIdle = pool.slots.some((slot, index) => !slot.busy && index > 0)
      if (stranded && !anyIdle) fail(path, `S7 off-stage job waits with ${pool.slots.length}/${pool.maxSize} workers started`)
    }
  }
}

async function checkLiveness(maxSize: number, path: Op[]) {
  const world = await replay(maxSize, path)
  for (let round = 0; round < 40; round += 1) {
    const worker = live.find((item) => !item.terminated && item.outstanding.length > 0)
    if (!worker) {
      // The main-thread fallback yields to a timer before it runs; workers need nothing more.
      if (!internals(world.pool).inline) break
      await new Promise((resolve) => setTimeout(resolve, 1))
      if (!live.some((item) => !item.terminated && item.outstanding.length > 0) && !world.jobs.some((job) => !job.settled)) break
      continue
    }
    await apply(world, { op: 'reply', worker: worker.index, ok: true }, path)
  }
  const pending = world.jobs.filter((job) => !job.settled)
  if (pending.length) fail(path, `L1 ${pending.map((job) => job.tag).join(', ')} never settle after every worker answers`)
  if (internals(world.pool).queue.length) fail(path, `L1 queue not empty after every worker answers`)
}

function signature(world: World) {
  const pool = internals(world.pool)
  return JSON.stringify({
    inline: pool.inline,
    slots: pool.slots.map((slot) => slot.busy),
    queue: pool.queue.map((job) => [job.task.toolId ?? job.task.options?.tag, job.lane]),
    workers: live.map((worker) => [worker.terminated, worker.outstanding.map((posted) => posted.tag)]),
    jobs: world.jobs.map((job) => [job.kind, job.controller.signal.aborted, job.settled ?? '']),
    disposed: world.disposed,
    crashes: world.crashes,
  })
}

function moves(world: World, limits: { jobs: number; crashes: number }): Op[] {
  if (world.disposed) return []
  const ops: Op[] = []
  if (world.jobs.length < limits.jobs) for (const kind of ['run0', 'run1', 'run2', 'sep1'] as Kind[]) ops.push({ op: 'schedule', kind })
  world.jobs.forEach((job, index) => {
    if (!job.settled && !job.controller.signal.aborted) ops.push({ op: 'abort', job: index })
    if (!job.settled && job.lane > 0) ops.push({ op: 'promote', job: index, lane: 0 })
  })
  for (const worker of live) {
    if (worker.terminated) continue
    if (worker.outstanding.length) {
      ops.push({ op: 'reply', worker: worker.index, ok: true }, { op: 'reply', worker: worker.index, ok: false })
    }
    if (world.crashes < limits.crashes) ops.push({ op: 'crash', worker: worker.index })
  }
  if (world.jobs.length) ops.push({ op: 'dispose' })
  return ops
}

export async function checkPool(options: { depth: number; jobs: number; crashes: number; sizes: number[] }) {
  violations.length = 0
  let states = 0
  for (const maxSize of options.sizes) {
    const seen = new Set<string>()
    const stack: Op[][] = [[]]
    while (stack.length) {
      const path = stack.pop()!
      const world = await replay(maxSize, path)
      const key = signature(world)
      if (seen.has(key)) continue
      seen.add(key)
      states += 1
      checkSafety(world, path)
      await checkLiveness(maxSize, path)
      if (violations.length > 20) return { states, violations }
      if (path.length >= options.depth) continue
      // Re-read the moves from the replayed world (liveness replays reset the fakes).
      const again = await replay(maxSize, path)
      for (const op of moves(again, options)) stack.push([...path, op])
    }
  }
  return { states, violations: [...new Set(violations)] }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const depth = Number(process.argv[2] ?? 6)
  const started = Date.now()
  const result = await checkPool({ depth, jobs: 3, crashes: 1, sizes: [1, 2, 3] })
  console.log(`${result.states} states, depth ${depth}, ${Date.now() - started} ms`)
  for (const violation of result.violations.slice(0, 20)) console.log(`✗ ${violation}`)
  process.exit(result.violations.length ? 1 : 0)
}
