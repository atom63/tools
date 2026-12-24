import { toolRng, type SeedBlend } from '../seed'
import type { ResolvedSubject } from '../mask'
import type { Placement, Rect } from '../image-stretch/engine'

export type SliceCut = 'rows' | 'cols' | 'rings' | 'grid'

export interface SliceSettings {
  cut: SliceCut
  /** Number of slices (4..48). */
  slices: number
  /** 0..1: how far the free slices move. */
  shift: number
  /** 0..1: share of the subject (from its centre outwards) that stays put. */
  protect: number
  seed: number
  seedBlend?: SeedBlend
}

/** One band: a strip (rows/cols) or an annulus (rings), with how far it moves. */
export interface Slice {
  index: number
  /** Band start and end along the cut axis (canvas px), or inner/outer radius for rings. */
  from: number
  to: number
  /** 0..1, how free the band is (0 inside the protected core). */
  freedom: number
  /** Movement: px along the band for rows/cols, degrees for rings. */
  offset: number
}

export interface SliceLayout {
  slices: Slice[]
  /** Subject centre (alpha-weighted centroid) in canvas px. */
  centre: { x: number; y: number }
  /** Half extents of the subject in canvas px. */
  half: { x: number; y: number }
  /** Largest absolute offset (px or degrees). */
  maxOffset: number
}

function smoothstep(edge0: number, edge1: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0 || 1e-6)))
  return t * t * (3 - 2 * t)
}

/** Alpha-weighted centroid and the bbox half extents of the subject, in canvas px. */
export function subjectFrame(subject: ResolvedSubject, placement: Placement) {
  const { mask } = subject
  let sum = 0
  let sx = 0
  let sy = 0
  for (let y = 0; y < mask.height; y += 1) {
    for (let x = 0; x < mask.width; x += 1) {
      const a = mask.alpha[y * mask.width + x]
      if (a <= 0.02) continue
      sum += a
      sx += a * (x + 0.5)
      sy += a * (y + 0.5)
    }
  }
  const k = subject.scale * placement.s
  const mx = sum > 0 ? sx / sum : mask.bbox.x + mask.bbox.w / 2
  const my = sum > 0 ? sy / sum : mask.bbox.y + mask.bbox.h / 2
  return {
    centre: { x: placement.x + mx * k, y: placement.y + my * k },
    half: { x: (mask.bbox.w * k) / 2, y: (mask.bbox.h * k) / 2 },
    bbox: { x: placement.x + mask.bbox.x * k, y: placement.y + mask.bbox.y * k, w: mask.bbox.w * k, h: mask.bbox.h * k },
  }
}

/**
 * Lays out the bands. Every band draws its random values in a fixed order (width, jitter,
 * sign), so the slice count is the only control that reshuffles the cut; shift and protect
 * scale the same picture, and the seed axis glides between cuts.
 *
 * Bands cover `span` (the area the cut must reach). A band's freedom ramps from 0 at the
 * subject's centre to 1 past the protected share of the subject, so the core holds still and
 * the edges slide, whichever way the subject is framed.
 */
