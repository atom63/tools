import { CURVES } from '../../src/motion/curves'
import { alongOf, LETTER_MOVES, LETTER_ORDERS, LETTER_PRESET_IDS, LETTER_UNITS, presetOf, presetStyle, turnsIn, type LetterStyle } from '../../src/motion/letters'
import { lettersAt, lettersTarget, setLetters, writeTimeline } from '../../src/page/motion'
import { changeSegments, describe, lettersSegment, presetSegment, readSegments, retime, setSegments } from '../../src/page/segments'
import { emptyTimeline, frameCount, setTimelineEase, type Timeline } from '../../src/tools/timeline'
import { assert, fc, holds, type Property } from './harness'
import { near, read, still } from './page-motion'

const styles: fc.Arbitrary<LetterStyle> = fc.record({
  move: fc.constantFrom(...LETTER_MOVES),
  by: fc.constantFrom(...LETTER_UNITS),
  order: fc.constantFrom(...LETTER_ORDERS),
  stagger: fc.integer({ min: 0, max: 20 }).map((value) => value / 20),
})
const HOME = { position: { x: 0, y: 0 }, scale: 1, rotate: 0, opacity: 1 }

export const properties: Property[] = [
  {
    name: 'page letters: every common way is known by its name, in and out, and a change by hand is not',
    fix: 'no past bug: written with the presets',
    check: () => {
      for (const way of ['in', 'out'] as const)
        for (const id of LETTER_PRESET_IDS) {
          const style = presetStyle(id, way)
          assert(presetOf(style, way) === id, `${id} ${way} is told as ${presetOf(style, way)}`)
          assert(presetOf({ ...style, stagger: 0.77 }, way) === undefined, `${id} ${way} changed by hand is still the preset`)
        }
    },
  },
  {
    name: 'page letters: every piece starts away and ends in place, in its turn, and all take the same time',
    fix: 'no past bug: written with the letters track',
    check: () =>
      holds(fc.record({ order: fc.constantFrom(...LETTER_ORDERS), count: fc.integer({ min: 1, max: 60 }), stagger: fc.double({ min: 0, max: 1, noNaN: true }), x: fc.double({ min: 0, max: 1, noNaN: true }) }), 800, ({ order, count, stagger, x }) => {
        const turns = turnsIn(order, count)
        const last = Math.max(...turns)
        assert(turns.length === count && turns.includes(0) && new Set(turns).size === last + 1, `the turns have a gap: ${turns.join(' ')}`)
        const at = (when: number) => turns.map((turn) => alongOf(turn, last, stagger, when))
        assert(at(0).every((along) => along === 0), 'a piece has started before the move')
        assert(at(1).every((along) => near(along, 1)), 'a piece is still on its way after the move')
        const now = at(x)
        turns.forEach((turn, i) => turns.forEach((other, j) => assert(turn >= other || now[i] >= now[j] - 1e-9, 'a later piece is ahead of an earlier one')))
      }),
  },
  {
    name: 'page letters: a way in and a way out keep their styles through the file and the hand, and the text rests between them',
    fix: 'no past bug: written with the letters track',
    check: () =>
      holds(fc.record({ into: styles, out: styles, ease: fc.constantFrom(...CURVES), a: fc.integer({ min: 0, max: 20 }), long: fc.integer({ min: 4, max: 30 }), leave: fc.integer({ min: 4, max: 30 }) }), 500, ({ into, out, ease, a, long, leave }) => {
        const count = frameCount(emptyTimeline())
        const empty: Timeline = setTimelineEase(emptyTimeline(), ease)
        const made = setSegments(empty, 'a', [lettersSegment('a', 'in', [a, a + long]), lettersSegment('a', 'out', [count - leave, count])])
        const styled = setTimelineEase(setLetters(setLetters(made, 'a', 'in', into), 'a', 'out', out), ease)
        const page = read({ ...still, timeline: writeTimeline(styled) })
        const { timeline } = page
        assert(JSON.stringify(writeTimeline(timeline)) === JSON.stringify(writeTimeline(styled)), 'reading what was written gives another timeline')
        const [came, left] = readSegments(timeline, 'a')
        assert(came.a === a && came.b === a + long && left.a === count - leave && left.b === count, `the moves are at ${came.a} to ${came.b} and ${left.a} to ${left.b}`)
        assert([came, left].every((segment) => describe(segment).letters) && describe(came).kind === 'in' && describe(left).kind === 'out', 'the moves are told as others')
        for (let frame = 0; frame < count; frame += 1) {
          const now = lettersAt(timeline, 'a', frame / count)
          const rests = frame >= a + long && frame <= count - leave
          assert(rests === !now, `at frame ${frame} the text ${now ? 'moves' : 'rests'}`)
          if (frame <= a) assert(now!.from + (now!.to - now!.from) * now!.x === 0, `at frame ${frame} some of the text is there already`)
          else if (now) assert(JSON.stringify(now.style) === JSON.stringify(now.way === 'in' ? into : out) && now.way === (frame < count / 2 ? 'in' : 'out'), `frame ${frame} has another style`)
        }
        // A hand on the way in leaves the styles, and the way out where it is.
        const later = changeSegments(timeline, [{ row: 'a', index: 0, segment: retime(came, came.a + 2, came.b + 2) }])
        const track = later.tracks.find(({ target }) => target === lettersTarget('a'))!
        assert(JSON.stringify([track.in, track.out]) === JSON.stringify([into, out]), 'moving the way in lost a style')
        assert(readSegments(later, 'a')[1].a === left.a, 'the way out moved with the way in')
        // As one block again the letters stand still while it comes in, and still go one by one.
        const block = changeSegments(timeline, [{ row: 'a', index: 0, segment: presetSegment('a', 'in', 'rise', [came.a, came.b], HOME, 96) }])
        for (let frame = came.a; frame <= left.a; frame += 1) assert(!lettersAt(block, 'a', frame / count), `the letters still move at frame ${frame}`)
        assert(readSegments(block, 'a').some((segment) => describe(segment).preset === 'rise') && readSegments(block, 'a').some((segment) => describe(segment).letters), 'the block or the way out is gone')
      }),
  },
]
