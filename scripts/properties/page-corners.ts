import { CURVES } from '../../src/motion/curves'
import { cornersAt, cornersTarget, formatCorners, formatShift, moveTarget, writeTimeline } from '../../src/page/motion'
import { resolvePage } from '../../src/page/resolve'
import { changeSegments, cornersHome, describe, opensSegment, presetSegment, readSegments, setSegments } from '../../src/page/segments'
import type { AxisPage, ResolvedPage, ResolvedShape } from '../../src/page/types'
import { parsePath, pathBounds, type PathPoint, type Segment } from '../../src/shape/path'
import { closedOnto, CORNERS, EDGES, FLAT, isClosed, pullShape, type Corners } from '../../src/shape/warp'
import { tools } from '../../src/tools'
import { addTrack, emptyTimeline, frameCount, setTimelineEase } from '../../src/tools/timeline'
import { assert, fc, holds, type Property } from './harness'

const share = fc.integer({ min: -150, max: 150 }).map((value) => value / 100)
const corner = fc.record({ x: share, y: share })
const pulled = fc.tuple(corner, corner, corner, corner) as fc.Arbitrary<Corners>
const n = fc.integer({ min: 0, max: 1000 })
const point = fc.tuple(n, n).map((pair) => pair.join(' '))
/** Closed outlines of lines and curves. */
const outline = fc.tuple(point, fc.array(fc.oneof(point.map((to) => `L${to}`), fc.tuple(point, point, point).map((points) => `C${points.join(' ')}`)), { minLength: 2, maxLength: 6 })).map(([start, rest]) => `M${start}${rest.join('')}Z`)
const shapeOf = (d: string): ResolvedShape => ({ parts: [{ d, fill: 'ink', width: 1, round: false, evenodd: false }], box: pathBounds([parsePath(d)!]) })

/** Points along an outline, `count` for each piece, a close being one. */
function walk(segments: Segment[], count: (segment: Segment) => number): PathPoint[] {
  let [at, start]: PathPoint[] = [{ x: 0, y: 0 }, { x: 0, y: 0 }]
  return segments.flatMap((segment) => {
    const from = at
    at = segment.to === 'Z' ? start : segment.points.at(-1)!
    if (segment.to === 'M') start = at
    if (segment.to === 'M') return []
    const [one, two] = segment.to === 'C' ? segment.points : [from, at]
    const steps = count(segment)
    return Array.from({ length: steps }, (_, i) => {
      const t = (i + 1) / steps
      if (segment.to !== 'C') return { x: from.x + (at.x - from.x) * t, y: from.y + (at.y - from.y) * t }
      const mix = (key: 'x' | 'y') => from[key] * (1 - t) ** 3 + 3 * one[key] * t * (1 - t) ** 2 + 3 * two[key] * t * t * (1 - t) + at[key] * t ** 3
      return { x: mix('x'), y: mix('y') }
    })
  })
}

const alike = (a: Corners, b: Corners) => a.every(({ x, y }, i) => Math.abs(x - b[i].x) < 1e-9 && Math.abs(y - b[i].y) < 1e-9)
const still: AxisPage = { format: 'axis/2', elements: [{ id: 'a', shape: [{ d: 'M100 100H500V900H100Z' }] }] }
function read(page: AxisPage): ResolvedPage {
  const resolved = resolvePage(page, tools)
  assert('elements' in resolved && !resolved.issues.length, `the page is read with issues: ${JSON.stringify(resolved.issues)}`)
  return resolved as ResolvedPage
}

