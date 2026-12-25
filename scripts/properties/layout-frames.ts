import { addElement, commit, duplicateElement, emptyPage, redo, refitFrames, removeElement, setFrame, shiftElement, startHistory, undo } from '../../src/layout-editor/document'
import { drawFrame, frameAt, freeFrame, HANDLES, moveFrame, onGrid, resizeFrame, roomFor, snapFrame, turnBack, turnBy } from '../../src/layout-editor/frames'
import { regrid } from '../../src/layout-editor/regrid'
import { frameRect, GRID_RANGES, pageGrid, type PageGrid } from '../../src/page/grid'
import { resolvePage } from '../../src/page/resolve'
import type { AxisPage, Frame } from '../../src/page/types'
import { tools } from '../../src/tools'
import { RATIO_IDS } from '../../src/tools/ratios'
import { assert, fc, holds, type Property } from './harness'

const settings = fc.record({
  columns: fc.integer({ min: GRID_RANGES.columns[0], max: GRID_RANGES.columns[1] }),
  rows: fc.option(fc.integer({ min: GRID_RANGES.rows[0], max: 24 }), { nil: undefined }),
  margin: fc.integer({ min: 0, max: 200 }),
  gutter: fc.integer({ min: 0, max: 40 }),
})
const grids = fc
  .record({ ratio: fc.constantFrom(...RATIO_IDS), settings })
  .map(({ ratio, settings }) => ({ ratio, settings, grid: pageGrid(ratio, settings) }))
  .filter((made): made is typeof made & { grid: PageGrid } => !!made.grid)
