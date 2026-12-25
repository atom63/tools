import { frameToShow, PlayAhead } from '../../src/layout-editor/playAhead'
import { findTool } from '../../src/tools'
import { buildToolRequest, defaultToolParameters } from '../../src/tools/request'
import { readToolAsset } from '../toolAssets'
import { assert, fc, holds, type Property } from './harness'

/** Plays a stretch with a tool that takes `cost` ms a drawing in each of `lanes` workers, on a clock of its own. */
async function play(range: { start: number; end: number }, fps: number, lanes: number, cost: number, rounds: number, most = Infinity) {
  const [there, asked] = [new Set<number>(), [] as number[]]
  const shown: { round: number; frame: number }[] = []
  let time = 0
  let due: { at: number; done: () => void }[] = []
  const has = (frame: number) => there.has(frame)
  const ahead = new PlayAhead({
    range,
    fps,
    lanes: () => lanes,
    room: () => there.size < most,
    has,
    clock: () => time,
    draw: (frame) => {
      asked.push(frame)
      return new Promise((resolve) => due.push({ at: time + cost, done: () => (there.add(frame), resolve()) }))
    },
  })
  const length = range.end - range.start + 1
  for (let tick = 0; tick < length * rounds; tick += 1) {
    time = (tick * 1000) / fps
    const ready = due.filter(({ at }) => at <= time)
    due = due.filter(({ at }) => at > time)
    for (const { done } of ready) done()
    for (let i = 0; i < 6; i += 1) await Promise.resolve()
    const now = range.start + (tick % length)
    ahead.tick(now)
    assert(due.length <= lanes, `${due.length} drawings at once in ${lanes} workers`)
    const frame = frameToShow(range, now, has)
    if (frame !== undefined) shown.push({ round: Math.floor(tick / length), frame })
  }
  ahead.stop()
  return { asked, there, shown }
}

export const properties: Property[] = [
  {
    name: 'play ahead: a slow picture plays in even steps from the first round, asks for no frame twice and none outside the stretch',
    fix: 'the first round of a loop showed a slow tool about once a second',
    check: async () => {
      for (const { start, length, lanes, cost } of fc.sample(fc.record({ start: fc.integer({ min: 0, max: 40 }), length: fc.integer({ min: 2, max: 120 }), lanes: fc.integer({ min: 1, max: 3 }), cost: fc.integer({ min: 1, max: 900 }) }), { seed: 7, numRuns: 60 })) {
        const range = { start, end: start + length - 1 }
        const what = `${length} frames from ${start}, ${cost} ms in ${lanes} workers`
        const { asked, there } = await play(range, 30, lanes, cost, 4)
        assert(new Set(asked).size === asked.length, `a frame is drawn twice: ${what}`)
        assert([...there].every((frame) => frame >= range.start && frame <= range.end), `a frame outside the stretch: ${what}`)
        const could = Math.floor((((length * 4) / 30) * 1000) / (cost + 34)) * lanes
        assert(there.size >= Math.min(length, Math.floor(could * 0.8) - lanes), `${there.size} frames drawn where ${could} could be: ${what}`)
      }
      const full = await play({ start: 0, end: 99 }, 30, 3, 20, 4, 40)
      assert(full.there.size >= 40 && full.there.size < 40 + 3, `${full.there.size} frames kept where 40 are to be`)
      const { shown } = await play({ start: 0, end: 119 }, 30, 3, 300, 1)
      const seen = [...new Set(shown.map(({ frame }) => frame))]
      const steps = seen.slice(4).map((frame, i) => frame - seen[i + 3])
      assert(seen.length >= 30, `${seen.length} frames of 120 in the first round`)
      assert(Math.max(...steps) <= 5, `a jump of ${Math.max(...steps)} frames`)
    },
  },
  {
    name: 'play ahead: the frame on show is the last one drawn at or before the playhead, round the end of the stretch too',
    fix: 'the first round of a loop showed a slow tool about once a second',
    check: () =>
      holds(fc.record({ start: fc.integer({ min: 0, max: 9 }), length: fc.integer({ min: 1, max: 20 }), at: fc.nat(), drawn: fc.array(fc.nat({ max: 40 })) }), 200, ({ start, length, at, drawn }) => {
        const range = { start, end: start + length - 1 }
        const there = drawn.filter((frame) => frame >= range.start && frame <= range.end)
        const now = start + (at % length)
        const best = [...there.filter((frame) => frame <= now).sort((a, b) => b - a), ...there.sort((a, b) => b - a)][0]
        assert(frameToShow(range, now, (frame) => there.includes(frame)) === best, `not ${best}`)
      }),
  },
  {
    name: 'play ahead: a photo print and photo tiles drawn half as fine for a playing loop have the same size, and the print the same ink',
    fix: 'the first round of a loop showed a slow tool about once a second',
    check: async () => {
      const inputs = { subject: 'sample:chair' }
      const ways = [...['riso', 'copier', 'stipple', 'xuan'].map((way) => ['photo-print', 'print.method', way]), ...['grit', 'newsprint'].map((way) => ['photo-tiles', 'tiles.method', way])]
      for (const [id, parameter, way] of ways) {
        const tool = findTool(id)!
        await tool.prepare?.(readToolAsset)
        const parameters = { ...defaultToolParameters(tool), [parameter]: way }
        await tool.prepareFor?.(parameters, readToolAsset, inputs)
        const request = buildToolRequest(tool, { seed: 1, ratio: '4:5', inputs, parameters })
        const [fine, draft] = [tool.run(request), tool.run({ ...request, draft: true })]
        assert(draft.width === fine.width && draft.height === fine.height, `${id} ${way}: another size`)
        if (fine.stats.inkShare !== undefined) assert(Math.abs(draft.stats.inkShare - fine.stats.inkShare) < 0.03, `${way}: ink on ${draft.stats.inkShare} of the page, and on ${fine.stats.inkShare} at rest`)
        const places = (svg: string) => [...svg.matchAll(/<path d="([^"]+)"/g)].map(([, d]) => d).join()
        assert(places(draft.svg) === places(fine.svg), `${id} ${way}: other tiles`)
        assert(draft.svg.length < fine.svg.length * 0.6, `${id} ${way}: no lighter`)
      }
    },
  },
]
