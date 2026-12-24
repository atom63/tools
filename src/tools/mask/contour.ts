import type { SubjectMask } from './extract'

export type Point = [number, number]

/**
 * Link and visit buffers shared by every trace (a contour map traces dozens of levels per
 * render). Each trace resets the entries it wrote, so they are all -1 / 0 between calls.
 */
let buffers = { first: new Int32Array(0), second: new Int32Array(0), visited: new Uint8Array(0) }

function scratch(size: number) {
  if (buffers.first.length < size) {
    buffers = { first: new Int32Array(size).fill(-1), second: new Int32Array(size).fill(-1), visited: new Uint8Array(size) }
  }
  return buffers
}

/**
 * Marching squares on the mask's alpha at iso 0.5. Samples sit at pixel centres and
 * the field is padded with zeros, so every loop is closed. Returns loops in mask pixel
 * coordinates (0..width, 0..height).
 */
export function traceContours(mask: SubjectMask, iso = 0.5): Point[][] {
  const { width, height, alpha } = mask
  const W = width + 2
  const H = height + 2
  // The field with its ring of zeros, so every sample is a plain read.
  const padded = new Float32Array(W * H)
  for (let y = 0; y < height; y += 1) padded.set(alpha.subarray(y * width, y * width + width), (y + 1) * W + 1)
  const value = (x: number, y: number) => padded[y * W + x]

  // Edge keys: horizontal edge (x,y)-(x+1,y) -> 2*(y*W+x); vertical (x,y)-(x,y+1) -> 2*(y*W+x)+1.
  // An edge belongs to at most two cells, so it has at most two links: `first` and `second`.
  // `order` lists the edges in the order they were first linked, which is the order loops start in.
  const edges = 2 * W * H
  const { first, second, visited } = scratch(edges)
  const order: number[] = []
  const point = (key: number): Point => {
    const vertical = key & 1
    const base = key >> 1
    const x = base % W
    const y = (base - x) / W
    const a = value(x, y)
    const b = vertical ? value(x, y + 1) : value(x + 1, y)
    const t = Math.min(1, Math.max(0, (iso - a) / (b - a || 1e-6)))
    // Grid (x, y) is the centre of mask pixel (x-1, y-1), i.e. mask coordinate x-0.5.
    return vertical ? [x - 0.5, y - 0.5 + t] : [x - 0.5 + t, y - 0.5]
  }
  const add = (from: number, to: number) => {
    if (first[from] < 0) {
      first[from] = to
      order.push(from)
    } else second[from] = to
  }
  const link = (a: number, b: number) => {
    add(a, b)
    add(b, a)
  }

  for (let y = 0; y < H - 1; y += 1) {
    for (let x = 0; x < W - 1; x += 1) {
      const i = y * W + x
      const tl = padded[i] >= iso ? 1 : 0
      const tr = padded[i + 1] >= iso ? 1 : 0
      const br = padded[i + W + 1] >= iso ? 1 : 0
      const bl = padded[i + W] >= iso ? 1 : 0
      const index = (tl << 3) | (tr << 2) | (br << 1) | bl
      if (index === 0 || index === 15) continue
      const top = 2 * (y * W + x)
      const bottom = 2 * ((y + 1) * W + x)
      const left = 2 * (y * W + x) + 1
      const right = 2 * (y * W + x + 1) + 1
      switch (index) {
        case 1:
        case 14:
          link(left, bottom)
          break
        case 2:
        case 13:
          link(bottom, right)
          break
        case 3:
        case 12:
          link(left, right)
          break
        case 4:
        case 11:
          link(top, right)
          break
        case 6:
        case 9:
          link(top, bottom)
          break
        case 7:
        case 8:
          link(left, top)
          break
        case 5:
        case 10: {
          const centre = (value(x, y) + value(x + 1, y) + value(x + 1, y + 1) + value(x, y + 1)) / 4
          const joined = centre >= iso ? index === 5 : index === 10
          if (joined) {
            link(left, top)
            link(bottom, right)
          } else {
            link(left, bottom)
            link(top, right)
          }
          break
        }
      }
    }
  }

  const loops: Point[][] = []
  for (const start of order) {
    if (visited[start]) continue
    const loop: Point[] = []
    let previous = -1
    let current = start
    while (!visited[current]) {
      visited[current] = 1
      loop.push(point(current))
      const a = first[current]
      const b = second[current]
      const next = a >= 0 && a !== previous && !visited[a] ? a : b >= 0 && b !== previous && !visited[b] ? b : -1
      if (next < 0) break
      previous = current
      current = next
    }
    if (loop.length >= 3) loops.push(loop)
  }
  // Hand the scratch buffers back clean: only linked edges were written.
  for (const key of order) {
    first[key] = -1
    second[key] = -1
    visited[key] = 0
  }
  return loops
}

function perpendicular(p: Point, a: Point, b: Point) {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const len = Math.hypot(dx, dy)
  if (len === 0) return Math.hypot(p[0] - a[0], p[1] - a[1])
  return Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / len
}

function rdp(points: Point[], epsilon: number): Point[] {
  if (points.length < 3) return points
  let index = 0
  let max = 0
  for (let i = 1; i < points.length - 1; i += 1) {
    const d = perpendicular(points[i], points[0], points[points.length - 1])
    if (d > max) {
      max = d
      index = i
    }
  }
  if (max <= epsilon) return [points[0], points[points.length - 1]]
  return [...rdp(points.slice(0, index + 1), epsilon).slice(0, -1), ...rdp(points.slice(index), epsilon)]
}

/** Simplifies a closed loop with Ramer-Douglas-Peucker, splitting at the farthest point from the start. */
export function simplifyLoop(loop: Point[], epsilon: number): Point[] {
  if (loop.length < 8) return loop
  let far = 0
  let best = 0
  for (let i = 1; i < loop.length; i += 1) {
    const d = Math.hypot(loop[i][0] - loop[0][0], loop[i][1] - loop[0][1])
    if (d > best) {
      best = d
      far = i
    }
  }
  const a = rdp(loop.slice(0, far + 1), epsilon)
  const b = rdp([...loop.slice(far), loop[0]], epsilon)
  return [...a.slice(0, -1), ...b.slice(0, -1)]
}

function loopArea(loop: Point[]) {
  let sum = 0
  for (let i = 0; i < loop.length; i += 1) {
    const [x1, y1] = loop[i]
    const [x2, y2] = loop[(i + 1) % loop.length]
    sum += x1 * y2 - x2 * y1
  }
  return Math.abs(sum) / 2
}

/**
 * SVG path data for the mask silhouette, scaled by `scale` (target units per mask pixel).
 * Use with fill-rule="evenodd". Loops smaller than `minArea` mask px² are dropped.
 */
export function maskToPath(mask: SubjectMask, scale: number, options: { epsilon?: number; minArea?: number; digits?: number } = {}) {
  const epsilon = options.epsilon ?? 0.35
  const minArea = options.minArea ?? 4
  const digits = options.digits ?? 1
  const f = (v: number) => Number((v * scale).toFixed(digits)).toString()
  const loops = traceContours(mask)
    .map((loop) => simplifyLoop(loop, epsilon))
    .filter((loop) => loop.length >= 3 && loopArea(loop) >= minArea)
  const d = loops.map((loop) => `M${loop.map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}Z`).join('')
  return { d, loops: loops.length }
}
