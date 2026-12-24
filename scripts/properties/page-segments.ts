import { applyEase, applyFade, CURVES, curveOf, easeOf } from '../../src/motion/curves'
import { enterInTurn, FOLD_TARGET, formatShift, MOVES, moveTarget, movesAt, parseTarget } from '../../src/page/motion'
import { changeSegments, describe, homeAt, MIN_SEGMENT, PRESET_IDS, PRESETS, presetSegment, readSegments, rebuild, retime, roomForNew, roomOf, setLength, setSegments, shiftTurns, shortest, spanOf, spread, stagger, travels, turnsOf } from '../../src/page/segments'
import { emptyTimeline, frameCount, setTimelineEase, TIMELINE_SECONDS, type Timeline } from '../../src/tools/timeline'
import { assert, fc, holds, type Property } from './harness'
import { IDS, near, read, still, timelines } from './page-motion'

/** What a row does over the loop, frame by frame. */
const film = (timeline: Timeline, id: string) => Array.from({ length: frameCount(timeline) }, (_, i) => movesAt(timeline, id, i / frameCount(timeline)))
const alike = (p: ReturnType<typeof movesAt>, q: ReturnType<typeof movesAt>) =>
  near(p.position?.x ?? 0, q.position?.x ?? 0) && near(p.position?.y ?? 0, q.position?.y ?? 0) && near(p.scale ?? 1, q.scale ?? 1) && near(p.rotate ?? 0, q.rotate ?? 0) && near(p.opacity ?? 1, q.opacity ?? 1)
const shape = (segments: ReturnType<typeof readSegments>) => JSON.stringify(segments.map(({ a, b, parts }) => ({ a, b, parts: [...parts].sort((p, q) => p.a - q.a || p.target.localeCompare(q.target)) })))
const valid = (timeline: Timeline) => {
  const count = frameCount(timeline)
  for (const { target, keys } of timeline.tracks) {
    assert(keys.length > 0 && keys.every(({ t }) => t >= 0 && t < 1 && near(t * count, Math.round(t * count))), `${target} has a key off the frames`)
    assert(new Set(keys.map(({ t }) => t)).size === keys.length, `${target} has two keys on a frame`)
  }
}
const preset = fc.constantFrom(...PRESET_IDS)

/** A counterexample the generator found: put against a neighbour of three frames, a segment swallowed it. */
const SWALLOWED = {
  raw: { seconds: 2, fps: 30, ease: 'smooth' as const, tracks: [{ target: 'c.scale', keys: [{ t: 0.6, value: 0 }, { t: 0.55, value: 0 }, { t: 34 / 60, value: 0.01 }, { t: 0.5, value: 0.01 }] }] },
  pick: 1,
  from: 0,
  long: 1,
}

