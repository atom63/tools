/**
 * Glyph outline flattening and scanline coverage sampling.
 * Pure TypeScript so it runs identically in the browser and in Node harness scripts.
 */

export interface PathCommand {
  type: 'M' | 'L' | 'Q' | 'C' | 'Z'
  x?: number
  y?: number
  x1?: number
  y1?: number
  x2?: number
  y2?: number
}

export interface Edge {
  x0: number
  y0: number
  x1: number
  y1: number
  /** +1 when the edge goes down (y increases), -1 when it goes up. */
  dir: 1 | -1
}

const CURVE_STEPS = 10

/** Flattens a path into straight edges. Curves use a fixed subdivision count for determinism. */
export function flattenPath(commands: PathCommand[]): Edge[] {
  const edges: Edge[] = []
  let cx = 0
  let cy = 0
  let sx = 0
  let sy = 0

  const line = (x: number, y: number) => {
    if (y !== cy) edges.push(cy < y ? { x0: cx, y0: cy, x1: x, y1: y, dir: 1 } : { x0: x, y0: y, x1: cx, y1: cy, dir: -1 })
    cx = x
    cy = y
  }

  for (const command of commands) {
    if (command.type === 'M') {
      cx = sx = command.x ?? 0
      cy = sy = command.y ?? 0
    } else if (command.type === 'L') {
      line(command.x ?? 0, command.y ?? 0)
    } else if (command.type === 'Q') {
      const x0 = cx
      const y0 = cy
      for (let i = 1; i <= CURVE_STEPS; i += 1) {
        const t = i / CURVE_STEPS
        const mt = 1 - t
        line(
          mt * mt * x0 + 2 * mt * t * (command.x1 ?? 0) + t * t * (command.x ?? 0),
          mt * mt * y0 + 2 * mt * t * (command.y1 ?? 0) + t * t * (command.y ?? 0),
        )
      }
    } else if (command.type === 'C') {
      const x0 = cx
      const y0 = cy
      for (let i = 1; i <= CURVE_STEPS; i += 1) {
        const t = i / CURVE_STEPS
        const mt = 1 - t
        line(
          mt * mt * mt * x0 + 3 * mt * mt * t * (command.x1 ?? 0) + 3 * mt * t * t * (command.x2 ?? 0) + t * t * t * (command.x ?? 0),
          mt * mt * mt * y0 + 3 * mt * mt * t * (command.y1 ?? 0) + 3 * mt * t * t * (command.y2 ?? 0) + t * t * t * (command.y ?? 0),
        )
      }
    } else if (command.type === 'Z') {
      line(sx, sy)
    }
  }
  return edges
}

export interface CoverageGrid {
  cols: number
  rows: number
  /** Cell edge length in canvas px. */
  cell: number
  /** Top-left of the grid in canvas px. */
  originX: number
  originY: number
  /** Row-major coverage values in [0, 1]. */
  coverage: Float32Array
}

/**
 * Samples nonzero-winding coverage on a square-cell grid.
 * Each cell is supersampled `samples x samples` times.
 */
export function sampleCoverage(
  edges: Edge[],
  grid: { cols: number; rows: number; cell: number; originX: number; originY: number },
  samples = 4,
): CoverageGrid {
  const { cols, rows, cell, originX, originY } = grid
  const coverage = new Float32Array(cols * rows)
  const step = cell / samples
  const perCell = samples * samples
  const crossings: { x: number; dir: number }[] = []

  for (let sy = 0; sy < rows * samples; sy += 1) {
    const y = originY + (sy + 0.5) * step
    crossings.length = 0
    for (const edge of edges) {
      if (y < edge.y0 || y >= edge.y1) continue
      const t = (y - edge.y0) / (edge.y1 - edge.y0)
      crossings.push({ x: edge.x0 + t * (edge.x1 - edge.x0), dir: edge.dir })
    }
    if (crossings.length === 0) continue
    crossings.sort((a, b) => a.x - b.x)

    const row = Math.floor(sy / samples)
    let winding = 0
    for (let i = 0; i < crossings.length - 1; i += 1) {
      winding += crossings[i].dir
      if (winding === 0) continue
      // Sample columns whose centre lies inside [crossings[i].x, crossings[i + 1].x).
      const first = Math.max(0, Math.ceil((crossings[i].x - originX) / step - 0.5))
      const last = Math.min(cols * samples - 1, Math.ceil((crossings[i + 1].x - originX) / step - 0.5) - 1)
      for (let sx = first; sx <= last; sx += 1) {
        coverage[row * cols + Math.floor(sx / samples)] += 1 / perCell
      }
    }
  }

  return { cols, rows, cell, originX, originY, coverage }
}

/**
 * Chebyshev-style distance (in cells) from each inside cell to the nearest outside cell.
 * Outside cells get 0. Used to tell outline cells from interior cells.
 */
export function insideDistance(grid: CoverageGrid, threshold: number): Uint16Array {
  const { cols, rows, coverage } = grid
  const distance = new Uint16Array(cols * rows)
  const queue: number[] = []
  const unset = 0xffff

  for (let i = 0; i < coverage.length; i += 1) {
    if (coverage[i] >= threshold) {
      distance[i] = unset
    } else {
      queue.push(i)
    }
  }
  // Cells on the canvas border count as next to the outside.
  for (let i = 0; i < coverage.length; i += 1) {
    const x = i % cols
    const y = Math.floor(i / cols)
    if (distance[i] === unset && (x === 0 || y === 0 || x === cols - 1 || y === rows - 1)) {
      distance[i] = 1
      queue.push(i)
    }
  }

  for (let head = 0; head < queue.length; head += 1) {
    const i = queue[head]
    const x = i % cols
    const y = Math.floor(i / cols)
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const nx = x + dx
        const ny = y + dy
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue
        const n = ny * cols + nx
        if (distance[n] === unset) {
          distance[n] = distance[i] + 1
          queue.push(n)
        }
      }
    }
  }
  return distance
}