export function computeSlices(
  subject: ResolvedSubject,
  placement: Placement,
  span: Rect,
  settings: SliceSettings,
): SliceLayout {
  const rng = toolRng(settings.seed, settings.seedBlend, (s) => s * 4099 + 31)
  const { centre, half } = subjectFrame(subject, placement)
  const count = Math.round(Math.min(48, Math.max(3, settings.slices)))
  const shift = Math.min(1, Math.max(0, settings.shift))
  const protect = Math.min(0.95, Math.max(0, settings.protect))

  // Draw every random value up front, in band order.
  const draws = Array.from({ length: count }, () => ({ weight: rng.float(0.35, 1.65), jitter: rng.next(), sign: rng.next() }))
  const phase = rng.float(0, Math.PI * 2)
  const wave = rng.float(0.35, 0.9)

  let start: number
  let end: number
  let radius = 1
  if (settings.cut === 'rings') {
    // Rings start at the centre and reach the farthest corner of the span.
    start = 0
    end = Math.max(
      ...[
        [span.x, span.y],
        [span.x + span.w, span.y],
        [span.x, span.y + span.h],
        [span.x + span.w, span.y + span.h],
      ].map(([x, y]) => Math.hypot(x - centre.x, y - centre.y)),
    )
    radius = Math.max(half.x, half.y)
  } else if (settings.cut === 'rows') {
    start = span.y
    end = span.y + span.h
  } else {
    start = span.x
    end = span.x + span.w
  }

  const total = draws.reduce((acc, draw) => acc + draw.weight, 0)
  const bands: Slice[] = []
  let cursor = start
  // Rows and columns move by up to ~a subject width (or height) at full shift; rings turn up to ~80°.
  const reach = settings.cut === 'rows' ? Math.max(half.x * 1.5, span.w * 0.16) : settings.cut === 'cols' ? Math.max(half.y * 0.9, span.h * 0.12) : 80
  let maxOffset = 0
  draws.forEach((draw, index) => {
    const from = cursor
    const to = index === count - 1 ? end : cursor + ((end - start) * draw.weight) / total
    cursor = to
    const mid = (from + to) / 2
    const distance =
      settings.cut === 'rings'
        ? mid / radius
        : settings.cut === 'rows'
          ? Math.abs(mid - centre.y) / Math.max(1, half.y)
          : Math.abs(mid - centre.x) / Math.max(1, half.x)
    // Past the ramp, bands farther out move a little more again, so the edges fan out.
    const freedom = smoothstep(protect, protect + 0.2 + (1 - protect) * 0.15, distance) * (0.55 + 0.45 * Math.min(1.6, distance))
    // A slow wave across the bands plus a per-band kick: neighbours lean the same way, but not in lockstep.
    const coherent = Math.sin(phase + index * wave)
    const kick = draw.sign * 2 - 1
    const direction = coherent * 0.45 + kick * 0.55
    const magnitude = 0.45 + draw.jitter * 0.55
    const offset = shift * freedom * direction * magnitude * reach
    maxOffset = Math.max(maxOffset, Math.abs(offset))
    bands.push({ index: index + 1, from, to, freedom, offset })
  })

  return { slices: bands, centre, half, maxOffset }
}

/** One square of the grid, and where its content sits now. */
export interface GridCell {
  index: number
  col: number
  row: number
  /** Home position (canvas px), top-left. */
  x: number
  y: number
  /** Index of the cell this one swaps with (itself when it stays). */
  partner: number
  /** 0..1, how far along the swap the content is (0 home, 1 at the partner's place). */
  progress: number
  /** Inside the protected core: never moves. */
  held: boolean
}

export interface GridLayout {
  cols: number
  rows: number
  cell: { w: number; h: number }
  cells: GridCell[]
  /** Pairs at least partly swapped. */
  pairs: number
  /** Longest swap in progress, centre to centre (canvas px). */
  maxOffset: number
}

export interface GridSettings {
  /** Columns across the span (4..48); rows follow, square cells in whole pixels. */
  slices: number
  shift: number
  protect: number
  seed: number
  seedBlend?: SeedBlend
}

/** Shift steps the slider stops at; every pair turns over between two stops, so a still is never mid-swap. */
const GRID_STEPS = 20

/**
 * Pairs grid cells and swaps them. The pairing depends only on the seed, the grid and the
 * subject: Shift lets pairs swap in a fixed order (short swaps first, long ones later) and
 * Protect holds back every pair that touches the core, so neither control reshuffles the
 * grid. Each pair turns over inside one slider step, so at every slider stop the cells form
 * an exact permutation, and a keyed Shift slides pairs over in short bursts.
 *
 * Between two seeds the first seed's pairs swap back and the second seed's swap out, through
 * the unswapped photo at the midpoint, so every in-between frame is one clean layout.
 */
export function computeGrid(subject: ResolvedSubject, placement: Placement, span: Rect, settings: GridSettings): GridLayout {
  const shift = Math.min(1, Math.max(0, settings.shift))
  const blend = settings.seedBlend
  if (!blend || blend.amount <= 0 || blend.to === settings.seed) return gridAt(subject, placement, span, settings, settings.seed, shift)
  if (blend.amount >= 1) return gridAt(subject, placement, span, settings, blend.to, shift)
  const a = blend.amount
  return a < 0.5 ? gridAt(subject, placement, span, settings, settings.seed, shift * (1 - 2 * a)) : gridAt(subject, placement, span, settings, blend.to, shift * (2 * a - 1))
}

