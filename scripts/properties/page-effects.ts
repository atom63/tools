import { existsSync } from 'node:fs'
import { stirredAt, type BulgeValues } from '../../src/effects/bulge'
import { ACRYLIC, ACRYLIC_KINDS, TOUCHES } from '../../src/acrylic/acrylic'
import { effectDefaults, EFFECT_IDS, EFFECTS, effectsMove, type EffectId } from '../../src/effects/effects'
import { FOLD_LINES, fitFolds, foldPanels, foldProblem, foldRanges, nextFold, sheetPoint, splitOf, type FoldLine } from '../../src/fold/fold'
import { FINISHES, PATTERNS, SHEET_FINISHES, TINTS } from '../../src/finish/finish'
import { effectPass, pageMoves } from '../../src/page/effects'
import { pageDrawer } from '../../src/page/render'
import { pagePalettes, resolvePage } from '../../src/page/resolve'
import { PAPER_KINDS } from '../../src/paper/paper'
import { FILM, FILM_KINDS, filmDefaults, WEAR } from '../../src/surface/surface'
import type { ResolvedPage } from '../../src/page/types'
import { tools } from '../../src/tools'
import { frameCount } from '../../src/tools/timeline'
import { assert, fc, holds, type Property } from './harness'

const anything = fc.oneof(fc.double(), fc.integer({ min: -5000, max: 5000 }), fc.string(), fc.constant(null), fc.boolean())
/** Some effects with some of their numbers, right and wrong. */
const raw = fc.record(Object.fromEntries(EFFECT_IDS.map((id) => [id, fc.record(Object.fromEntries(EFFECTS[id].map((parameter) => [parameter.id, fc.oneof(anything, fc.double({ min: parameter.min, max: parameter.max, noNaN: true }))])), { requiredKeys: [] })])), { requiredKeys: [] })

const rawPaper = fc.record({ kind: fc.oneof(fc.constantFrom(...PAPER_KINDS), anything), amount: fc.oneof(anything, fc.double({ min: 0, max: 2, noNaN: true })), seed: anything }, { requiredKeys: ['kind'] })

function read(effects: unknown, more: object = {}): ResolvedPage {
  const page = resolvePage({ format: 'axis/2', elements: [], effects, ...more }, tools)
  assert('elements' in page, 'the page is refused')
  return page as ResolvedPage
}

