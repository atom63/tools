import { addTravel, enterAll, partOf, restFrame, setEnd, setWay, stillPage, travelOf, turnWhole, wayOf } from '../../src/layout-editor/phoneMotion'
import { moveTarget, movesAt, setTimeline } from '../../src/page/motion'
import { describe, PRESET_IDS, readSegments } from '../../src/page/segments'
import { frameCount, setTimelineEase, TIMELINE_SECONDS, timelineEase } from '../../src/tools/timeline'
import { CURVES } from '../../src/motion/curves'
import type { AxisPage, ResolvedPage } from '../../src/page/types'
import { assert, fc, holds, type Property } from './harness'
import { IDS, near, read, still, timelines } from './page-motion'

const way = fc.constantFrom('in' as const, 'out' as const)
const preset = fc.constantFrom(...PRESET_IDS)
const id = fc.constantFrom(...IDS)
const at = ({ timeline }: ResolvedPage, of: string, frame: number) => movesAt(timeline, of, (frame % frameCount(timeline)) / frameCount(timeline))
const withTimeline = (page: ResolvedPage, timeline: ResolvedPage['timeline']): ResolvedPage => ({ ...page, timeline })

export const properties: Property[] = [
  {
    name: 'phone motion: everything that comes in with one tap is in at the frame the page rests on',
    fix: 'no past bug: written with the phone motion step',
    check: () =>
      holds(fc.record({ raw: timelines, seconds: fc.constantFrom(...TIMELINE_SECONDS), ease: fc.constantFrom(...CURVES) }), 400, ({ raw, seconds, ease }) => {
        const page = read({ ...still, timeline: { ...raw, seconds } })
        const entered = withTimeline(page, setTimelineEase(enterAll(page), ease))
        const rest = restFrame(entered)
        for (const of of IDS) {
          assert(wayOf(entered.timeline, of, 'in') && !wayOf(entered.timeline, of, 'out') && partOf(entered.timeline, of) === 'in', `${of} should come in and stay`)
          const { opacity = 1, scale = 1, position = { x: 0, y: 0 } } = at(entered, of, rest)
          assert(near(opacity, 1) && near(scale, 1) && near(position.x, 0) && near(position.y, 0), `${of} is not in its place at frame ${rest}`)
        }
        assert(raw.tracks.length > 0 || timelineEase(enterAll(page)) === 'quint-out', 'movement should start on the snappy curve')
      }),
  },
  {
    name: 'phone motion: a way in or out is the one chosen, and none takes it away',
    fix: 'no past bug: written with the phone motion step',
    check: () =>
      holds(fc.record({ raw: timelines, id, way, first: preset, second: preset }), 800, ({ raw, id: of, way: which, first, second }) => {
        let page = read({ ...still, timeline: raw })
        for (const choice of [first, second]) {
          const next = setWay(page, of, which, choice)
          if (!next) return
          page = withTimeline(page, next)
          const turn = wayOf(next, of, which)
          assert(turn && describe(turn.segment).preset === choice, `${of} should ${which} by ${choice}`)
          assert(!travelOf(next, of), 'a way in or out takes the place of a travel')
        }
        const ways = (timeline: ResolvedPage['timeline']) => readSegments(timeline, of).filter((segment) => describe(segment).kind === which).length
        assert(ways(setWay(page, of, which, undefined)!) === ways(page.timeline) - 1, 'none should take it away')
      }),
  },
  {
    name: 'phone motion: an end of a travel is where the hand puts it, and the other end stays',
    fix: 'no past bug: written with the phone motion step',
    check: () =>
      holds(fc.record({ raw: timelines, id, end: fc.constantFrom('from' as const, 'to' as const), x: fc.integer({ min: -900, max: 900 }), y: fc.integer({ min: -900, max: 900 }), scale: fc.integer({ min: 2, max: 30 }), rotate: fc.integer({ min: -170, max: 170 }) }), 800, ({ raw, id: of, end, x, y, scale, rotate }) => {
        const page = read({ ...still, timeline: raw })
        const made = addTravel(page, of)
        assert(!wayOf(made, of, 'in') && !wayOf(made, of, 'out') && partOf(made, of) === 'own', 'a travel takes the place of the ways in and out')
        const start = withTimeline(page, made)
        const { a, b } = travelOf(made, of)!.segment
        const other = end === 'from' ? b : a
        const was = at(start, of, other)
        const pose = { position: { x, y }, scale: scale / 10, rotate }
        const after = read(setEnd(setTimeline(still, made), start, of, end, pose))
        const now = at(after, of, end === 'from' ? a : b)
        assert(near(now.position?.x ?? 0, x) && near(now.position?.y ?? 0, y) && near(now.scale ?? 1, scale / 10) && near(now.rotate ?? 0, rotate), `the ${end} is not where it was put: ${JSON.stringify(now)}`)
        const then = at(after, of, other)
        assert(near(then.position?.x ?? 0, was.position?.x ?? 0) && near(then.position?.y ?? 0, was.position?.y ?? 0) && near(then.scale ?? 1, was.scale ?? 1), 'the other end moved along')
        // The same at both ends holds all the way.
        const both = read(setEnd(setTimeline(still, after.timeline), after, of, end === 'from' ? 'to' : 'from', { scale: scale / 10, rotate }))
        if (!travelOf(both.timeline, of)) return
        for (const frame of [a, b]) assert(near(at(both, of, frame).scale ?? 1, scale / 10) && near(at(both, of, frame).rotate ?? 0, rotate), `what both ends share is lost at frame ${frame}`)
      }),
  },
  {
    name: 'phone motion: the curve of the page stays when all that moves is set anew',
    fix: 'the curve went back to the first one when everything came in again, or the only thing that moved was set by hand',
    check: () =>
      holds(fc.record({ ease: fc.constantFrom(...CURVES), id, preset }), 200, ({ ease, id: of, preset: choice }) => {
        const page = read(still)
        const all = withTimeline(page, setTimelineEase(enterAll(page), ease))
        assert(timelineEase(enterAll(all)) === ease, 'coming in again changed the curve')
        const one = withTimeline(page, setTimelineEase(setWay(page, of, 'in', choice)!, ease))
        const travel = withTimeline(page, addTravel(one, of))
        assert(timelineEase(travel.timeline) === ease, 'a path by hand changed the curve')
        assert(timelineEase(setWay(travel, of, 'in', choice)!) === ease, 'a way in changed the curve')
      }),
  },
  {
    name: 'phone motion: an element that was turned keeps its angle when its movement goes',
    fix: 'the angle two fingers had set was only in the keys, and went with them',
    check: () =>
      holds(fc.record({ id, by: fc.integer({ min: -90, max: 90 }), second: fc.constantFrom(undefined, 'rise' as const) }), 200, ({ id: of, by, second }) => {
        const page = read(still)
        const entered = setTimeline(still, setWay(page, of, 'in', 'turn')!)
        const turned = turnWhole(entered, read(entered).timeline, of, by)
        const after = read(setTimeline(turned, setWay(read(turned), of, 'in', second)!))
        const angle = at(after, of, restFrame(after)).rotate ?? after.overrides[of]?.rotate ?? 0
        assert(near(angle, by), `turned by ${by}, it rests at ${angle}`)
      }),
  },
  {
    name: 'phone motion: a page that is stopped has no movement, and nothing of it is out of sight',
    fix: 'no past bug: written with the phone motion step',
    check: () =>
      holds(timelines, 400, (raw) => {
        const page: AxisPage = { ...still, timeline: raw }
        const now = stillPage(page, read(page))
        assert(!now.timeline?.tracks?.length, 'a track is left')
        for (const of of IDS) assert(now.overrides?.[of]?.opacity !== 0, `${of} rests out of sight`)
      }),
  },
  {
    name: 'phone motion: a finger that turns an element turns every key of its turning by as much',
    fix: 'no past bug: written with the phone motion step',
    check: () =>
      holds(fc.record({ raw: timelines, id, by: fc.integer({ min: -40, max: 40 }) }), 400, ({ raw, id: of, by }) => {
        const page = read({ ...still, timeline: raw })
        const keys = (timeline: ResolvedPage['timeline']) => timeline.tracks.find(({ target }) => target === moveTarget(of, 'rotate'))?.keys ?? []
        const was = keys(page.timeline)
        const now = keys(read(turnWhole({ ...still, timeline: raw }, page.timeline, of, by)).timeline)
        was.forEach((key, i) => assert(Math.abs(Number(key.value) + by) > 360 || near(Number(now[i].value), Number(key.value) + by), `key ${i} turned from ${key.value} to ${now[i].value} by ${by}`))
      }),
  },
]
