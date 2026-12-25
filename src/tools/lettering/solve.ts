import type { Component, Tree } from './bones'

/* Puts a character's parts in its box: one weight for all its strokes, and gaps as even as the box allows. */

/** Weights and gaps of one character. `x` and `y` are the bands, a stroke and its gap together, across and down. */
export class Measure {
  x = 0
  y = 0
  upright: number
  level: number
  readonly gap: number
  readonly most: number
  constructor(upright: number, level: number, gap: number, most: number) {
    this.upright = upright
    this.level = level
    this.gap = gap
    this.most = most
  }
  get gapX() {
    return Math.min(Math.max(this.x - this.upright, this.gap), this.most)
  }
  get gapY() {
    return Math.min(Math.max(this.y - this.level, this.gap), this.most)
  }
}

export interface Placed {
  component: Component
  box: [x0: number, y0: number, x1: number, y1: number]
  /** A frame that stands alone, with nothing in it. */
  alone: boolean
}

/** The room a stub takes above its component, in bands. */
const STUB = 0.3
/** Parts that look better narrower than what they stand under or over. */
const SLIM = new Set('糸幺厶系子')
const BOXED = new Set('口日曰白目田由甲自罒')

const plain = (component: Component) => component.name.replace(/[<^]$/, '')
const stubbed = (tree: Tree): boolean => (tree.kind === 'leaf' || tree.kind === 'frame' ? tree.component.bones.some(({ kind }) => kind === 'stub') : tree.kind === 'stack' && stubbed(tree.parts[0]))
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)

export function widthOf(tree: Tree, measure: Measure): number {
  if (tree.kind === 'leaf') return tree.component.room ? tree.component.room[0] * measure.x + measure.upright : tree.component.columns * measure.x + measure.upright
  if (tree.kind === 'row') return sum(tree.parts.map((part) => widthOf(part, measure))) + (tree.parts.length - 1) * measure.gapX
  if (tree.kind === 'stack') return Math.max(...tree.parts.map((part) => widthOf(part, measure)))
  const [left, , right] = tree.component.room!
  return Math.max(widthOf(tree.inside, measure) + (left + right) * measure.x, 1.5 * measure.x)
}

function heightOf(tree: Tree, measure: Measure): number {
  if (tree.kind === 'leaf') return tree.component.room ? tree.component.room[1] * measure.y + measure.level : tree.component.rows * measure.y + measure.level
  if (tree.kind === 'stack') return sum(tree.parts.map((part, i) => heightOf(part, measure) + (i && stubbed(part) ? STUB * measure.y : 0))) + (tree.parts.length - 1) * measure.gapY
  if (tree.kind === 'row') return Math.max(...tree.parts.map((part) => heightOf(part, measure)))
  const [, top, , bottom] = tree.component.room!
  return Math.max(heightOf(tree.inside, measure) + (top + bottom) * measure.y + (stubbed(tree.inside) ? STUB * measure.y : 0), 1.5 * measure.y)
}

/** The largest value between two that still holds; `low` is taken to. */
function largest(low: number, high: number, steps: number, holds: (value: number) => boolean) {
  for (let i = 0; i < steps; i += 1) {
    const middle = (low + high) / 2
    if (holds(middle)) low = middle
    else high = middle
  }
  return low
}

/** How much of the weight asked for fits across and down with no gap under the least one: 1 is all of it. */
export function fit(tree: Tree, width: number, height: number, { upright, level, gap, most }: Measure): [across: number, down: number] {
  const measure = new Measure(upright, level, gap, most)
  const across = (share: number) => {
    measure.upright = upright * share
    measure.x = measure.upright + gap
    return widthOf(tree, measure) <= width
  }
  const down = (share: number) => {
    measure.level = level * share
    measure.y = measure.level + gap
    return heightOf(tree, measure) <= height
  }
  return [across(1) ? 1 : largest(0.2, 1, 20, across), down(1) ? 1 : largest(0.2, 1, 20, down)]
}

/** Sets the bands as wide as the box takes, and says where each component goes. */
export function place(tree: Tree, width: number, height: number, measure: Measure): Placed[] {
  const most = Math.max(width, height) * 3
  measure.x = largest(1, most, 40, (value) => {
    measure.x = value
    return widthOf(tree, measure) <= width
  })
  measure.y = largest(1, most, 40, (value) => {
    measure.y = value
    return heightOf(tree, measure) <= height
  })
  const out: Placed[] = []
  put(tree, [0, 0, width, height], measure, out)
  return out
}

function put(tree: Tree, [x0, y0, x1, y1]: Placed['box'], measure: Measure, out: Placed[]) {
  if (tree.kind === 'leaf') {
    out.push({ component: tree.component, box: [x0, y0, x1, y1], alone: !!tree.component.room })
  } else if (tree.kind === 'frame') {
    const [left, top, right, bottom] = tree.component.room!
    out.push({ component: tree.component, box: [x0, y0, x1, y1], alone: false })
    const stub = stubbed(tree.inside) ? STUB * measure.y : 0
    put(tree.inside, [x0 + left * measure.x, y0 + top * measure.y + stub, x1 - right * measure.x, y1 - bottom * measure.y], measure, out)
  } else if (tree.kind === 'row') {
    const gap = measure.gapX
    const widths = tree.parts.map((part) => widthOf(part, measure))
    const spare = x1 - x0 - gap * (widths.length - 1) - sum(widths)
    const shares = widths.map((width) => Math.max(width - measure.upright * 0.6, 1))
    let x = x0
    tree.parts.forEach((part, i) => {
      const end = x + widths[i] + (spare * shares[i]) / sum(shares)
      put(part, [x, y0, end, y1], measure, out)
      x = end + gap
    })
  } else {
    const gap = measure.gapY
    const heights = tree.parts.map((part) => heightOf(part, measure))
    const stubs = tree.parts.map((part, i) => (i && stubbed(part) ? STUB * measure.y : 0))
    const spare = y1 - y0 - gap * (heights.length - 1) - sum(heights) - sum(stubs)
    const shares = heights.map((height) => Math.max(height - measure.level, 0) + 1)
    let y = y0
    tree.parts.forEach((part, i) => {
      y += stubs[i]
      const end = y + heights[i] + (spare * shares[i]) / sum(shares)
      let inset = 0
      if (part.kind === 'leaf' && BOXED.has(plain(part.component))) inset = Math.max(0, Math.min(0.42 * measure.x, (x1 - x0 - widthOf(part, measure)) / 2))
      if (part.kind === 'leaf' && SLIM.has(plain(part.component))) inset = Math.max(0, (x1 - x0 - Math.max(widthOf(part, measure) * 1.12, (end - y) * 1.05)) / 2)
      put(part, [x0 + inset, y, x1 - inset, end], measure, out)
      y = end + gap
    })
  }
}
