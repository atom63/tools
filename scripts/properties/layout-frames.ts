import { addElement, backTo, commit, duplicateElement, emptyPage, moveElement, redo, refitFrames, removeElement, setFrame, shiftElement, startHistory, undo, type History } from '../../src/layout-editor/document'
import { catchDrag, drawFrame, frameAt, freeFrame, growFrame, HANDLES, moveFrame, onGrid, pinch, resizeFrame, roomFor, snapFrame, turnBack, turnBy } from '../../src/layout-editor/frames'
import { regrid } from '../../src/layout-editor/regrid'
import { frameRect, GRID_RANGES, pageGrid, type PageGrid } from '../../src/page/grid'
import { resolvePage } from '../../src/page/resolve'
import type { AxisPage, Frame } from '../../src/page/types'
import { tools } from '../../src/tools'
import { RATIO_IDS, RATIO_SIZES } from '../../src/tools/ratios'
import { assert, fc, holds, type Property } from './harness'

const settings = fc.record({
  columns: fc.integer({ min: GRID_RANGES.columns[0], max: GRID_RANGES.columns[1] }),
  rows: fc.option(fc.integer({ min: GRID_RANGES.rows[0], max: 24 }), { nil: undefined }),
  margin: fc.integer({ min: 0, max: 200 }),
  gutter: fc.integer({ min: 0, max: 40 }),
  bleed: fc.integer({ min: GRID_RANGES.bleed[0], max: GRID_RANGES.bleed[1] }),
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
  {
    name: 'layout frames: what two fingers hold stays under them, and a right angle nearby is taken',
    fix: 'no past bug: written with the touch gestures',
    check: () => {
      const spots = fc.record({ x: fc.integer({ min: 0, max: 1600 }), y: fc.integer({ min: 0, max: 2000 }) })
      return holds(fc.record({ from: fc.tuple(spots, spots), to: fc.tuple(spots, spots), centre: spots, rotate: fc.integer({ min: -180, max: 180 }) }), 1000, ({ from, to, centre, rotate }) => {
        const [a, b] = from
        const [c, d] = to
        if (Math.hypot(b.x - a.x, b.y - a.y) < 40 || Math.hypot(d.x - c.x, d.y - c.y) < 40) return
        const { scale, turn, by } = pinch(from, to, centre, rotate, [0.001, 1000])
        // The place on the thing that the second finger took, after the pinch.
        const arm = turnBack({ x: (b.x - centre.x) * scale, y: (b.y - centre.y) * scale }, -turn)
        const off = Math.hypot(centre.x + by.x + arm.x - d.x, centre.y + by.y + arm.y - d.y)
        // A turn is off by no more than the catch, seen from the other finger.
        assert(off <= 2 * Math.sin((4.01 * Math.PI) / 360) * Math.hypot(d.x - c.x, d.y - c.y) + 1e-6, `the second finger is ${off} px off`)
        assert(Number.isInteger(rotate + turn), `turned to ${rotate + turn}`)
        const right = Math.abs((rotate + turn) % 90)
        assert(right === 0 || (right > 3.4 && right < 86.6), `left ${right} off a right angle`)
      })
    },
  },
  {
    name: 'layout frames: a frame grown by fingers keeps its middle, and room for the words that filled it',
    fix: 'no past bug: written with the touch gestures',
    check: () =>
      holds(fc.record({ x: fc.integer({ min: -500, max: 1500 }), y: fc.integer({ min: -500, max: 1500 }), w: fc.integer({ min: 8, max: 1600 }), h: fc.integer({ min: 8, max: 1600 }), scale: fc.integer({ min: 5, max: 800 }), by: points }), 1000, ({ x, y, w, h, scale, by }) => {
        const next = growFrame({ x, y, w, h }, scale / 100, by)
        assert(next.w >= (w * scale) / 100 - 1e-9 && next.h >= (h * scale) / 100 - 1e-9, `${w} x ${h} at ${scale}% is ${next.w} x ${next.h}`)
        assert(Math.abs(next.x + next.w / 2 - (x + w / 2 + by.x)) <= 0.5 && Math.abs(next.y + next.h / 2 - (y + h / 2 + by.y)) <= 0.5, 'its middle moved')
      }),
  },
  {
    name: 'layout frames: a drag that catches goes no further than its reach, and lies on the lines it names',
    fix: 'no past bug: written with the touch gestures',
    check: () =>
      holds(fc.record({ made: grids, x: fc.integer({ min: -200, max: 1600 }), y: fc.integer({ min: -200, max: 1600 }), w: fc.integer({ min: 8, max: 1600 }), h: fc.integer({ min: 8, max: 1600 }), by: points, reach: fc.integer({ min: 0, max: 60 }) }), 1000, ({ made: { grid, ratio }, x, y, w, h, by, reach }) => {
        const met = catchDrag(grid, RATIO_SIZES[ratio], { x, y, w, h }, by, reach)
        assert(Math.abs(met.by.x - by.x) <= reach + 1e-9 && Math.abs(met.by.y - by.y) <= reach + 1e-9, 'it jumps further than its reach')
        for (const { along, at } of met.caught) {
          const [start, long] = along === 'x' ? [x + met.by.x, w] : [y + met.by.y, h]
          assert([start, start + long / 2, start + long].some((edge) => Math.abs(edge - at) < 1e-6), `nothing of it is at ${along} ${at}`)
        }
        assert(met.caught.length > 0 || same(met.by, by), 'it moved without catching')
      }),
  },
  {
    name: 'layout document: an element moved in the list lands at its place there, and nothing else changes order',
    fix: 'no past bug: written with the list that is dragged',
    check: () =>
      holds(fc.record({ sides: fc.array(fc.boolean(), { minLength: 1, maxLength: 9 }), pick: fc.nat(99), to: fc.integer({ min: -3, max: 12 }) }), 500, ({ sides, pick, to }) => {
        const page = { ...emptyPage(), elements: sides.map((back, i) => ({ id: `t${i}`, text: `${i}`, ...(back ? { side: 'back' as const } : {}) })) }
        const listed = page.elements.filter((_, i) => sides[i] === sides[pick % sides.length]).map(({ id }) => id)
        const id = page.elements[pick % sides.length].id
        const next = moveElement(page, id, to, listed)
        const after = next.elements.map((element) => element.id)
        const shown = after.filter((item) => listed.includes(item))
        assert(shown.indexOf(id) === Math.min(listed.length - 1, Math.max(0, to)), `${id} is at ${shown.indexOf(id)}, not ${to}`)
        assert(same(shown.filter((item) => item !== id), listed.filter((item) => item !== id)), 'the others changed order')
        assert(page.elements.every((element, i) => listed.includes(element.id) || after[i] === element.id), 'an element of the other side moved')
      }),
  },
  {
    name: 'layout document: what is given up is gone with one press, the steps before it stay, and redo has it still',
    fix: 'the cross of a tool on a phone was one more step, and undo after it brought back what was given up',
    check: () =>
      holds(fc.record({ before: fc.integer({ min: 0, max: 6 }), since: fc.integer({ min: 0, max: 6 }) }), 100, ({ before, since }) => {
        const run = (history: History, count: number) => Array.from({ length: count }).reduce<History>((now) => commit(now, { ...now.page }), history)
        const start = run(startHistory(emptyPage()), before)
        const done = run(start, since)
        const back = backTo(done, start.page)
        assert(back.page === start.page && back.past.length === before, `${back.past.length} steps back are left of ${before}`)
        assert(Array.from({ length: since }).reduce<History>(redo, back).page === done.page, 'redo does not bring it back')
      }),
  },
]