export const properties: Property[] = [
  {
    name: 'page corners: every point of a pulled shape lies where its place between the corners says',
    fix: 'no past bug: written with the corners track',
    check: () =>
      holds(fc.record({ d: outline, corners: pulled }), 400, ({ d, corners }) => {
        const shape = shapeOf(d)
        const { x, y, w, h } = shape.box
        if (w < 20 || h < 20) return
        const placed = corners.map((by, i) => ({ x: x + (CORNERS[i].x + by.x) * w, y: y + (CORNERS[i].y + by.y) * h }))
        const drawn = walk(parsePath(pullShape(shape, corners).parts[0].d)!, () => 160)
        for (const from of walk(parsePath(d)!, ({ to }) => (to === 'C' ? 8 : 4))) {
          const [s, t] = [(from.x - x) / w, (from.y - y) / h]
          const mix = (key: 'x' | 'y') => (1 - t) * ((1 - s) * placed[0][key] + s * placed[1][key]) + t * ((1 - s) * placed[3][key] + s * placed[2][key])
          const to = { x: mix('x'), y: mix('y') }
          let off = Infinity
          // From the outline as short lines: two points of it may be far apart where it is pulled long.
          drawn.forEach((q, i) => {
            const p = drawn[(i + drawn.length - 1) % drawn.length]
            const [dx, dy] = [q.x - p.x, q.y - p.y]
            const u = Math.min(1, Math.max(0, ((to.x - p.x) * dx + (to.y - p.y) * dy) / (dx * dx + dy * dy || 1)))
            off = Math.min(off, Math.hypot(p.x + u * dx - to.x, p.y + u * dy - to.y))
          })
          assert(off < 2, `a point is ${off.toFixed(2)} px off the outline`)
        }
      }),
  },
  {
    name: 'page corners: a shape opens from an edge and closes onto one, rests as it was in between, and the file keeps it',
    fix: 'no past bug: written with the corners track',
    check: () =>
      holds(fc.record({ home: fc.oneof(fc.constant(FLAT), pulled), from: fc.constantFrom(...EDGES), onto: fc.constantFrom(...EDGES), ease: fc.constantFrom(...CURVES) }), 500, ({ home, from, onto, ease }) => {
        if (EDGES.some((edge) => isClosed(home) || formatCorners(closedOnto(home, edge)) === formatCorners(home))) return
        const empty = setTimelineEase(emptyTimeline(), ease)
        const count = frameCount(empty)
        const made = setTimelineEase(setSegments(empty, 'a', [opensSegment('a', 'in', from, [4, 24], home), opensSegment('a', 'out', onto, [80, 100], home)]), ease)
        const { timeline } = read({ ...still, timeline: writeTimeline(made) })
        assert(JSON.stringify(writeTimeline(timeline)) === JSON.stringify(writeTimeline(made)), 'reading what was written gives another timeline')
        const [came, left] = readSegments(timeline, 'a')
        assert(describe(came).kind === 'in' && describe(left).kind === 'out', 'the ways are told as others')
        assert(formatCorners(closedOnto(home, describe(came).opens!)) === formatCorners(closedOnto(home, from)), 'the way in is told as from another edge')
        for (let frame = 24; frame <= 80; frame += 7) assert(alike(cornersAt(timeline, 'a', frame / count)!, home), `at frame ${frame} it does not rest`)
        for (const frame of [0, 4, 100, count - 1]) assert(isClosed(cornersAt(timeline, 'a', frame / count)!), `at frame ${frame} some of it shows`)
        assert(formatCorners(cornersHome(timeline, 'a', came.b)) === formatCorners(home), 'its home is another')
      }),
  },
  {
    name: 'page corners: a spring swings a shape past its end, but never through the edge it closes onto',
    fix: 'a shape folding onto an edge with the spring curve came out on the other side of it',
    check: () =>
      holds(fc.record({ edge: fc.constantFrom(...EDGES), ease: fc.constantFrom(...CURVES), a: fc.integer({ min: 0, max: 40 }), long: fc.integer({ min: 4, max: 60 }) }), 300, ({ edge, ease, a, long }) => {
        const empty = setTimelineEase(emptyTimeline(), ease)
        const count = frameCount(empty)
        const made = setTimelineEase(setSegments(empty, 'a', [opensSegment('a', 'out', edge, [a, a + long], FLAT)]), ease)
        const { shape } = read(still).elements[0] as { shape: ResolvedShape }
        for (let frame = a; frame <= a + long; frame += 1) {
          const { x, y, w, h } = pullShape(shape, cornersAt(made, 'a', frame / count)!).box
          const past = edge === 'left' ? shape.box.x - x : edge === 'right' ? x + w - shape.box.x - shape.box.w : edge === 'top' ? shape.box.y - y : y + h - shape.box.y - shape.box.h
          assert(past < 0.02, `at frame ${frame} it stands ${past.toFixed(2)} px past the edge`)
        }
      }),
  },
  {
    name: 'page corners: a shape pulled as far as a key goes still opens from every edge',
    fix: 'the closed end was a box further out than a key may hold, and the entrance was dropped',
    check: () =>
      holds(fc.record({ x: fc.constantFrom(-20, 20), y: fc.constantFrom(-20, 20), i: fc.integer({ min: 0, max: 3 }), edge: fc.constantFrom(...EDGES) }), 60, ({ x, y, i, edge }) => {
        const home = FLAT.map((rest, at) => (at === i ? { x, y } : rest)) as unknown as Corners
        const { timeline } = read({ ...still, timeline: writeTimeline(setSegments(emptyTimeline(), 'a', [opensSegment('a', 'in', edge, [0, 20], home)])) })
        assert(isClosed(cornersAt(timeline, 'a', 0)!) && alike(cornersAt(timeline, 'a', 0.5)!, home), 'it does not open')
      }),
  },
  {
    name: 'page corners: another entrance, or none, leaves an element where the first one took it',
    fix: 'choosing another entrance dropped the place a hand had keyed',
    check: () =>
      holds(fc.record({ home: pulled, x: fc.integer({ min: -400, max: 400 }), y: fc.integer({ min: -400, max: 400 }), keep: fc.boolean() }), 300, ({ home, x, y, keep }) => {
        const rest = { position: { x, y }, scale: 1, rotate: 0, opacity: 1 }
        const fade = presetSegment('a', 'in', 'fade', [0, 20], rest, 0)
        const change = (segment: ReturnType<typeof readSegments>[number]) => {
          const made = setSegments(emptyTimeline(), 'a', [segment])
          return changeSegments(made, [{ row: 'a', index: 0, segment: keep ? fade : undefined }])
        }
        const risen = change(presetSegment('a', 'in', 'rise', [0, 20], rest, 96))
        const track = (of: typeof risen, target: string) => of.tracks.find((item) => item.target === target)?.keys.map(({ value }) => value)
        assert(JSON.stringify(track(risen, moveTarget('a', 'position'))) === (x || y ? JSON.stringify([formatShift({ x, y })]) : undefined), `the place is ${track(risen, moveTarget('a', 'position'))}`)
        if (isClosed(home)) return
        const opened = change(opensSegment('a', 'in', 'top', [0, 20], home))
        const flat = formatCorners(home) === formatCorners(FLAT) || formatCorners(closedOnto(home, 'top')) === formatCorners(home)
        assert(flat || JSON.stringify(track(opened, cornersTarget('a'))) === JSON.stringify([formatCorners(home)]), 'the corners are back where they were drawn')
        // A constant pull that no move touches stays through both.
        const held = addTrack(setSegments(emptyTimeline(), 'a', [fade]), { target: cornersTarget('a'), keys: [{ t: 0, value: formatCorners(home), ease: 'smooth' }] })
        assert(track(changeSegments(held, [{ row: 'a', index: 0 }]), cornersTarget('a'))?.length === 1, 'a pull without a move is gone')
        // A row that is held still stays so: what is left behind moves nothing either.
        const entered = setSegments(emptyTimeline(), 'a', [presetSegment('a', 'in', 'rise', [0, 20], rest, 96)])
        const muted = { ...entered, tracks: entered.tracks.map((item) => ({ ...item, muted: true })) }
        assert(changeSegments(muted, [{ row: 'a', index: 0, segment: keep ? fade : undefined }]).tracks.every((item) => item.muted), 'a held element moves')
      }),
  },
]