export const properties: Property[] = [
  {
    name: 'page segments: tracks written from their segments move exactly as before',
    fix: 'no past bug: written with the pared-down timeline',
    check: () =>
      holds(timelines, 800, (raw) => {
        const { timeline } = read({ ...still, timeline: raw })
        for (const id of IDS) {
          const segments = readSegments(timeline, id)
          const targets = [...new Set(segments.flatMap(({ parts }) => parts.map(({ target }) => target)))]
          const next = rebuild(timeline, id, segments, targets)
          valid(next)
          const [was, now] = [film(timeline, id), film(next, id)]
          was.forEach((moves, i) => assert(alike(moves, now[i]), `${id} differs at frame ${i}: ${JSON.stringify(moves)} became ${JSON.stringify(now[i])}`))
          assert(shape(readSegments(next, id)) === shape(segments), 'the segments read back are others')
          assert(setSegments(timeline, id, segments) === timeline, 'setting what is there changes the keys')
        }
      }),
  },
  {
    name: 'page segments: a segment goes where it is put within its room, and nothing else on the page moves',
    fix: 'no past bug: written with the pared-down timeline',
    check: () =>
      holds(fc.record({ raw: timelines, pick: fc.nat(), from: fc.nat(), long: fc.nat() }), 800, ({ raw, pick, from, long }) => {
        const { timeline } = read({ ...still, timeline: raw })
        const all = IDS.flatMap((row) => readSegments(timeline, row).map((segment, index) => ({ row, index, segment })))
        if (!all.length) return
        const { row, index, segment } = all[pick % all.length]
        const [lo, hi] = roomOf(timeline, row, index)
        assert(lo <= segment.a && segment.b <= hi, `a segment at ${segment.a} to ${segment.b} has the room ${lo} to ${hi}`)
        const least = shortest(segment, frameCount(timeline))
        if (least >= frameCount(timeline)) return
        // A hand moves one end at a time, so what it makes is never longer than the loop.
        const length = least + (long % (Math.min(hi - lo, frameCount(timeline)) - least + 1))
        const a = lo + (from % (hi - lo - length + 1))
        if (a >= frameCount(timeline)) return
        const next = changeSegments(timeline, [{ row, index, segment: retime(segment, a, a + length) }])
        valid(next)
        for (const id of IDS) if (id !== row) assert(JSON.stringify(film(next, id)) === JSON.stringify(film(timeline, id)), `${id} moves differently`)
        const back = readSegments(next, row)
        assert(length < 3 || back.length === all.filter((item) => item.row === row).length, `${back.length} segments are left`)
        // It gives up its last frame where the next one starts at once and somewhere else.
        assert(back.some((item) => item.a === a && (item.b === a + length || item.b === a + length - 1)), `it is not at ${a} to ${a + length}: ${JSON.stringify(back.map((item) => [item.a, item.b]))}`)
      }, { examples: [SWALLOWED] }),
  },
  {
    name: 'page segments: an only entrance or exit can take any length up to the whole loop, and is still there',
    fix: 'the pared-down timeline before its first release: at the whole loop its two ends met on one frame and it was gone',
    check: () =>
      holds(
        fc.record({ seconds: fc.constantFrom(...TIMELINE_SECONDS), kind: fc.constantFrom('in' as const, 'out' as const), id: preset, from: fc.nat(), long: fc.nat() }),
        400,
        ({ seconds, kind, id, from, long }) => {
          const empty = { ...emptyTimeline(), seconds }
          const count = frameCount(empty)
          const length = MIN_SEGMENT + (long % (count - MIN_SEGMENT + 1))
          const a = from % (count - length + 1)
          const made = presetSegment('a', kind, id, [0, MIN_SEGMENT], homeAt(empty, 'a', 0), 40)
          const back = readSegments(setSegments(empty, 'a', [retime(made, a, a + length)]), 'a')
          assert(back.length === 1 && back[0].a === a && a + length - back[0].b <= 1, `${a} to ${a + length} of ${count} became ${JSON.stringify(back.map((item) => [item.a, item.b]))}`)
          assert(describe(back[0]).preset === id && describe(back[0]).kind === kind, `it reads as ${JSON.stringify(describe(back[0]))}`)
        },
        { examples: [{ seconds: TIMELINE_SECONDS[0], kind: 'in', id: 'rise', from: 0, long: frameCount({ ...emptyTimeline(), seconds: TIMELINE_SECONDS[0] }) - MIN_SEGMENT }] },
      ),
  },
  {
    name: 'page segments: an entrance and an exit of any two presets read back as those, and move as their curve says',
    fix: 'no past bug: written with the pared-down timeline',
    check: () =>
      holds(
        fc.record({ seconds: fc.constantFrom(...TIMELINE_SECONDS), enter: fc.option(preset, { nil: undefined }), leave: fc.option(preset, { nil: undefined }), first: preset, from: fc.nat(), distance: fc.integer({ min: 8, max: 400 }), rotate: fc.integer({ min: -90, max: 90 }), opacity: fc.integer({ min: 1, max: 10 }).map((tenths) => tenths / 10), ease: fc.constantFrom(...CURVES) }),
        800,
        ({ seconds, enter, leave, first, from, distance, rotate, opacity, ease }) => {
          const rest = { rotate, opacity }
          let timeline: Timeline = { ...emptyTimeline(), seconds }
          const count = frameCount(timeline)
          const put = (kind: 'in' | 'out', id: (typeof PRESET_IDS)[number]) => {
            const room = roomForNew(timeline, 'a', kind, from % Math.ceil(count / 2))!
            const made = presetSegment('a', kind, id, room, homeAt(timeline, 'a', kind === 'in' ? room[1] : room[0], rest), distance)
            timeline = setSegments(timeline, 'a', [...readSegments(timeline, 'a'), made])
          }
          if (enter) put('in', first)
          if (leave) put('out', leave)
          // Another preset takes the place of the first.
          if (enter) {
            const [segment] = readSegments(timeline, 'a')
            timeline = changeSegments(timeline, [{ row: 'a', index: 0, segment: presetSegment('a', 'in', enter, [segment.a, segment.b], homeAt(timeline, 'a', segment.b, rest), distance) }])
          }
          timeline = setTimelineEase(timeline, ease)
          valid(timeline)
          const segments = readSegments(timeline, 'a')
          const told = segments.map(describe)
          const wanted = [...(enter ? [{ kind: 'in', preset: enter }] : []), ...(leave ? [{ kind: 'out', preset: leave }] : [])]
          assert(told.length === wanted.length && told.every((item, i) => item.kind === wanted[i].kind && item.preset === wanted[i].preset && (travels(wanted[i].preset) ? near(item.distance!, distance) : item.distance === undefined)), `read as ${JSON.stringify(told)}, wanted ${JSON.stringify(wanted)}`)
          const [go, end] = [enter ? segments[0] : undefined, leave ? segments.at(-1) : undefined]
          film(timeline, 'a').forEach((moves, i) => {
            const now = go && i < go.b ? go : end && i >= end.a ? end : undefined
            const along = now ? (i - now.a) / (now.b - now.a) : 0
            const away = (at: typeof applyEase) => (!now ? 0 : along >= 1 ? (now === go ? 0 : 1) : along < 0 ? 1 : now === go ? 1 - at(ease, along) : at(ease, along))
            const shown = opacity * (1 - away(applyFade))
            assert(near(moves.opacity ?? opacity, shown), `frame ${i} shows ${moves.opacity}, wanted ${shown}`)
            // Out of sight an element may be anywhere.
            if (shown < 1e-9) return
            const by: { x?: number; y?: number; scale?: number; rotate?: number } = PRESETS[now === go ? enter! : leave!] ?? {}
            const far = away(applyEase)
            const { position = { x: 0, y: 0 }, scale = 1, rotate: turned = rotate } = moves
            const met = near(position.x, (by.x ?? 0) * distance * far) && near(position.y, (by.y ?? 0) * distance * far) && near(scale, 1 + ((by.scale ?? 1) - 1) * far) && near(turned, rotate + (by.rotate ?? 0) * far)
            assert(met, `frame ${i} of ${count} is ${JSON.stringify(moves)}, ${far} away`)
          })
        },
      ),
  },
  {
    name: 'page segments: a page that enters in turn has one entrance and one exit each; shifted, spread or resized they keep their length, order and room',
    fix: 'no past bug: written with the pared-down timeline',
    check: () =>
      holds(fc.record({ seconds: fc.constantFrom(...TIMELINE_SECONDS), count: fc.integer({ min: 1, max: 20 }), kind: fc.constantFrom('in' as const, 'out' as const), by: fc.integer({ min: -200, max: 200 }), step: fc.integer({ min: 0, max: 30 }), long: fc.integer({ min: 1, max: 120 }) }), 400, ({ seconds, count, kind, by, step, long }) => {
        const rows = Array.from({ length: count }, (_, i) => `e${i}`)
        const timeline = enterInTurn({ ...emptyTimeline(), seconds }, rows.map((id, i) => ({ id, opacity: 1, rises: i > 0 })), 96)
        rows.forEach((row, i) => {
          const told = readSegments(timeline, row).map(describe)
          assert(told.map((item) => item.kind).join() === 'in,out' && told.every((item) => item.preset === (i ? 'rise' : 'fade')), `${row} reads as ${JSON.stringify(told)}`)
        })
        const turns = turnsOf(timeline, rows, kind)
        assert(turns.length === count, `${turns.length} of ${count} turns`)
        const [a, b] = spanOf(turns)
        for (const [what, changes] of [['shifted', shiftTurns(turns, by)], ['spread', spread(turns, kind, kind === 'in' ? a : a + by, kind === 'in' ? b + by : b)], ['staggered', stagger(turns, kind, step)], ['resized', setLength(turns, kind, long)]] as const) {
          const next = changeSegments(timeline, changes)
          valid(next)
          const now = turnsOf(next, rows, kind)
          assert(now.length === count, `${what}: ${now.length} of ${count} turns are left`)
          for (const { row, segment } of now) {
            const was = turns.find((turn) => turn.row === row)!
            assert(what === 'resized' ? segment.b - segment.a >= MIN_SEGMENT : segment.b - segment.a === was.segment.b - was.segment.a, `${what}: ${row} is ${segment.b - segment.a} frames long`)
            assert(segment.a >= was.room[0] && segment.b <= was.room[1], `${what}: ${row} leaves its room`)
          }
          assert(turns.every(({ row }, i) => i === 0 || now.find((turn) => turn.row === row)!.segment.a >= now.find((turn) => turn.row === turns[i - 1].row)!.segment.a), `${what}: the order changed`)
        }
      }),
  },
  {
    name: 'curves: each starts at 0, ends at 1 and has one name; a fade never goes back, and a stronger curve moves later',
    fix: 'no past bug: written with the curve strengths',
    check: () =>
      holds(fc.record({ ease: fc.constantFrom(...CURVES), x: fc.double({ min: 0, max: 1, noNaN: true }), y: fc.double({ min: 0, max: 1, noNaN: true }) }), 2000, ({ ease, x, y }) => {
        const { shape, strength } = curveOf(ease)
        assert(easeOf(shape, strength ?? 'quad') === ease, `${ease} is written ${easeOf(shape, strength ?? 'quad')}`)
        assert(new Set(CURVES).size === CURVES.length, 'a curve is there twice')
        assert(near(applyEase(ease, 0), 0) && (ease === 'step' || near(applyEase(ease, 1), 1)), `${ease} runs from ${applyEase(ease, 0)} to ${applyEase(ease, 1)}`)
        const [p, q] = [Math.min(x, y), Math.max(x, y)]
        assert(applyFade(ease, p) <= applyFade(ease, q) + 1e-9 && applyFade(ease, q) <= 1 && applyFade(ease, p) >= 0, `a fade along ${ease} goes back between ${p} and ${q}`)
        if (shape === 'in') assert(applyEase(easeOf('out', strength!), 1 - x) - (1 - applyEase(ease, x)) < 1e-9, `${ease} is not its way out turned round`)
        assert(applyEase('sine-in', x) + 1e-9 >= applyEase('quad-in', x) && applyEase('quad-in', x) >= applyEase('in', x) && applyEase('in', x) >= applyEase('quint-in', x), 'the strengths are out of order')
      }),
  },
  {
    name: 'page segments: the fold is a row of its own, beside an element called fold',
    fix: 'no past bug: written with the pared-down timeline',
    check: () => {
      const key = (t: number, value: number | string) => ({ t, value, ease: 'smooth' as const })
      const timeline: Timeline = { seconds: 2, fps: 30, tracks: [{ target: FOLD_TARGET, keys: [key(0, 1), key(0.5, 0)] }, { target: moveTarget('fold', 'position'), keys: [key(0.25, formatShift({ x: 0, y: 0 })), key(0.75, formatShift({ x: 9, y: 0 }))] }] }
      const starts = (row: string) => readSegments(timeline, row).map(({ a }) => a).join()
      assert(starts(FOLD_TARGET) === '0,30' && starts('fold') === '15,45', `${starts(FOLD_TARGET)} and ${starts('fold')}`)
      assert(MOVES.every((move) => parseTarget(moveTarget('fold', move))), 'an element cannot be called fold')
    },
  },
]
