/*
 * The page as one thin sheet, pleated. The page itself is the open sheet: a fold line says where it turns back, and
 * how deep the strip is that turns back. As much again lies under the panel above, so a pleat hides twice its depth
 * and the page closes over it. What is printed in there shows through the paper.
 */

import { RATIO_SIZES, type RatioId } from '../tools/ratios'

export interface FoldLine {
  /** The fold, canvas px from the open sheet's top. */
  at: number
  /** The strip that turns back under the panel above it, canvas px. */
  depth: number
}

export interface FoldValues {
  /** Down the sheet. */
  lines: FoldLine[]
  /** 0 open, 1 closed: the strips turn half round. */
  amount: number
  /** How much light the paper itself throws back: a thin sheet lets more of what lies under it through. */
  thickness: number
  /** What the sheet lies on. */
  ground: string
}

export const FOLD_AMOUNT = { min: 0, max: 1, step: 0.01, value: 1 }
export const FOLD_THICKNESS = { min: 0.1, max: 0.7, step: 0.01, value: 0.25 }
export const FOLD_GROUND = '#08060a'
/** Pleats on one sheet, and the least depth of one. The shader holds as many panels as this makes. */
export const FOLD_LINES = 4
export const FOLD_DEPTH = 40
/** Between the open sheet and the canvas's edge, as a share of its short side. */
const ROOM = 0.05

interface Size {
  width: number
  height: number
}

/** Why a line cannot follow the ones above it on a sheet of this height, or undefined when it can. */
export function foldProblem(lines: readonly FoldLine[], { at, depth }: FoldLine, height: number): 'shallow' | 'above' | 'below' | undefined {
  const last = lines.at(-1)
  if (!(depth >= FOLD_DEPTH)) return 'shallow'
  // The strip hides under the panel above it, and lies on the panel below.
  if (!(at - (last ? last.at + last.depth : 0) >= depth)) return 'above'
  // A fold still under the pleat above would show nothing, or stick out past the foot of a closed sheet.
  if (last && !(at >= last.at + 2 * last.depth)) return 'above'
  if (!(at + 2 * depth <= height)) return 'below'
  return undefined
}

/** The lines a sheet can be folded along, down the sheet; what does not fit is left out. */
export function fitFolds(lines: readonly FoldLine[], height: number): FoldLine[] {
  return [...lines]
    .sort((a, b) => a.at - b.at)
    .reduce<FoldLine[]>((kept, line) => (kept.length < FOLD_LINES && !foldProblem(kept, line, height) ? [...kept, line] : kept), [])
}

/** A line for a sheet that has these: in the middle of the tallest panel, as deep as a sixth of it. */
export function nextFold(lines: readonly FoldLine[], height: number): FoldLine | undefined {
  if (lines.length >= FOLD_LINES) return undefined
  const edges = [0, ...lines.map(({ at, depth }) => at + depth), height]
  const ends = [...lines.map(({ at }) => at), height]
  const spots = ends.map((end, index) => {
    // The top of a panel under a pleat is hidden: a new fold keeps clear of it.
    const from = edges[index] + (lines[index - 1]?.depth ?? 0)
    return { from, tall: end - from }
  })
  const { from, tall } = spots.reduce((a, b) => (b.tall > a.tall ? b : a))
  const line = { at: Math.round(from + tall / 3), depth: Math.round(tall / 6) }
  return fitFolds([...lines, line], height).length > lines.length ? line : undefined
}

/** One stretch of the sheet between two folds, as it lies on the page. */
export interface Panel {
  /** Where it starts on the open sheet, and how long it is. */
  from: number
  length: number
  /** Where that start lies on the folded page, from the sheet's top edge, and which way the panel runs: 1 down, -1 turned back. */
  y: number
  run: number
  /** How far its start lies under the top panel, and how much deeper it gets along its length. */
  z: number
  fall: number
}

/** The sheet's panels, seen from above, the nearest first. */
export function foldPanels({ lines, amount }: Pick<FoldValues, 'lines' | 'amount'>, height: number): { panels: Panel[]; top: number; tall: number } {
  const turn = Math.PI * amount
  // Half round to the last digit, so a closed pleat lies flat.
  const back = { run: amount === 1 ? -1 : Math.cos(turn), fall: amount === 1 || amount === 0 ? 0 : Math.sin(turn) }
  const panels: Panel[] = []
  let [from, y, z] = [0, 0, 0]
  const add = (to: number, { run, fall }: { run: number; fall: number }) => {
    const length = to - from
    panels.push({ from, length, y, run, z, fall })
    from = to
    y += length * run
    z += length * fall
  }
  for (const { at, depth } of lines) {
    add(at, { run: 1, fall: 0 })
    add(at + depth, back)
  }
  add(height, { run: 1, fall: 0 })
  const ends = panels.flatMap((panel) => [panel.y, panel.y + panel.length * panel.run])
  const top = Math.min(...ends)
  return { panels, top, tall: Math.max(...ends) - top }
}

