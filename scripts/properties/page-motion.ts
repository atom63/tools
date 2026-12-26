import { CURVES } from '../../src/motion/curves'
import { duplicateElement, removeElement } from '../../src/layout-editor/document'
import { keyMove, poseAt, setMove, setMoves, unkey } from '../../src/layout-editor/moves'
import { effectTarget, enterInTurn, FOLD_TARGET, LIGHT_TARGET, MOVE_RANGES, MOVES, moveTarget, movesAt, parseTarget, setTimeline, writeTimeline } from '../../src/page/motion'
import { resolvePage } from '../../src/page/resolve'
import type { AxisPage, PageTimeline, ResolvedPage } from '../../src/page/types'
import { tools } from '../../src/tools'
import { emptyTimeline, frameCount, frameTime, keyAt, setKey, setSeconds, snapTime, TIMELINE_SECONDS } from '../../src/tools/timeline'
import { assert, fc, holds, type Property } from './harness'

export const IDS = ['a', 'b-2', 'c']
export const still: AxisPage = { format: 'axis/2', elements: IDS.map((id) => ({ id, text: id })) }
export const near = (a: number, b: number) => Math.abs(a - b) < 1e-6
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

const number = ([min, max]: readonly [number, number]) => fc.integer({ min: min * 100, max: max * 100 }).map((value) => value / 100)
const track = fc.constantFrom(...IDS.flatMap((id) => MOVES.map((move) => ({ id, move })))).chain(({ id, move }) =>
  fc.record({
    target: fc.constant(moveTarget(id, move)),
    keys: fc.uniqueArray(fc.record({ t: fc.integer({ min: 0, max: 59 }).map((at) => at / 60), value: move === 'position' ? fc.tuple(number(MOVE_RANGES.position), number(MOVE_RANGES.position)) : number(MOVE_RANGES[move]) }), { minLength: 1, maxLength: 5, selector: ({ t }) => t }),
  }),
)
/** Sixty frames, every key on one of them. */
export const timelines: fc.Arbitrary<PageTimeline> = fc.record({
  seconds: fc.constant(2),
  fps: fc.constant(30),
  ease: fc.constantFrom(...CURVES),
  tracks: fc.uniqueArray(track, { minLength: 1, maxLength: 6, selector: ({ target }) => target }),
})

/** A counterexample the generator found: a spring swung a scale to 54 where a key holds 50 at most, so keying it moved it. */
const SPRING_OUT_OF_RANGE = {
  timeline: { seconds: 2, fps: 30, ease: 'spring' as const, tracks: [{ target: 'c.scale', keys: [{ t: 1 / 60, value: 0 }, { t: 0, value: 43.11 }] }] },
  id: 'c',
  move: 'rotate' as const,
  value: 0.01,
  frame: 19,
  seconds: 2 as const,
}

export function read(page: AxisPage): ResolvedPage {
  const resolved = resolvePage(page, tools)
  assert('elements' in resolved, `the page is refused: ${JSON.stringify(resolved.issues)}`)
  assert(!resolved.issues.length, `the page is read with issues: ${JSON.stringify(resolved.issues)}`)
  return resolved as ResolvedPage
}

