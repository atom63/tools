import type { LoopRange } from '../hooks/usePlayhead'

/** Frame `by` frames on from `now`, going round the stretch that is played. */
const onward = ({ start, end }: LoopRange, now: number, by: number) => {
  const length = end - start + 1
  return start + ((((now - start + by) % length) + length) % length)
}

/** The frame to show at `now`: its own drawing, or the last one before it that is there. */
export function frameToShow(range: LoopRange, now: number, has: (frame: number) => boolean): number | undefined {
  for (let back = 0; back <= range.end - range.start; back += 1) {
    const frame = onward(range, now, -back)
    if (has(frame)) return frame
  }
  return undefined
}

export interface PlayAheadOptions {
  range: LoopRange
  fps: number
  /** How many drawings can be on their way at once. */
  lanes: () => number
  /** Whether one more drawing can be kept. */
  room: () => boolean
  has: (frame: number) => boolean
  /** Resolves once `has(frame)` is true; rejects when the frame cannot be drawn. */
  draw: (frame: number) => Promise<void>
  clock?: () => number
  /** ms a drawing takes, as far as is known. */
  cost?: number
}

/**
 * Asks for the frames of a changing picture before their moment comes. A tool that draws slower than the loop plays
 * gets evenly spaced frames, each asked for as long ahead as it takes to draw; later rounds fill what lies between.
 */
export class PlayAhead {
  /** ms the last drawings took. */
  cost: number
  private readonly options: PlayAheadOptions
  private readonly onTheWay = new Set<number>()
  private readonly failed = new Set<number>()
  private last: number | undefined
  private now = 0
  private stopped = false

  constructor(options: PlayAheadOptions) {
    this.options = options
    this.cost = options.cost ?? 0
  }

  stop() {
    this.stopped = true
  }

  /** The playhead is at `now`. */
  tick(now: number) {
    this.now = now
    while (!this.stopped && this.onTheWay.size < this.options.lanes() && this.options.room()) {
      const frame = this.next()
      if (frame === undefined) return
      this.ask(frame)
    }
  }

  private next(): number | undefined {
    const { range, fps, has } = this.options
    const lanes = this.options.lanes()
    const length = range.end - range.start + 1
    const lead = Math.min(length - 1, Math.ceil((this.cost * fps) / 1000))
    const step = Math.max(1, Math.ceil((this.cost * fps) / 1000 / lanes))
    let from = lead
    if (this.last !== undefined) {
      // How far ahead the last one asked for lies; one much further than its lead lies behind the playhead.
      const ahead = onward({ start: 0, end: length - 1 }, 0, this.last - this.now)
      if (ahead <= lead + step * lanes) from = Math.max(lead, ahead + step)
    }
    for (let on = 0; on < length; on += 1) {
      const frame = onward(range, this.now, from + on)
      if (!has(frame) && !this.onTheWay.has(frame) && !this.failed.has(frame)) return frame
    }
    return undefined
  }

  private ask(frame: number) {
    const clock = this.options.clock ?? (() => performance.now())
    const asked = clock()
    this.onTheWay.add(frame)
    this.last = frame
    this.options
      .draw(frame)
      .then(
        () => {
          const took = clock() - asked
          this.cost = this.cost ? this.cost * 0.6 + took * 0.4 : took
        },
        () => {
          this.failed.add(frame)
        },
      )
      .finally(() => {
        this.onTheWay.delete(frame)
        this.tick(this.now)
      })
  }
}