/** The same panels with the sheet turned over top to bottom: the last lies nearest, and what ran down runs up. */
export function turnOver({ panels, top, tall }: ReturnType<typeof foldPanels>): ReturnType<typeof foldPanels> {
  return { panels: panels.map((panel) => ({ ...panel, y: 2 * top + tall - panel.y, run: -panel.run, z: -panel.z, fall: -panel.fall })).reverse(), top, tall }
}

/** The open sheet's size on the page, as a share: it keeps some of the ground around it. */
export const foldScale = ({ width, height }: Size) => 1 - (2 * ROOM * Math.min(width, height)) / Math.max(width, height)

/** The point of the open sheet that shows at a point of the page; undefined beside the sheet. */
export function sheetPoint(fold: FoldValues, size: Size, point: { x: number; y: number }): { x: number; y: number } | undefined {
  const { panels, top, tall } = foldPanels(fold, size.height)
  const scale = foldScale(size)
  const x = (point.x - size.width / 2) / scale + size.width / 2
  const y = (point.y - size.height / 2) / scale + tall / 2 + top
  if (x < 0 || x > size.width) return undefined
  for (const { from, length, y: start, run } of panels) {
    const along = (y - start) / run
    if (Math.abs(run) > 0.01 && along >= 0 && along <= length) return { x, y: from + along }
  }
  return undefined
}

/** Where an element is cut in two: at the first fold through its box, its lower part below what the pleat hides. */
export function splitOf(fold: Pick<FoldValues, 'lines'> | undefined, box: { y: number; h: number }): { at: number; gap: number } | undefined {
  const line = fold?.lines.find(({ at }) => at > box.y && at < box.y + box.h)
  return line && { at: line.at, gap: 2 * line.depth }
}

const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)

/** The folds as they lie on the side in view: turned over top to bottom, a pleat's inner fold comes first. */
export const foldsOn = <T extends Pick<FoldValues, 'lines'>>(fold: T | undefined, side: 'front' | 'back' | undefined, height: number): T | undefined =>
  fold && side === 'back' ? { ...fold, lines: fold.lines.map(({ at, depth }) => ({ at: height - at - depth, depth })).reverse() } : fold

/** Where a folded sheet lies on its own canvas. */
export function foldedBox(fold: Pick<FoldValues, 'lines' | 'amount'>, size: Size) {
  const scale = foldScale(size)
  const [w, h] = [size.width * scale, foldPanels(fold, size.height).tall * scale]
  return { x: (size.width - w) / 2, y: (size.height - h) / 2, w, h }
}

/** Where a page that lies on another as a sheet is on its own canvas; one without folds is a single sheet. */
export const lyingBox = ({ fold, canvas }: { fold?: Pick<FoldValues, 'lines' | 'amount'>; canvas: RatioId }) => foldedBox(fold ?? { lines: [], amount: 0 }, RATIO_SIZES[canvas])

/** How a sheet lies: its back up, print on its back, nothing drawn around it. */
export interface FoldLies {
  flip?: boolean
  back?: boolean
  clear?: boolean
  /** Black on white: the paper's and the ink's colours are left out. */
  mono?: boolean
}

/** What the shader is given. `sheet` is the bare paper's colour; a dark page is ink on a white sheet. */
export function foldUniforms(fold: FoldValues, page: Size & { sheet: string }, { flip, back, clear, mono }: FoldLies = {}): Record<string, number[]> {
  const lying = foldPanels(fold, page.height)
  const { panels, top, tall } = flip ? turnOver(lying) : lying
  const sheet = channels(page.sheet)
  const light = 0.299 * sheet[0] + 0.587 * sheet[1] + 0.114 * sheet[2]
  const rows = <T,>(of: (panel: Panel) => T[], none: T) => Array.from({ length: 2 * FOLD_LINES + 1 }, (_, index) => (panels[index] ? of(panels[index]) : [none, none, none, none])).flat()
  return {
    uPage: [page.width, page.height],
    uSheet: light > 0.55 ? sheet : [1, 1, 1],
    uGround: channels(fold.ground),
    uPlace: [foldScale(page), top, tall, panels.length],
    uFold: [fold.thickness, fold.amount > 0.5 ? 1 : 0],
    uLies: [flip ? 1 : 0, back ? 1 : 0, clear ? 1 : 0, mono ? 1 : 0],
    uPanels: rows(({ y, run, length, from }) => [y, run, length, from], 0),
    uDepths: rows(({ z, fall }) => [z, fall, 0, 0], 0),
  }
}

/** How far a line's two numbers can go, one at a time, with the others where they are. */
export function foldRanges(lines: readonly FoldLine[], index: number, height: number): { at: [number, number]; depth: [number, number] } {
  const { at, depth } = lines[index]
  const [above, below] = [lines[index - 1], lines[index + 1]]
  const top = above ? above.at + above.depth : 0
  return {
    at: [Math.max(top + depth, above ? above.at + 2 * above.depth : 0), Math.min(height - 2 * depth, below ? Math.min(below.at - below.depth - depth, below.at - 2 * depth) : Infinity)],
    depth: [FOLD_DEPTH, Math.min(at - top, (height - at) / 2, below ? Math.min(below.at - below.depth - at, (below.at - at) / 2) : Infinity)],
  }
}