export const properties: Property[] = [
  {
    name: 'page motion: a timeline is written as it was read, and every key is met on its frame',
    fix: 'no past bug: written with the page timeline',
    check: () =>
      holds(timelines, 500, (timeline) => {
        const read1 = read({ ...still, timeline }).timeline
        const written = writeTimeline(read1)
        assert(same(read({ ...still, timeline: written }).timeline, read1), 'reading what was written gives another timeline')
        for (const { target, keys } of timeline.tracks) {
          const { id, move } = parseTarget(target)!
          for (const { t, value } of keys) {
            const at = movesAt(read1, id, snapTime(read1, t))[move]
            const met = typeof at === 'object' ? near(at.x, (value as number[])[0]) && near(at.y, (value as number[])[1]) : near(at!, value as number)
            assert(met, `${target} at ${t} is ${JSON.stringify(at)}, its key says ${JSON.stringify(value)}`)
          }
        }
      }),
  },
  {
    name: 'page motion: what moves between the same two keys is equally far along at every frame',
    fix: "the project's motion rule: concurrent moves share one curve and one duration",
    check: () =>
      holds(fc.record({ ease: fc.constantFrom(...CURVES), from: fc.integer({ min: 0, max: 59 }), length: fc.integer({ min: 1, max: 59 }) }), 300, ({ ease, from, length }) => {
        const [t0, t1] = [from / 60, ((from + length) % 60) / 60]
        const tracks = [
          { target: 'a.position', keys: [{ t: t0, value: [0, 0] as [number, number] }, { t: t1, value: [100, -300] as [number, number] }] },
          { target: 'a.scale', keys: [{ t: t0, value: 0 }, { t: t1, value: 2 }] },
          { target: 'b-2.rotate', keys: [{ t: t0, value: 0 }, { t: t1, value: 90 }] },
          { target: 'c.opacity', keys: [{ t: t0, value: 0 }, { t: t1, value: 1 }] },
        ]
        const { timeline } = read({ ...still, timeline: { seconds: 2, fps: 30, ease, tracks } })
        for (let i = 0; i < 60; i += 1) {
          const t = frameTime(timeline, i)
          const { position, scale } = movesAt(timeline, 'a', t)
          const far = [position!.x / 100, position!.y / -300, scale! / 2, movesAt(timeline, 'b-2', t).rotate! / 90, movesAt(timeline, 'c', t).opacity!]
          // Scale stops at nothing, and an opacity that has arrived stays while the others swing.
          const [level, fade] = [far.slice(0, 4), far[4]]
          assert(level.every((share, at) => near(share, at === 2 ? Math.max(0, level[0]) : level[0])), `frame ${i}: ${far.join(', ')}`)
          assert(near(fade, level[0]) || ((fade === 1 || fade === 0) && (ease === 'bounce' || ease === 'spring')), `frame ${i} fades to ${fade}, the rest is at ${level[0]}`)
        }
      }),
  },
  {
    name: 'page motion: elements entering in turn all rest at once, take equally long, and leave together, at every length',
    fix: 'no past bug: written with the page timeline',
    check: () =>
      holds(fc.record({ seconds: fc.constantFrom(...TIMELINE_SECONDS), count: fc.integer({ min: 1, max: 24 }), opacity: number([0.1, 1]), rise: fc.integer({ min: 1, max: 400 }) }), 300, ({ seconds, count, opacity, rise }) => {
        const ids = Array.from({ length: count }, (_, i) => `e${i}`)
        const timeline = enterInTurn({ ...emptyTimeline(), seconds }, ids.map((id, i) => ({ id, opacity, rises: i > 0 })), rise)
        read({ format: 'axis/2', elements: ids.map((id) => ({ id, text: id })), timeline: writeTimeline(timeline) })
        const frames = frameCount(timeline)
        const lengths = new Set<number>()
        const seen = ids.map(() => ({ rests: [] as boolean[] }))
        ids.forEach((id, index) => {
          const shown = Array.from({ length: frames }, (_, i) => movesAt(timeline, id, frameTime(timeline, i)))
          seen[index].rests = shown.map((moves) => near(moves.opacity!, opacity) && near(moves.position?.y ?? 0, 0))
          assert(near(shown[0].opacity!, 0), `${id} is there from the start`)
          for (const moves of shown) if (moves.position) assert(near(moves.position.y / rise, 1 - moves.opacity! / opacity), `${id} fades and rises apart`)
          const first = seen[index].rests.indexOf(true)
          lengths.add(first - shown.findLastIndex((moves, i) => i < first && near(moves.opacity!, 0)))
        })
        assert(lengths.size === 1, `entrances take ${[...lengths].join(', ')} frames`)
        assert(new Set(seen.map(({ rests }) => rests.lastIndexOf(true))).size === 1, 'they do not leave together')
        assert(Array.from({ length: frames }, (_, i) => seen.every(({ rests }) => rests[i])).some(Boolean), 'there is no frame with everything in place')
      }),
  },
  {
    name: 'page motion: a hand on a moving property sets a key and leaves the rest, a copy moves alike, and what is deleted leaves no track',
    fix: 'no past bug: written with the page timeline',
    check: () =>
      holds(fc.record({ timeline: timelines, id: fc.constantFrom(...IDS), move: fc.constantFrom('rotate' as const, 'opacity' as const), value: number([0.01, 0.99]), frame: fc.integer({ min: 0, max: 59 }), seconds: fc.constantFrom(...TIMELINE_SECONDS) }), 500, ({ timeline, id, move, value, frame, seconds }) => {
        const page: AxisPage = { ...still, timeline }
        const before = read(page)
        const t = frame / 60
        const set = setMove(page, before.timeline, id, move, value, t)
        assert(near(poseAt(read(set), id, t)[move], value), 'the value is not there at the playhead')
        const moving = timeline.tracks.some(({ target }) => target === moveTarget(id, move))
        assert(moving ? set.overrides === undefined : same(set.timeline, timeline), moving ? 'a moving property changed the layout' : 'a still property was keyed')
        const keyed = read(keyMove(page, before.timeline, id, 'scale', poseAt(before, id, t).scale, t))
        assert(near(poseAt(keyed, id, t).scale, poseAt(before, id, t).scale), 'keying the value at the playhead changed it')

        const copied = read(duplicateElement(page, id))
        const copy = copied.elements[copied.elements.findIndex((element) => element.id === id) + 1].id
        assert(same(movesAt(copied.timeline, copy, t), movesAt(before.timeline, id, t)), 'the copy moves differently')
        const gone = removeElement(page, id)
        read(gone)
        assert(!JSON.stringify(gone.timeline ?? '').includes(`"${id}.`), 'a deleted element left its tracks')
        read(setTimeline(page, setSeconds(before.timeline, seconds)))
      }, { examples: [SPRING_OUT_OF_RANGE] }),
  },
  {
    name: 'page motion: a keyframe button pressed twice leaves the page as it was, and a last key taken off moves nothing it need not',
    fix: 'a key could be set with its button and not taken off again',
    check: () =>
      holds(fc.record({ timeline: timelines, id: fc.constantFrom(...IDS), move: fc.constantFrom(...MOVES), frame: fc.integer({ min: 0, max: 59 }) }), 500, ({ timeline, id, move, frame }) => {
        const page: AxisPage = { ...still, timeline: writeTimeline(read({ ...still, timeline }).timeline) }
        const { timeline: before } = read(page)
        const t = frame / 60
        const value = poseAt(read(page), id, t)[move]
        const target = moveTarget(id, move)
        const free = !keyAt(before, target, t)
        const keyed = keyMove(page, before, id, move, value, t)
        const back = unkey(keyed, read(keyed).timeline, target, t)
        assert(!keyAt(read(back).timeline, target, t), 'the key is still there')
        if (free) assert(same(read(back).timeline.tracks, before.tracks), 'other keys changed')
        const rests = !read(back).timeline.tracks.some((track) => track.target === target)
        if (rests && (move === 'rotate' || move === 'opacity')) assert(near(((poseAt(read(back), id, t)[move] as number) - (value as number)) % 360, 0), 'the element jumped as it came to rest')
      }),
  },
  {
    name: 'page motion: light, fold, effects and numbers inside a picture rest where their last key held them',
    fix: 'a last key taken off gave back the value from before it was moved',
    check: () =>
      holds(fc.record({ light: number([-1, 1]), amount: number([0, 1]), levels: fc.integer({ min: 6, max: 48 }), seed: fc.integer({ min: 1, max: 9999 }), t: fc.integer({ min: 0, max: 59 }).map((at) => at / 60) }), 100, ({ light, amount, levels, seed, t }) => {
        const wanted = { [LIGHT_TARGET]: light, [FOLD_TARGET]: amount, [effectTarget('grain')]: amount, 'p.parameters.contour.levels': levels, 'p.seed': seed }
        let page: AxisPage = { format: 'axis/2', elements: [{ id: 'p', tool: 'contour', preset: tools.find(({ id }) => id === 'contour')!.presets[0].id }], finish: { kind: 'board' }, fold: { lines: [{ at: 700, depth: 200 }], amount: 0.5 }, effects: { grain: {} } } as unknown as AxisPage
        for (const [target, value] of Object.entries(wanted)) page = setTimeline(page, setKey(read(page).timeline, target, t, value))
        assert(read(page).timeline.tracks.length === 5, 'not everything was keyed')
        for (const target of Object.keys(wanted)) page = unkey(page, read(page).timeline, target, t)
        const now = read(page)
        assert(!now.timeline.tracks.length, 'a track is left')
        const picture = now.elements[0]
        assert(picture.kind === 'graphic', 'the picture is gone')
        assert(near(now.light, light) && near(now.fold!.amount, amount) && near(now.effects.grain!.amount, amount) && picture.config.parameters['contour.levels'] === levels && picture.config.seed === seed, `not all rest where they were: ${JSON.stringify(page)}`)
      }),
  },
  {
    name: 'page motion: several values set by one hand are all there at the playhead',
    fix: 'two fingers on a moving element kept only the last of its turn, place and scale',
    check: () =>
      holds(fc.record({ timeline: timelines, id: fc.constantFrom(...IDS), rotate: fc.integer({ min: -170, max: 170 }), scale: number([0.1, 4]), x: fc.integer({ min: -300, max: 300 }), frame: fc.integer({ min: 0, max: 59 }) }), 500, ({ timeline, id, rotate, scale, x, frame }) => {
        const page: AxisPage = { ...still, timeline }
        const t = frame / 60
        const moves = { rotate, position: { x, y: -x }, scale }
        const pose = poseAt(read(setMoves(page, read(page).timeline, id, moves, t)), id, t)
        assert(near(pose.rotate, rotate) && near(pose.scale, scale) && near(pose.position.x, x) && near(pose.position.y, -x), `${JSON.stringify(moves)} became ${JSON.stringify(pose)}`)
      }),
  },
]