function gridAt(subject: ResolvedSubject, placement: Placement, span: Rect, settings: GridSettings, seed: number, shift: number): GridLayout {
  const rng = toolRng(seed, undefined, (s) => s * 6151 + 89)
  const { centre, half } = subjectFrame(subject, placement)
  const cols = Math.round(Math.min(48, Math.max(3, settings.slices)))
  // Whole-pixel squares, centred in the span, so cell edges fall on pixel edges and swaps leave no seams.
  const w = Math.max(1, Math.floor(span.w / cols))
  const h = w
  const rows = Math.max(1, Math.floor(span.h / h))
  const x0 = Math.round(span.x + (span.w - cols * w) / 2)
  const y0 = Math.round(span.y + (span.h - rows * h) / 2)
  const protect = Math.min(0.95, Math.max(0, settings.protect))
  const count = cols * rows

  // Subject ink per cell, from the mask.
  const ink = new Float32Array(count)
  const { mask } = subject
  const k = subject.scale * placement.s
  for (let y = 0; y < mask.height; y += 1) {
    const row = Math.floor((placement.y + (y + 0.5) * k - y0) / h)
    if (row < 0 || row >= rows) continue
    for (let x = 0; x < mask.width; x += 1) {
      const a = mask.alpha[y * mask.width + x]
      if (a <= 0.02) continue
      const col = Math.floor((placement.x + (x + 0.5) * k - x0) / w)
      if (col >= 0 && col < cols) ink[row * cols + col] += a * k * k
    }
  }
  for (let i = 0; i < count; i += 1) ink[i] /= w * h

  const cells: GridCell[] = Array.from({ length: count }, (_, index) => {
    const col = index % cols
    const row = Math.floor(index / cols)
    const x = x0 + col * w
    const y = y0 + row * h
    const distance = Math.hypot((x + w / 2 - centre.x) / Math.max(1, half.x), (y + h / 2 - centre.y) / Math.max(1, half.y))
    return { index, col, row, x, y, partner: index, progress: 0, held: protect > 0 && distance < protect }
  })

  // Pairing: cells with subject in them, in a seeded order, each look for a free partner at a seeded offset.
  const reach = Math.max(2, Math.round(Math.max(cols, rows) * 0.25))
  const order = Array.from({ length: count }, (_, i) => ({ i, key: rng.next() }))
    .filter(({ i }) => ink[i] > 0.04)
    .sort((p, q) => p.key - q.key)
  const paired = new Uint8Array(count)
  const pairs: { a: number; b: number; step: number }[] = []
  for (const { i } of order) {
    if (paired[i]) continue
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const d = 1 + Math.floor(rng.next() ** 2 * reach)
      const angle = rng.float(0, Math.PI * 2)
      const col = (i % cols) + Math.round(d * Math.cos(angle))
      const row = Math.floor(i / cols) + Math.round(d * Math.sin(angle))
      if (col < 0 || col >= cols || row < 0 || row >= rows) continue
      const j = row * cols + col
      if (j === i || paired[j]) continue
      paired[i] = 1
      paired[j] = 1
      // Short swaps come first, long ones need more Shift; a seeded share keeps the order loose.
      const far = Math.min(1, (Math.hypot(col - (i % cols), row - Math.floor(i / cols)) - 1) / Math.max(1, reach - 1))
      const at = 0.6 * far + 0.4 * rng.next()
      pairs.push({ a: i, b: j, step: Math.min(GRID_STEPS - 1, Math.floor(at * GRID_STEPS)) })
      break
    }
  }

  let active = 0
  let maxOffset = 0
  for (const { a, b, step } of pairs) {
    if (cells[a].held || cells[b].held) continue
    // Turns over between stop `step` and stop `step + 1`, inside the middle of the step.
    const t = Math.min(1, Math.max(0, (shift * GRID_STEPS - step - 0.2) / 0.6))
    if (t <= 0) continue
    const progress = smoothstep(0, 1, t)
    cells[a].partner = b
    cells[b].partner = a
    cells[a].progress = progress
    cells[b].progress = progress
    active += 1
    maxOffset = Math.max(maxOffset, Math.hypot(cells[a].x - cells[b].x, cells[a].y - cells[b].y) * progress)
  }

  return { cols, rows, cell: { w, h }, cells, pairs: active, maxOffset }
}