const points = fc.record({ x: fc.integer({ min: -4000, max: 6000 }), y: fc.integer({ min: -4000, max: 6000 }) })
/** A frame on a grid from four shares of it. */
const shares = fc.tuple(fc.nat(999), fc.nat(999), fc.nat(999), fc.nat(999))
function pickFrame({ columns, rows }: PageGrid, [a, b, c, d]: [number, number, number, number]) {
  const span = (from: number, to: number, count: number): [number, number] => {
    const [one, two] = [1 + (from % count), 1 + (to % count)]
    return [Math.min(one, two), Math.max(one, two)]
  }
  return { columns: span(a, b, columns), rows: span(c, d, rows) }
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const inside = (grid: PageGrid, frame: Frame) => {
  if (!onGrid(frame)) return false
  const ok = ([from, to]: [number, number], count: number) => Number.isInteger(from) && Number.isInteger(to) && from >= 1 && from <= to && to <= count
  return ok(frame.columns, grid.columns) && ok(frame.rows, grid.rows)
}

export const properties: Property[] = [
  {
    name: 'layout frames: whatever the hand does on the grid stays on whole columns and rows of it',
    fix: 'no past bug: written with the layout editor',
    check: () =>
      holds(fc.record({ made: grids, shares, from: points, to: points, handle: fc.constantFrom(...HANDLES), size: fc.integer({ min: 1, max: 60 }) }), 1000, ({ made: { grid }, shares, from, to, handle, size }) => {
        const frame = pickFrame(grid, shares)
        const by = { x: to.x - from.x, y: to.y - from.y }
        for (const [what, next] of Object.entries({
          drawn: drawFrame(grid, from, to),
          clicked: frameAt(grid, from, size, size),
          snapped: snapFrame(grid, { ...from, w: size * 40, h: size * 40 }),
          moved: moveFrame(grid, frame, by),
          resized: resizeFrame(grid, frame, handle, by),
        }))
          assert(inside(grid, next), `${what} frame leaves the grid: ${JSON.stringify(next)}`)
      }),
  },
  {
    name: 'layout frames: something new goes on whole cells, over nothing while a block of two by two is free, and no larger free block exists',
    fix: 'without margin or gutter, rounding made a cell touching a taken one count as taken',
    check: () =>
      holds(fc.record({ made: grids, taken: fc.array(shares, { maxLength: 5 }) }), 300, ({ made: { grid }, taken }) => {
        const frames = taken.map((share) => pickFrame(grid, share))
        const room = roomFor(grid, frames.map((frame) => frameRect(grid, frame)))
        assert(inside(grid, room) && onGrid(room), `room leaves the grid: ${JSON.stringify(room)}`)
        const clear = (at: typeof room) => !frames.some(({ columns, rows }) => columns[0] <= at.columns[1] && columns[1] >= at.columns[0] && rows[0] <= at.rows[1] && rows[1] >= at.rows[0])
        const area = ({ columns, rows }: typeof room) => (columns[1] - columns[0] + 1) * (rows[1] - rows[0] + 1)
        const [wide, high] = [Math.min(2, grid.columns), Math.min(2, grid.rows)]
        let free = false
        for (let left = 1; left <= grid.columns - wide + 1; left += 1)
          for (let top = 1; top <= grid.rows - high + 1; top += 1) free ||= clear({ columns: [left, left + wide - 1], rows: [top, top + high - 1] })
        // A page with no such block gives its middle, over what is there or not.
        if (!free) return
        assert(clear(room), 'room is taken while a block is free')
        const grown = (['columns', 'rows'] as const).flatMap((key) => [
          { ...room, [key]: [room[key][0] - 1, room[key][1]] },
          { ...room, [key]: [room[key][0], room[key][1] + 1] },
        ])
        for (const next of grown) assert(!inside(grid, next) || !clear(next), `room could be larger than ${area(room)} cells: ${JSON.stringify(next)}`)
      }),
  },
  {
    name: 'layout frames: a move keeps the size, a stretch keeps the opposite edges, no move changes nothing',
    fix: 'no past bug: written with the layout editor',
    check: () =>
      holds(fc.record({ made: grids, shares, by: points, handle: fc.constantFrom(...HANDLES), free: fc.boolean() }), 1000, ({ made: { grid }, shares, by, handle, free }) => {
        const start = pickFrame(grid, shares)
        const frame = free ? freeFrame(grid, start) : start
        const [a, moved, sized] = [frameRect(grid, frame), frameRect(grid, moveFrame(grid, frame, by)), frameRect(grid, resizeFrame(grid, frame, handle, by))]
        const near = (one: number, two: number) => Math.abs(one - two) < 1e-6
        assert(near(a.w, moved.w) && near(a.h, moved.h), 'a move changed the size')
        if (handle.x >= 0) assert(near(a.x, sized.x), 'the start edge moved')
        if (handle.x <= 0) assert(near(a.x + a.w, sized.x + sized.w), 'the end edge moved')
        if (handle.y >= 0) assert(near(a.y, sized.y), 'the top edge moved')
        if (handle.y <= 0) assert(near(a.y + a.h, sized.y + sized.h), 'the bottom edge moved')
        const none = { x: 0, y: 0 }
        assert(same(moveFrame(grid, frame, none), frame) && same(resizeFrame(grid, frame, handle, none), frame), 'a drag of nothing changed the frame')
      }),
  },
  {
    name: 'layout frames: a frame that left the grid comes back to the same columns and rows',
    fix: 'no past bug: written with the layout editor',
    check: () =>
      holds(fc.record({ made: grids, shares }), 500, ({ made: { grid }, shares }) => {
        const frame = pickFrame(grid, shares)
        assert(same(snapFrame(grid, frameRect(grid, frame)), frame), 'from its exact box')
        // Rounded to whole px, on cells large enough for a px not to matter.
        if (Math.min(grid.cell.w, grid.cell.h) > 8) assert(same(snapFrame(grid, frameRect(grid, freeFrame(grid, frame))), frame), 'from its box in whole px')
      }),
  },
  {
    name: 'layout frames: a turn is kept from -180 to 180 and undone by turning back',
    fix: 'no past bug: written with the layout editor',
    check: () =>
      holds(fc.record({ point: points, from: points, to: points, start: fc.integer({ min: -180, max: 180 }), free: fc.boolean() }), 500, ({ point, from, to, start, free }) => {
        const turned = turnBy(start, { x: 0, y: 0 }, from, to, free)
        assert(turned >= -180 && turned < 180 && !Object.is(turned, -0) && turned % (free ? 1 : 15) === 0, `turned to ${turned}`)
        const back = turnBack(turnBack(point, turned), -turned)
        assert(Math.hypot(back.x - point.x, back.y - point.y) < 1e-6, 'turning back does not undo a turn')
      }),
  },
  {
    name: 'layout document: any run of edits leaves a page that opens without a complaint, and undo walks all of it back',
    fix: 'no past bug: written with the layout editor',
    check: () => {
      const step = fc.record({ kind: fc.constantFrom('text', 'tool', 'remove', 'copy', 'near', 'far', 'frame', 'regrid'), at: fc.nat(20), shares, made: grids })
      return holds(fc.array(step, { maxLength: 14 }), 150, (steps) => {
        let history = startHistory(emptyPage())
        const seen: AxisPage[] = [history.page]
        for (const { kind, at, shares, made } of steps) {
          const { page } = history
          const grid = pageGrid(page.canvas ?? '4:5', page.grid)!
          const frame = pickFrame(grid, shares)
          const id = page.elements[at % Math.max(1, page.elements.length)]?.id
          let next: AxisPage
          if (kind === 'text') next = addElement(page, { id: `text-${history.past.length}`, text: 'a', frame })
          else if (kind === 'tool') next = addElement(page, { id: `tool-${history.past.length}`, tool: tools[at % tools.length].id, frame })
          else if (kind === 'regrid') next = refitFrames({ ...page, canvas: made.ratio, grid: made.settings }, made.grid)
          else if (id === undefined) continue
          else if (kind === 'remove') next = removeElement(page, id)
          else if (kind === 'copy') next = duplicateElement(page, id)
          else if (kind === 'frame') next = setFrame(page, id, frame)
          else next = shiftElement(page, id, kind === 'near' ? 1 : -1)
          history = commit(history, next)
          if (next !== page) seen.push(next)
          const { issues } = resolvePage(JSON.parse(JSON.stringify(next)), tools)
          assert(issues.length === 0, `${kind}: ${JSON.stringify(issues)}`)
        }
        for (const page of seen.toReversed().slice(1)) {
          history = undo(history)
          assert(history.page === page, 'undo skipped a page')
        }
        for (const page of seen.slice(1)) {
          history = redo(history)
          assert(history.page === page, 'redo skipped a page')
        }
      })
    },
  },
  {
    name: 'layout frames: a card with one margin all round keeps it on another canvas or grid, and one put elsewhere stays',
    fix: 'the card kept its old height on a square canvas and ran off it',
    check: () =>
      holds(fc.record({ from: grids, to: grids }), 300, ({ from, to }) => {
        const start = { ...emptyPage(), canvas: from.ratio, grid: from.settings }
        const { area } = from.grid
        const off = { ...area, w: area.w - 20 }
        const page = setFrame(addElement(addElement(start, { id: 'card', tool: 'cut-card', frame: { ...area } }), { id: 'moved', tool: 'cut-card', frame: { ...area } }), 'moved', off)
        const next = regrid(to.ratio, to.settings)(page)
        const frame = (id: string) => next.overrides?.[id]?.frame ?? next.elements.find((element) => element.id === id)!.frame
        assert(same(frame('card'), to.grid.area), `the card lies at ${JSON.stringify(frame('card'))}, not ${JSON.stringify(to.grid.area)}`)
        assert(same(frame('moved'), off), 'a card that a hand placed is moved')
      }),
  },
]
