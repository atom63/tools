import { duplicateElement, removeElement, swapGraphic } from '../../src/layout-editor/document'
import { keyInner, swingInner } from '../../src/layout-editor/moves'
import { CURVES } from '../../src/motion/curves'
import { innerAt, innerParameters, innerRange, innerTarget, parseInner, parseTarget, setTimeline, writeTimeline } from '../../src/page/motion'
import { elementRequest } from '../../src/page/render'
import { changeSegments, innerRow, readSegments, tracksOf, turnOf, shiftTurns } from '../../src/page/segments'
import type { AxisPage, PageTimeline, ResolvedElement } from '../../src/page/types'
import { tools } from '../../src/tools'
import { frameTime } from '../../src/tools/timeline'
import { assert, fc, holds, type Property } from './harness'
import { near, read } from './page-motion'

type Graphic = Extract<ResolvedElement, { kind: 'graphic' }>

const ID = 'art-1'
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const drawn = tools.filter((tool) => innerParameters(tool).length > 0)
const graphic = (page: AxisPage, id = ID) => read(page).elements.find((element) => element.id === id) as Graphic

/** A page with one picture, its seed and some numbers of its tool keyed on whole frames of sixty. */
const pages = fc.constantFrom(...drawn).chain((tool) => {
  const track = fc.constantFrom(undefined, ...innerParameters(tool).map(({ id }) => id)).chain((parameter) => {
    const [min, max] = innerRange({ id: ID, parameter }, tool)!
    const value = parameter === undefined ? fc.integer({ min, max: 999 }) : fc.integer({ min: 0, max: 100 }).map((share) => min + ((max - min) * share) / 100)
    return fc.record({
      target: fc.constant(innerTarget({ id: ID, parameter })),
      keys: fc.uniqueArray(fc.record({ t: fc.integer({ min: 0, max: 59 }).map((at) => at / 60), value }), { minLength: 1, maxLength: 4, selector: ({ t }) => t }),
    })
  })
  return fc
    .record({ ease: fc.constantFrom(...CURVES), tracks: fc.uniqueArray(track, { minLength: 1, maxLength: 4, selector: ({ target }) => target }) })
    .map(({ ease, tracks }) => ({ tool, page: { format: 'axis/2', elements: [{ id: ID, tool: tool.id }], timeline: { seconds: 2, fps: 30, ease, tracks } satisfies PageTimeline } as AxisPage }))
})

export const properties: Property[] = [
  {
    name: "page motion: a picture's own tracks are written as they were read, met on their keys, and never leave what the tool takes",
    fix: "no past bug: written with the pictures' own tracks",
    check: () =>
      holds(pages, 300, ({ tool, page }) => {
        const resolved = read(page)
        const { timeline } = resolved
        assert(same(read(setTimeline(page, timeline)).timeline, timeline), 'reading what was written gives another timeline')
        assert(same(read({ ...page, timeline: writeTimeline(timeline) }).timeline, timeline), 'the written timeline is read as another')
        for (const { target, keys } of page.timeline!.tracks) {
          assert(!parseTarget(target), `${target} is also read as a move`)
          const { parameter } = parseInner(target)!
          for (const { t, value } of keys) {
            const now = innerAt(timeline, { id: ID, tool }, t)
            assert(near(Number(parameter === undefined ? now.seed : now.parameters[parameter]), Number(value)), `${target} at ${t} is not what its key says`)
          }
        }
        const element = graphic(page)
        const rest = elementRequest(resolved, element, {})
        assert(same(elementRequest({ ...resolved, timeline: { ...timeline, tracks: [] } }, element, {}), rest), 'the tracks change the still picture')
        for (let i = 0; i < 60; i += 1) {
          const { parameters, seed } = elementRequest(resolved, element, {}, frameTime(timeline, i))
          assert(Number.isInteger(seed) && seed >= 1, `frame ${i} has the seed ${seed}`)
          for (const { id } of innerParameters(tool)) {
            const [min, max] = innerRange({ id: ID, parameter: id }, tool)!
            assert(Number(parameters[id]) >= min && Number(parameters[id]) <= max, `${id} is ${parameters[id]} at frame ${i}`)
          }
        }
      }),
  },
  {
    name: "page motion: a hand on a picture's number keys it, its moves are dragged apart from the element's, and a copy, another tool and a deletion take the tracks along",
    fix: "no past bug: written with the pictures' own tracks",
    check: () =>
      holds(fc.record({ given: pages, frame: fc.integer({ min: 0, max: 59 }), share: fc.integer({ min: 0, max: 100 }), by: fc.integer({ min: -20, max: 20 }) }), 300, ({ given: { tool, page }, frame, share, by }) => {
        const { timeline } = read(page)
        const t = frame / 60
        const { id: parameter } = innerParameters(tool)[0]
        const [min, max] = innerRange({ id: ID, parameter }, tool)!
        const value = min + ((max - min) * share) / 100
        const keyed = read(keyInner(page, timeline, graphic(page), parameter, value, t))
        assert(near(Number(innerAt(keyed.timeline, { id: ID, tool }, t).parameters[parameter]), value), 'the value is not there at the playhead')

        const row = innerRow(ID)
        assert(tracksOf(timeline, row).length === timeline.tracks.length && !tracksOf(timeline, ID).length, 'the tracks are not all in the row of the inside')
        readSegments(timeline, row).forEach((_, index) => read(setTimeline(page, changeSegments(timeline, shiftTurns([turnOf(timeline, row, index)!], by)))))

        const copied = read(duplicateElement(page, ID))
        const copy = copied.elements[1].id
        assert(same(innerAt(copied.timeline, { id: copy, tool }, t), innerAt(timeline, { id: ID, tool }, t)), 'the copy changes differently')
        assert(!removeElement(page, ID).timeline?.tracks.length, 'a deleted picture left its tracks')
        const other = tools.find(({ id }) => id !== tool.id)!
        assert(!read(swapGraphic(page, ID, other.id, other.presets[0].id)).timeline.tracks.length, "another tool kept the old one's tracks")
      }),
  },
  {
    name: 'page motion: every tool with a number has one press that sets it moving, from the picture as it is',
    fix: "no past bug: written with the pictures' own tracks",
    check: () => {
      for (const tool of drawn) {
        for (const preset of tool.presets) {
          const page: AxisPage = { format: 'axis/2', elements: [{ id: ID, tool: tool.id, preset: preset.id }] }
          const element = graphic(page)
          const swung = read(swingInner(page, read(page).timeline, element))
          const [track] = swung.timeline.tracks
          assert(track && track.keys.some(({ value }) => value !== track.keys[0].value), `${tool.id} ${preset.id} does not move`)
          assert(same(elementRequest(swung, element, {}, 0), elementRequest(swung, element, {})), `${tool.id} ${preset.id} starts from another picture`)
        }
      }
    },
  },
]