export const properties: Property[] = [
  {
    name: 'page bulge: however short the loop, it rests at both ends and its breath is over',
    fix: 'no past bug: written with the bulge',
    check: () =>
      holds(fc.record({ shake: fc.double({ min: 0.01, max: 1, noNaN: true }), shakes: fc.integer({ min: 1, max: 6 }), breath: fc.constantFrom(0, 0.5, 1), seconds: fc.double({ min: 0.5, max: 12, noNaN: true }) }), 300, ({ seconds, ...given }) => {
        const page = read({ bulge: { amount: 1, ...given } }, { timeline: { seconds, fps: 30, tracks: [] } })
        const bulge = page.effects.bulge as unknown as BulgeValues
        assert(stirredAt(bulge, seconds, 0) === 0 && stirredAt(bulge, seconds, 1)! < 0.002, `it still moves by ${stirredAt(bulge, seconds, 1)}`)
        assert(Math.max(...Array.from({ length: 200 }, (_, i) => stirredAt(bulge, seconds, i / 200)!)) > given.shake * 0.3, 'it does not shake')
        const { uJelly, uBreath } = effectPass(page, 1)!.steps[0].uniforms
        assert(!given.breath || uJelly[2] >= uBreath[0] + uBreath[1], 'the breath is cut off')
      }),
  },
  {
    name: 'page effects: whatever is asked for, what is drawn is in range, reads back the same, and the loop closes',
    fix: 'no past bug: written with the page effects',
    check: () =>
      holds(raw, 300, (given) => {
        const page = read(given)
        assert(Object.keys(page.effects).sort().join() === Object.keys(given).sort().join(), 'an effect that is named is on')
        for (const [id, values] of Object.entries(page.effects) as [EffectId, Record<string, number>][]) {
          assert(Object.keys(values).join() === Object.keys(effectDefaults(id)).join(), `${id} misses a number`)
          for (const { id: name, min, max } of EFFECTS[id]) assert(values[name] >= min && values[name] <= max, `${id}.${name} is ${values[name]}`)
        }
        const again = read(page.effects)
        assert(!again.issues.length && JSON.stringify(again.effects) === JSON.stringify(page.effects), 'the page does not read back what it holds')
        const [start, end] = [0, 1].map((t) => effectPass(page, t)?.steps[0])
        assert(!!start === EFFECT_IDS.some((id) => !!page.effects[id]?.amount), 'a pass is drawn for nothing, or not for something')
        if (!start || !end) return
        for (const value of Object.values(start.uniforms).flat()) assert(Number.isFinite(value), 'the shader is given no number')
        assert(Number.isInteger(end.uniforms.uRipple[3] - start.uniforms.uRipple[3]), 'the ripple does not close its loop')
        assert(pageMoves(page) === effectsMove(page.effects), 'a page without tracks moves when its effects do')
        const next = effectPass(page, 1 / frameCount(page.timeline))!.steps[0]
        assert(!page.effects.grain?.amount || next.uniforms.uGrain[2] !== start.uniforms.uGrain[2], 'the grain stands still')
      }),
  },
  {
    name: 'page paper: whatever is asked for, the shader gets numbers in range, white stays bare sheet, and it lies still',
    fix: 'no past bug: written with the paper',
    check: () =>
      holds(fc.record({ paper: rawPaper, palette: fc.constantFrom(...pagePalettes(tools).map(({ id }) => id)) }), 300, ({ paper, palette }) => {
        const page = read(undefined, { paper, palette })
        assert(!!page.paper === (PAPER_KINDS as string[]).includes(paper.kind as string), 'a page has a paper when it names one')
        const [start, later] = [effectPass(page, 0), effectPass(page, 0.4)]
        assert(!!start === !!page.paper, 'a pass is drawn for nothing, or not for a paper')
        if (!page.paper || !start) return
        const again = read(undefined, { paper: page.paper, palette })
        assert(!again.issues.length && JSON.stringify(again.paper) === JSON.stringify(page.paper), 'the page does not read back what it holds')
        assert(JSON.stringify(start) === JSON.stringify(later) && !pageMoves(page), 'the paper moves')
        const { uGround, uStock, uWhite, uPaper } = start.steps[0].uniforms
        assert([...uStock, ...uWhite].every((value) => value >= 0 && value <= 1) && uPaper.every(Number.isFinite), 'the shader is given no colour or number')
        // Ink is read against `uWhite`; a dark one would leave no room between the sheet and the ink. The gold-flecked
        // sheet is dyed in the ground, dark or light: the shader knows its bare places by the ground itself.
        if (page.paper.kind === 'gold') assert(JSON.stringify(uWhite) === JSON.stringify(uGround) && Math.max(...uStock) >= 0.09, 'a dyed sheet is not the ground, or too dark to be seen')
        else assert(0.299 * uWhite[0] + 0.587 * uWhite[1] + 0.114 * uWhite[2] >= 0.6, 'the bare sheet is taken for ink')
      }),
  },
  {
    name: 'page wear and film: whatever is asked for, the shader gets numbers in range, it reads back the same, and it lies still',
    fix: 'no past bug: written with the wear and the film',
    check: () => {
      const numbers = (ranges: Record<string, { min: number; max: number }>) => Object.fromEntries(Object.entries(ranges).map(([name, { min, max }]) => [name, fc.oneof(anything, fc.double({ min, max, noNaN: true }))]))
      const rawWear = fc.record(numbers(WEAR), { requiredKeys: [] })
      const rawFilm = fc.record({ kind: fc.oneof(fc.constantFrom(...FILM_KINDS), anything), ...numbers(FILM) }, { requiredKeys: ['kind'] })
      return holds(fc.record({ wear: rawWear, film: rawFilm, canvas: fc.constantFrom('4:5', '1:1', '9:16', '16:9') }), 300, (given) => {
        const page = read(undefined, given)
        assert(!!page.wear && !!page.film === (FILM_KINDS as readonly unknown[]).includes(given.film.kind), 'a layer that is named is missing, or one is there that is not')
        for (const [ranges, values] of [[WEAR, page.wear], [FILM, page.film ?? filmDefaults('sleeve')]] as [typeof WEAR | typeof FILM, Record<string, unknown>][])
          for (const [name, { min, max }] of Object.entries(ranges)) assert((values[name] as number) >= min && (values[name] as number) <= max, `${name} is ${values[name]}`)
        const { wear, film } = page
        const again = read(undefined, { wear, ...(film ? { film } : {}) })
        assert(!again.issues.length && JSON.stringify([again.wear, again.film]) === JSON.stringify([wear, film]), 'the page does not read back what it holds')
        const pass = effectPass(page, 0)!
        assert(pass.steps.length === (film ? 2 : 1) && pass.steps.every(({ uniforms }) => Object.values(uniforms).flat().every(Number.isFinite)), 'the shader is given no number')
        assert(JSON.stringify(pass) === JSON.stringify(effectPass(page, 0.4)) && !pageMoves(page), 'the sheet moves')
        assert(pass.steps.every(({ plate }) => plate && existsSync(new URL(`../../public/materials/${plate}.jpg`, import.meta.url))), 'a layer reads a plate that is not there')
        const [x, y, w, h] = film ? pass.steps[1].uniforms.uTaken : [0, 0, 1, 1]
        assert(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 1 + 1e-9 && y + h <= 1 + 1e-9, 'the film reaches past its plate')
      })
    },
  },
  {
    name: 'page acrylic: whatever is asked for, each piece is one step with numbers in range, its plate is there, and it reads back the same',
    fix: 'no past bug: written with the acrylic',
    check: () => {
      const numbers = Object.fromEntries(Object.entries(ACRYLIC).map(([name, { min, max }]) => [name, fc.oneof(anything, fc.double({ min, max, noNaN: true }))]))
      const piece = fc.record({ kind: fc.oneof(fc.constantFrom(...ACRYLIC_KINDS), anything), touch: fc.oneof(fc.constantFrom(...TOUCHES), anything), ...numbers }, { requiredKeys: ['kind'] })
      return holds(fc.record({ pieces: fc.array(fc.option(piece, { nil: undefined }), { minLength: 1, maxLength: 6 }), rotate: fc.double({ min: -180, max: 180, noNaN: true }), canvas: fc.constantFrom('4:5', '1:1', '9:16') }), 200, ({ pieces, rotate, canvas }) => {
        const elements = pieces.map((acrylic, i) => ({ id: `e${i}`, shape: [{ d: 'M0 0H400V300H0Z', fill: 'accent' }], frame: { x: 100 * i, y: 90, w: 500, h: 700 }, ...(acrylic ? { acrylic } : {}) }))
        const page = read(undefined, { canvas, elements, overrides: { e0: { rotate } } })
        const known = pieces.map((item) => !!item && (ACRYLIC_KINDS as unknown[]).includes(item.kind))
        const held = page.elements.map((element) => (element.kind === 'shape' ? element.acrylic : undefined))
        assert(held.every((item, i) => !!item === known[i]), 'a kind that is named is missing, or one is there that is not')
        for (const item of held) for (const [name, { min, max }] of Object.entries(ACRYLIC)) if (item) assert(item[name as keyof typeof ACRYLIC] >= min && item[name as keyof typeof ACRYLIC] <= max, `${name} is out of range`)
        const again = read(undefined, { canvas, elements: elements.map((element, i) => ({ ...element, acrylic: held[i] })) })
        assert(!again.issues.length && JSON.stringify(again.elements) === JSON.stringify(page.elements), 'the page does not read back what it holds')
        const { acrylics, print } = pageDrawer(page, {})(0)
        const steps = effectPass(page, 0, [], acrylics)?.steps ?? []
        assert(steps.length === known.filter(Boolean).length && acrylics.length === steps.length, 'a piece has no step of its own')
        assert(steps.every(({ uniforms, plate }) => Object.values(uniforms).flat().every(Number.isFinite) && existsSync(new URL(`../../public/materials/${plate}.jpg`, import.meta.url))), 'the shader is given no number or no plate')
        // Every plain shape is drawn once: on the page, or on the piece it lies on.
        const drawn = [print, ...acrylics.map(({ over }) => over ?? '')].join('')
        for (const [i, isPiece] of known.entries()) assert(drawn.split(`data-element="e${i}"`).length - 1 === (isPiece ? 0 : 1), `e${i} is not drawn where it lies`)
      })
    },
  },
  {
    name: 'page finishes: whatever is asked for, each element keeps its own plate, the shader gets numbers, and it reads back the same',
    fix: 'no past bug: written with the finishes',
    check: () => {
      const rawFinish = (kinds: string[]) => fc.record({ kind: fc.oneof(fc.constantFrom(...kinds), anything), tint: fc.oneof(fc.constantFrom(...TINTS), anything), pattern: fc.oneof(fc.constantFrom(...PATTERNS), anything), relief: fc.oneof(anything, fc.double({ min: -1, max: 1, noNaN: true })) }, { requiredKeys: ['kind'] })
      return holds(fc.record({ finishes: fc.array(rawFinish(Object.keys(FINISHES)), { minLength: 1, maxLength: 8 }), finish: rawFinish(Object.keys(SHEET_FINISHES)), light: fc.oneof(anything, fc.double({ min: -1, max: 1, noNaN: true })), canvas: fc.constantFrom('4:5', '1:1', '9:16') }), 200, ({ finishes, finish, light, canvas }) => {
        const elements = finishes.map((one, i) => ({ id: `e${i}`, shape: [{ d: `M${i * 100} 0H${i * 100 + 90}V900H${i * 100}Z` }], finish: one }))
        const page = read(undefined, { elements, finish, light, canvas })
        const again = read(undefined, { elements: elements.map((element, i) => ({ ...element, finish: page.elements[i].finish })), finish: page.finish, light: page.light, canvas })
        assert(!again.issues.length && JSON.stringify([again.elements, again.finish, again.light]) === JSON.stringify([page.elements, page.finish, page.light]), 'the page does not read back what it holds')
        const plates = pageDrawer(page, {})(0).finishes
        const kinds = page.elements.flatMap(({ finish: one }) => one ?? [])
        const looks = new Set(kinds.map((one) => JSON.stringify(one)))
        assert(new Set(plates.map((plate) => JSON.stringify(plate.finish))).size === looks.size, 'a finish has no plate')
        assert(new Set(plates.map(({ svg, channel }) => `${channel}${svg}`)).size === plates.length, 'two finishes share a plate and a colour')
        const steps = effectPass(page, 0, plates)?.steps ?? []
        const shown = plates.filter((plate) => plate.finish.kind !== 'white').length + (page.finish ? 1 : 0)
        assert(steps.length === shown, `${steps.length} steps for ${shown} finishes`)
        assert(steps.every(({ uniforms, mask }) => [uniforms, ...(mask?.blur.map((run) => run.uniforms) ?? [])].every((given) => Object.values(given).flat().every(Number.isFinite))), 'the shader is given no number')
        assert(!pageMoves(page), 'the light moves by itself')
      })
    },
  },
  {
    name: 'page fold: the lines kept fit the sheet, a closed page is shorter by what it hides, its cut halves meet, and a press finds what shows',
    fix: 'no past bug: written with the fold',
    check: () => {
      const height = 2000
      const line = fc.record({ at: fc.integer({ min: -100, max: 2100 }), depth: fc.integer({ min: 0, max: 700 }) })
      return holds(fc.record({ asked: fc.array(line, { maxLength: 8 }), amount: fc.double({ min: 0, max: 1, noNaN: true }), x: fc.integer({ min: 0, max: 1600 }), y: fc.integer({ min: 0, max: 2000 }) }), 400, ({ asked, amount, x, y }) => {
        const lines = fitFolds(asked, height)
        assert(lines.length <= FOLD_LINES && lines.every((item, index) => !foldProblem(lines.slice(0, index), item, height)), 'a line that does not fit is kept')
        const page = read(undefined, { fold: { lines: asked } })
        assert(JSON.stringify(page.fold?.lines ?? []) === JSON.stringify(lines), 'the page keeps other lines than the editor')
        const closed = foldPanels({ lines, amount: 1 }, height)
        const hidden = lines.reduce((sum, { depth }) => sum + 2 * depth, 0)
        assert(closed.top === 0 && Math.abs(closed.tall - (height - hidden)) < 1e-6, `closed it is ${closed.tall} tall`)
        lines.forEach((item, index) => {
          // The panel above ends where the lower part of a cut element starts, on the panel below.
          const [above, below] = [closed.panels[2 * index], closed.panels[2 * index + 2]]
          const gap = splitOf({ lines: [item] }, { y: item.at - 1, h: 2 })!.gap
          assert(Math.abs(above.y + above.length - (below.y + item.at + gap - below.from)) < 1e-6, 'the halves do not meet')
          const ranges = foldRanges(lines, index, height)
          for (const key of ['at', 'depth'] as const) for (const value of ranges[key]) {
            const moved: FoldLine[] = lines.map((other, i) => (i === index ? { ...other, [key]: value } : other))
            assert(value !== ranges[key][0] && value !== ranges[key][1] || fitFolds(moved, height).length === lines.length, `${key} ${value} loses a line`)
          }
        })
        const next = nextFold(lines, height)
        assert(!next || fitFolds([...lines, next], height).length === lines.length + 1, 'the next fold does not fit')
        const fold = { lines, amount, thickness: 0.25, ground: '#000000' }
        const found = sheetPoint(fold, { width: 1600, height }, { x, y })
        if (found) assert(found.x >= 0 && found.x <= 1600 && found.y >= 0 && found.y <= height, 'a press lands off the sheet')
        const middle = sheetPoint({ ...fold, amount: 0 }, { width: 1600, height }, { x: 800, y: 1000 })!
        assert(Math.abs(middle.x - 800) < 1e-6 && Math.abs(middle.y - 1000) < 1e-6, 'the open sheet is not where it is')
      })
    },
  },
]
