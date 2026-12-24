const INF = 1e20

/** Felzenszwalb–Huttenlocher 1D squared distance transform (in place over `f`, length n). */
function edt1d(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array) {
  let k = 0
  v[0] = 0
  z[0] = -INF
  z[1] = INF
  for (let q = 1; q < n; q += 1) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
    while (s <= z[k]) {
      k -= 1
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
    }
    k += 1
    v[k] = q
    z[k] = s
    z[k + 1] = INF
  }
  k = 0
  for (let q = 0; q < n; q += 1) {
    while (z[k + 1] < q) k += 1
    d[q] = (q - v[k]) * (q - v[k]) + f[v[k]]
  }
}

/** Euclidean distance (in cells) from every cell to the nearest cell where `seed` is true. */
export function distanceTo(seed: (i: number) => boolean, cols: number, rows: number) {
  const n = Math.max(cols, rows)
  const f = new Float64Array(n)
  const d = new Float64Array(n)
  const v = new Int32Array(n)
  const z = new Float64Array(n + 1)
  const grid = new Float64Array(cols * rows)
  for (let i = 0; i < grid.length; i += 1) grid[i] = seed(i) ? 0 : INF
  for (let x = 0; x < cols; x += 1) {
    for (let y = 0; y < rows; y += 1) f[y] = grid[y * cols + x]
    edt1d(f, rows, d, v, z)
    for (let y = 0; y < rows; y += 1) grid[y * cols + x] = d[y]
  }
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) f[x] = grid[y * cols + x]
    edt1d(f, cols, d, v, z)
    for (let x = 0; x < cols; x += 1) grid[y * cols + x] = Math.sqrt(d[x])
  }
  return grid
}

/**
 * Euclidean distance from every cell to the nearest cell where `cells[i] === seedValue`, exact
 * wherever it is at most `radius` and Infinity beyond (seed cells are 0). The same numbers as
 * `distanceTo` inside the radius, for callers that only look at a thin band.
 *
 * The nearest seed cell of any other cell always has a non-seed 4-neighbour (a step from it
 * towards the cell gets strictly closer, so that neighbour cannot be a seed), so stamping a disc
 * around the seed cells on the boundary finds every distance up to the radius. That costs the
 * perimeter times the disc instead of two full passes over the grid.
 */
export function distanceWithin(cells: ArrayLike<number>, seedValue: number, cols: number, rows: number, radius: number) {
  const n = cols * rows
  const squared = new Float64Array(n).fill(Infinity)
  const reach = Math.max(0, Math.ceil(radius))
  const limit = radius * radius
  const offsets: number[] = []
  for (let dy = -reach; dy <= reach; dy += 1) {
    for (let dx = -reach; dx <= reach; dx += 1) {
      const d2 = dx * dx + dy * dy
      if (d2 > 0 && d2 <= limit) offsets.push(dx, dy, d2)
    }
  }
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const i = y * cols + x
      if (cells[i] !== seedValue) continue
      squared[i] = 0
      const boundary =
        (x > 0 && cells[i - 1] !== seedValue) || (x < cols - 1 && cells[i + 1] !== seedValue) || (y > 0 && cells[i - cols] !== seedValue) || (y < rows - 1 && cells[i + cols] !== seedValue)
      if (!boundary) continue
      for (let k = 0; k < offsets.length; k += 3) {
        const qx = x + offsets[k]
        const qy = y + offsets[k + 1]
        if (qx < 0 || qy < 0 || qx >= cols || qy >= rows) continue
        const q = qy * cols + qx
        if (offsets[k + 2] < squared[q]) squared[q] = offsets[k + 2]
      }
    }
  }
  for (let i = 0; i < n; i += 1) squared[i] = Math.sqrt(squared[i])
  return squared
}
