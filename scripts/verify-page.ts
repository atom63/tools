import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EFFECTS, openBrowser, openSession } from '../cli/browser'
import { run } from '../cli/main'
import { en } from '../src/i18n/messages/en'
import { zh } from '../src/i18n/messages/zh'
import { foldedPage, type FoldedWords } from '../src/layout-editor/foldedPage'
import { samplePage } from '../src/layout-editor/document'
import { backPass, effectPass, lyingPass } from '../src/page/effects'
import { dropLostTracks, effectsAt, lightAt, setTimeline, sweepLight } from '../src/page/motion'
import { LETTER_MOVES } from '../src/motion/letters'
import { PAPER_KINDS } from '../src/paper/paper'
import { FILM_KINDS } from '../src/surface/surface'
import { frameRect, pageGrid } from '../src/page/grid'
import { composePage, drawFrames, drawPictures, elementRequest, elementSvg, framedPictures, inkBounds, lyingPicture, pageDrawer, preparePage, renderPage, sideOf, type PageOutput } from '../src/page/render'
import { pagePhotos } from '../src/page/photos'
import { pagePalettes, resolvePage } from '../src/page/resolve'
import type { AxisPage, ResolvedPage } from '../src/page/types'
import { tools } from '../src/tools'
import { loadAllSampleImages } from '../src/tools/image/store'
import { RATIO_SIZES } from '../src/tools/ratios'
import type { ToolInputValues } from '../src/tools/types'
import { readToolAsset } from './toolAssets'

/*
 * Page files (axis/2): reading, every tool as an element, placing, text, and the CLI. Pixels are drawn in
 * Chromium. Run with `npm run verify:page`; throws on the first failure.
 */

async function check(name: string, body: () => void | Promise<void>) {
  await body()
  console.log(`ok ${name}`)
}

const page = (fields: Partial<AxisPage> & Record<string, unknown> = {}) => ({ format: 'axis/2', elements: [], ...fields })

function resolved(raw: unknown): ResolvedPage {
  const result = resolvePage(raw, tools)
  assert.ok('elements' in result, `expected a page, got ${JSON.stringify(result.issues)}`)
  return result
}

/** The page drawn with sample pictures only; `measure` reads the pixels of its framed pictures, as the CLI does. */
async function draw(raw: unknown, measure?: (svg: string, width: number, height: number) => Promise<{ data: ArrayLike<number> }>): Promise<PageOutput & { page: ResolvedPage; inputs: Record<string, ToolInputValues> }> {
  const read = resolved(raw)
  const inputs: Record<string, ToolInputValues> = {}
  for (const element of read.elements) {
    if (element.kind !== 'graphic') continue
    inputs[element.id] = { ...element.config.texts }
    for (const [id, ref] of Object.entries(element.config.images)) if ('sample' in ref) inputs[element.id][id] = `sample:${ref.sample}`
  }
  await preparePage(read, inputs, readToolAsset)
  const pictures = drawPictures(read, inputs)
  if (measure) for (const item of framedPictures(read, pictures)) item.ink = inkBounds((await measure(item.svg, item.width, item.height)).data, item.width, item.height, item.background) ?? item.ink
  return { ...renderPage(read, pictures), page: read, inputs }
}

const paths = (raw: unknown, level: 'error' | 'warning') => resolvePage(raw, tools).issues.filter((issue) => issue.level === level).map((issue) => issue.path)

await check('a paper is read, and a page has none without a kind it knows', () => {
  const { paper, issues } = resolved(page({ paper: { kind: 'map', amount: 3, seed: 1.5, colour: 'red' } } as never))
  assert.deepEqual(paper, { kind: 'map', amount: 1, seed: 1 })
  assert.deepEqual(issues.map(({ level, path }) => `${level} ${path}`), ['warning paper.amount', 'warning paper.seed', 'warning paper.colour'])
  const without = resolved(page({ paper: { kind: 'silk' } } as never))
  assert.equal(without.paper, undefined)
  assert.deepEqual(without.issues.map(({ path }) => path), ['paper.kind'])
  // One program for all papers took a browser so long to compile that it gave up the graphics card.
  const programs = PAPER_KINDS.map((kind) => effectPass(resolved(page({ paper: { kind } })))!.steps[0].fragment)
  programs.forEach((fragment, index) => assert.ok(fragment.includes(`const int kind = ${index};`), `${PAPER_KINDS[index]} is not drawn by a program of its own`))
  const both = effectPass(resolved(page({ effects: { grain: {} }, paper: { kind: 'riso', amount: 0 } })))!
  assert.equal(both.steps.length, 2)
  assert.ok('uPaper' in both.steps[1].uniforms, 'the paper comes after the effects')
})
await check('wear and a film are read, and lie in their order around the fold', () => {
  const { wear, film, issues } = resolved(page({ wear: { dirt: 3, sheen: 0.2, rust: 1 }, film: { kind: 'sleeve', shine: 1.5, seed: 0 } } as never))
  assert.deepEqual(wear, { dirt: 1, wear: 1, sheen: 0.2, seed: 1 })
  assert.deepEqual(film, { kind: 'sleeve', amount: 1, shine: 1.5, seed: 1 })
  assert.deepEqual(issues.map(({ path }) => path), ['wear.dirt', 'wear.rust', 'film.seed'])
  const without = resolved(page({ wear: true, film: { kind: 'foil' } } as never))
  assert.deepEqual([without.wear, without.film], [undefined, undefined])
  assert.deepEqual(without.issues.map(({ path }) => path), ['wear', 'film.kind'])
  const pass = effectPass(resolved(page({ film: { kind: 'pulled' }, fold: { lines: [{ at: 500, depth: 200 }] }, wear: {}, paper: { kind: 'riso' }, effects: { grain: {} } })))!
  assert.deepEqual(pass.steps.map(({ uniforms }) => ['uGrain', 'uPaper', 'uWear', 'uPanels', 'uFilm'].find((name) => name in uniforms)), ['uGrain', 'uPaper', 'uWear', 'uPanels', 'uFilm'])
})
await check('acrylic is read off a shape, comes after the film, and carries what lies in front of it', () => {
  const square = (id: string, more: object = {}) => ({ id, shape: [{ d: 'M0 0H100V100H0Z', fill: '#ff0000' }], frame: { x: 200, y: 200, w: 800, h: 800 }, ...more })
  const read = resolved(page({ film: { kind: 'pulled' }, elements: [square('under'), square('sheet', { acrylic: { kind: 'leaning', gap: 9, touch: 'corner', wet: 1 } }), square('on'), square('second', { acrylic: { kind: 'clear', seed: 2 } })] } as never))
  assert.deepEqual(read.issues.map(({ level, path }) => `${level} ${path}`).sort(), ['warning elements.1.acrylic.gap', 'warning elements.1.acrylic.touch', 'warning elements.1.acrylic.wet'])
  const { svg, print, acrylics } = pageDrawer(read, {})(0)
  assert.ok(['under', 'sheet', 'on', 'second'].every((id) => svg.includes(`data-element="${id}"`)), 'the vector page misses an element')
  assert.ok(print.includes('data-element="under"') && !/data-element="(sheet|on|second)"/.test(print), 'the page is printed with what lies on the acrylic')
  assert.ok(acrylics[0].over!.includes('data-element="on"') && !acrylics[0].over!.includes('data-element="under"') && !acrylics[1].over, 'a piece carries the wrong elements')
  assert.equal(acrylics[0].colour, '#ff0000')
  assert.deepEqual(effectPass(read, 0, [], acrylics)!.steps.map(({ uniforms }) => ['uFilm', 'uFrost', 'uHow'].find((name) => name in uniforms)), ['uFilm', 'uHow', 'uHow'])
  assert.deepEqual(resolved(page({ elements: [square('a', { acrylic: { kind: 'jelly' } }), square('b', { side: 'back', acrylic: { kind: 'clear' } })] } as never)).issues.map(({ path }) => path), ['elements.0.acrylic.kind', 'elements.1.acrylic'])
  const hidden = resolved(page({ elements: [square('a', { acrylic: { kind: 'clear' } })], overrides: { a: { hidden: true } } } as never))
  assert.equal(effectPass(hidden, 0, [], pageDrawer(hidden, {})(0).acrylics), undefined, 'a hidden piece is drawn')
})
await check('a finish is read, each kind with its own fields, and is drawn between the paper and the wear', () => {
  const disc = { id: 'disc', shape: [{ d: 'M0 0H400V400H0Z' }] }
  const read = (finish: unknown, more: object = {}) => resolved(page({ elements: [{ ...disc, finish }], ...more } as never))
  assert.deepEqual(read({ kind: 'foil' }).elements[0].finish, { kind: 'foil', tint: 'gold', relief: -0.3 })
  const wrong = read({ kind: 'uv', relief: -1, tint: 'gold' }, { finish: { kind: 'holo-board', pattern: 'waves' }, light: 2 })
  assert.deepEqual([wrong.elements[0].finish, wrong.finish, wrong.light], [{ kind: 'uv', relief: 0 }, { kind: 'holo-board', tint: 'silver', pattern: 'cats-eye' }, 0])
  assert.deepEqual(wrong.issues.map(({ level, path }) => `${level} ${path}`).sort(), ['warning elements.0.finish.relief', 'warning elements.0.finish.tint', 'warning finish.pattern', 'warning light'])
  const none = read({ kind: 'glitter' })
  assert.deepEqual([none.elements[0].finish, none.issues.map(({ path }) => path)], [undefined, ['elements.0.finish.kind']])

  const names = (raw: ResolvedPage) => {
    const { finishes } = pageDrawer(raw, {})(0)
    return effectPass(raw, 0, finishes)?.steps.map(({ uniforms }) => ['uPaper', 'uWhat', 'uWear', 'uFilm'].find((name) => name in uniforms)! + (uniforms.uWhat?.[0] ?? ''))
  }
  const layers = { paper: { kind: 'riso' }, wear: {}, film: { kind: 'pulled' } }
  assert.deepEqual(names(read({ kind: 'foil' }, { ...layers, finish: { kind: 'board' } })), ['uPaper', 'uWhat1', 'uWhat1', 'uWear', 'uFilm'])
  assert.deepEqual(names(read({ kind: 'uv' }, { ...layers, finish: { kind: 'holo-film' } })), ['uPaper', 'uWhat3', 'uWhat6', 'uWear', 'uFilm'], 'the holographic film is not over the finishes')
  assert.equal(names(read({ kind: 'white' })), undefined, 'white ink does something without a board')
  assert.equal(names(read({ kind: 'foil' }, { overrides: { disc: { hidden: true } } })), undefined, 'a hidden element shines')
  const tooth = (kind: string) => {
    const raw = read({ kind: 'foil' }, { paper: { kind } })
    return effectPass(raw, 0, pageDrawer(raw, {})(0).finishes)!.steps.find(({ uniforms }) => 'uFeel' in uniforms)!.uniforms.uFeel[0]
  }
  for (const kind of ['board', 'black', 'laid', 'corrugated', 'gold']) assert.ok(tooth(kind) > tooth('thermal'), `foil is as smooth on ${kind} as on a receipt`)
})
await check('embossing takes nothing from what lies under it: not foil, not white ink, not the ink of the text on it', async () => {
  const at = { x: 200, y: 200, w: 800, h: 800 }
  const square = (id: string, finish?: object, more: object = {}) => ({ id, shape: [{ d: 'M0 0H100V100H0Z' }], frame: at, ...(finish ? { finish } : {}), ...more })
  const drawn = async (...elements: object[]) => {
    const read = resolved(page({ elements } as never))
    await preparePage(read, {}, readToolAsset)
    return pageDrawer(read, {})(0)
  }
  const { finishes } = await drawn(square('white', { kind: 'white' }), square('foil', { kind: 'foil' }), square('blind', { kind: 'emboss' }), square('ink'))
  const [white, foil, blind] = ['white', 'foil', 'emboss'].map((kind) => finishes.find(({ finish }) => finish.kind === kind)!)
  assert.ok(white.svg !== foil.svg && !white.svg.includes('data-element="ink"'), 'the white ink is cut away by the print on it')
  assert.ok(!foil.svg.includes('data-element="blind"') && !blind.svg.includes('data-element="ink"'), 'the embossing takes the foil away, or the print the embossing')
  assert.deepEqual(finishes.map(({ finish }) => finish.kind), ['white', 'foil', 'emboss'], 'they are not put on in the order the elements lie')
  const words = { id: 'words', text: '一', face: 'hanSans', size: 600, frame: at }
  const turned = await drawn(square('blind', { kind: 'emboss' }, { textOver: 'background' }), words)
  assert.ok(turned.svg.includes('blind__over') && !turned.print.includes('blind__'), 'text on a blind shape is turned in the print, or not in the SVG')
})
await check('the light sweeps over a page from one side to the other and back, and goes with the last finish', () => {
  const shiny = page({ elements: [{ id: 'disc', shape: [{ d: 'M0 0H400V400H0Z' }], finish: { kind: 'foil' } }] } as never)
  const swept = resolved(setTimeline(shiny as AxisPage, sweepLight(resolved(shiny).timeline)))
  assert.deepEqual(swept.issues, [])
  assert.deepEqual([0, 0.25, 0.5].map((t) => lightAt(swept, t).toFixed(1).replace('-0.0', '0.0')), ['-1.0', '0.0', '1.0'])
  assert.equal(lightAt(resolved({ ...shiny, light: 0.4 }), 0.7), 0.4)
  const raw = setTimeline(shiny as AxisPage, sweepLight(resolved(shiny).timeline))
  assert.equal(dropLostTracks(raw).timeline?.tracks.length, 1)
  assert.equal(dropLostTracks({ ...raw, elements: [] }).timeline?.tracks.length, 0, 'the light still sweeps over nothing')
})
await check('a fold is read, comes after the paper, and cuts only what is asked to be cut', () => {
  const { fold, issues, timeline } = resolved(page({
    fold: { lines: [{ at: 1300, depth: 190 }, { at: 292, depth: 292 }, { at: 1400, depth: 100 }, { at: 1900, depth: 80 }], amount: 2, ground: 'red', side: 1 },
    timeline: { seconds: 2, fps: 30, tracks: [{ target: 'fold.amount', keys: [{ t: 0, value: 1 }, { t: 0.5, value: 0 }, { t: 0.6, value: 3 }] }] },
  } as never))
  assert.deepEqual(fold, { lines: [{ at: 292, depth: 292 }, { at: 1300, depth: 190 }], amount: 1, thickness: 0.25, ground: '#08060a' })
  assert.deepEqual(issues.map(({ path }) => path), ['fold.lines.2', 'fold.lines.3', 'fold.amount', 'fold.ground', 'fold.side', 'timeline.tracks.0.keys.2.value'])
  assert.equal(timeline.tracks.length, 1)
  assert.deepEqual(paths(page({ timeline: { seconds: 2, fps: 30, tracks: [{ target: 'fold.amount', keys: [{ t: 0, value: 1 }] }] } }), 'warning'), ['timeline.tracks.0'], 'a page without a fold has a track for it')
  const pass = effectPass(resolved(page({ paper: { kind: 'riso' }, fold: { lines: [{ at: 500, depth: 200 }] } })))!
  assert.ok('uPanels' in pass.steps[1].uniforms, 'the fold comes after the paper')
})
await check('sheets lie on a page, printed on both sides', () => {
  const sheets = { note: { canvas: '9:16', mono: true, fold: { lines: [{ at: 900, depth: 300 }] }, elements: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B', side: 'back' }] } }
  const { elements: [lying], issues } = resolved(page({ sheets, elements: [{ id: 'note', sheet: 'note', flip: true, frame: { x: 100, y: 100, w: 800, h: 900 } }] } as never))
  assert.deepEqual(issues, [])
  assert.ok(lying.kind === 'sheet' && lying.flip && lying.sheet.mono)
  const pass = lyingPass(lying.sheet, lying.flip)
  assert.ok(pass.clear)
  assert.deepEqual(pass.steps.at(-1)!.uniforms.uLies, [1, 1, 1, 1], 'turned over, printed on its back, nothing around it, black on white')
  assert.deepEqual(effectPass(resolved(page({ sheets: undefined, elements: [{ id: 'a', text: 'A' }], fold: sheets.note.fold } as never)))!.steps[0].uniforms.uLies, [0, 0, 0, 0])
  assert.deepEqual(paths(page({ elements: [{ id: 'note', sheet: 'gone' }] } as never), 'error'), ['elements.0.sheet'])
  // A finish goes with the side it is on, and what lies on a metallic board has white under it.
  const foiled = resolved(page({ finish: { kind: 'board' }, fold: sheets.note.fold, sheets, elements: [{ id: 'gold', shape: [{ d: 'M0 0H100V100H0Z' }], side: 'back', finish: { kind: 'foil' } }, { id: 'note', sheet: 'note', finish: { kind: 'foil' }, frame: { x: 100, y: 100, w: 800, h: 900 } }] } as never))
  const [front, back] = (['front', 'back'] as const).map((side) => renderPage(sideOf(foiled, side), { note: lyingPicture(lying.sheet, 'data:image/png;base64,', '#ffffff') }).finishes)
  assert.deepEqual([front, back].map((plates) => plates.map(({ finish }) => finish.kind)), [['white'], ['foil']])
  assert.ok(!front[0].svg.includes('<image'), 'the plate holds the whole picture of the sheet')
  assert.deepEqual(backPass(foiled, back)!.steps.flatMap(({ uniforms }) => ('uWhat' in uniforms ? [1] : [])), [1], 'the back has its foil and not the board')
  assert.deepEqual(paths(page({ sheets: { note: { ...sheets.note, film: {} } }, elements: [{ id: 'note', sheet: 'note', fit: 'cover' }] } as never), 'warning'), ['sheets.note.film', 'elements.0.fit'])
  // The page's own paper stops at the sheet's edge.
  const under = effectPass(resolved(page({ paper: { kind: 'map' }, sheets, elements: [{ id: 'note', sheet: 'note', frame: { x: 100, y: 100, w: 800, h: 900 } }] } as never)))!.steps[0].uniforms
  assert.deepEqual(under.uSheet0.slice(0, 2), [500, 550])
})
await check('an element cut at a fold is drawn in two parts, the lower one below the pleat', async () => {
  const text = (split: boolean) => page({ elements: [{ id: 'a', text: 'HH', size: 400, frame: { x: 100, y: 300, w: 1400, h: 400 }, anchor: 'center', split }], fold: { lines: [{ at: 500, depth: 200 }] } } as never)
  const [whole, cut] = [await draw(text(false)), await draw(text(true))]
  assert.equal(whole.svg.match(/data-element="a"/g)?.length, 1)
  assert.equal(cut.svg.match(/data-element="a"/g)?.length, 2)
  assert.ok(cut.svg.includes('<g transform="translate(0 400)">'), 'the lower part is not twice the depth down')
})
await check('a sheet shows the page under it softened and says the same words, and a tape is cut to its frame', async () => {
  const words = { id: 'title', text: '落地之前', size: 300, frame: { x: 100, y: 100, w: 1400, h: 400 } }
  const sheet = { id: 'sheet', tool: 'overlay-sheet', preset: 'follow', frame: { x: 400, y: 500, w: 900, h: 1130 } }
  const over = { id: 'note', text: '南站', size: 60, frame: { x: 100, y: 1800, w: 400, h: 100 } }
  const drawn = await draw(page({ elements: [words, sheet, over], overrides: { sheet: { rotate: 5 } } } as never))
  const [under, through] = [drawn.svg.indexOf('<g id="sheet__under">'), drawn.svg.indexOf('<use href="#sheet__under"')]
  assert.ok(under > 0 && through > under, 'the page under the sheet is not drawn through it')
  const at = (id: string) => drawn.svg.indexOf(`data-element="${id}"`)
  assert.ok(under < at('title') && at('title') < through && through < at('sheet') && at('sheet') < at('note'), 'the sheet lies in the wrong place')
  const ask = (raw: unknown, id: string) => {
    const read = resolved(raw)
    const element = read.elements.find((item) => item.id === id)!
    assert.ok(element.kind === 'graphic')
    return elementRequest(read, element, { ...element.config.texts })
  }
  const follows = ask(page({ elements: [words, sheet, over] } as never), 'sheet')
  assert.deepEqual([follows.inputs.title, follows.inputs.note], ['落地之前', '南站'])
  const alone = ask(page({ elements: [words, { ...sheet, inputs: { title: '另一张' } }] } as never), 'sheet')
  assert.equal(alone.inputs.title, '另一张', 'its own words go first')
  assert.equal(ask(page({ elements: [words, { ...sheet, parameters: { 'sheet.follow': false } }] } as never), 'sheet').inputs.title, '', 'it follows although it is told not to')
  const tape = page({ elements: [{ id: 'tape', tool: 'tape', frame: { x: 200, y: 200, w: 500, h: 100 } }], overrides: { tape: { rotate: -30 } } } as never)
  assert.deepEqual(ask(tape, 'tape').place, { turn: -30, w: 500, h: 100 })
  const [{ box }] = (await draw(tape)).placed
  assert.deepEqual([box.x, box.y, box.w, box.h].map(Math.round), [200, 200, 500, 100], 'the tape does not fill its frame')
})
await check('a card shows what is under it in one colour of its own, and the ground not at all', async () => {
  const big = { id: 'big', text: '回声', size: 600, frame: { x: 100, y: 100, w: 1400, h: 800 } }
  const under = async (color: string) => {
    const card = { id: 'card', tool: 'cut-card', parameters: { 'card.color': color }, frame: { x: 300, y: 300, w: 1000, h: 1400 } }
    const { svg } = await draw(page({ elements: [big, card] } as never))
    const [, tables, matrix, shows] = /<filter id="card__under__soft"[^>]*>.*?<feComponentTransfer>(.*?)<\/feComponentTransfer><feColorMatrix values="([^"]+)" \/><feComponentTransfer><feFuncA type="table" tableValues="([^"]+)"/.exec(svg) ?? []
    assert.ok(tables && svg.indexOf('<g id="card__under">') < svg.indexOf('<use href="#card__under"'), 'the page is not drawn through the card')
    const rows = matrix.split(' ').map(Number)
    const ground = resolved(page()).palette.roles.background
    // What the filter makes of a colour: how opaque it is.
    const read = (values: string, value: number) => {
      const steps = values.split(' ').map(Number)
      const at = Math.min(1, Math.max(0, value)) * (steps.length - 1)
      const low = Math.min(steps.length - 2, Math.floor(at))
      return steps[low] + (steps[low + 1] - steps[low]) * (at - low)
    }
    const seen = (hex: string) => read(shows, [...tables.matchAll(/tableValues="([^"]+)"/g)].reduce((sum, [, values], i) => sum + rows[15 + i] * read(values, parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16) / 255), rows[19]))
    assert.equal(seen(ground), 0, 'the bare page shows as a haze')
    for (const ink of ['#000000', '#e0482b', '#2b4bd8']) assert.ok(seen(ink) > 0.65, `${ink} hardly shows through`)
    // Type on a coloured shape, all of it under the card.
    assert.ok(seen('#000000') - seen('#e0482b') > 0.2, 'black type is lost on a coloured shape')
    return rows[4]
  }
  assert.ok((await under('brown')) > 0.7 && (await under('black')) > 0.7, 'a dark card does not show it pale')
  assert.ok((await under('white')) < 0.2 && (await under('grey')) < 0.2, 'a light card shows it pale, so hardly at all')
})
await check('ribbed glass bends the page under it in its own px, turned back and forth with the pane', async () => {
  const big = { id: 'big', text: '回声', size: 600, frame: { x: 100, y: 100, w: 1400, h: 800 } }
  const glass = { id: 'glass', tool: 'ribbed-glass', frame: { x: 300, y: 300, w: 1000, h: 1400 } }
  for (const rotate of [0, 30]) {
    const { svg } = await draw(page({ elements: [big, glass], overrides: { glass: { rotate } } } as never))
    assert.match(svg, /<filter id="glass__under__soft"[^>]*>.*?<feDisplacementMap/, 'the page is not bent')
    const [, there, back] = /<g transform="([^"]+)"><g filter="url\(#glass__under__soft\)"><g transform="([^"]+)">/.exec(svg) ?? []
    assert.ok(there && back, 'the page is not laid in the px of the pane')
    // Laid there and back, a point of the page is where it was, or the page would shift under plain glass.
    const run = (transform: string, [x, y]: number[]) => [...transform.matchAll(/(\w+)\(([^)]+)\)/g)].reverse().reduce(([x, y], [, name, values]) => {
      const [a, b = 0, c = 0] = values.split(' ').map(Number)
      if (name === 'translate') return [x + a, y + b]
      if (name === 'scale') return [x * a, y * a]
      // `rotate(degrees x y)` turns about a point.
      const turn = (a * Math.PI) / 180
      return [b + (x - b) * Math.cos(turn) - (y - c) * Math.sin(turn), c + (x - b) * Math.sin(turn) + (y - c) * Math.cos(turn)]
    }, [x, y])
    for (const point of [[0, 0], [1600, 0], [700, 1900]]) {
      const [x, y] = run(there, run(back, point))
      assert.ok(Math.hypot(x - point[0], y - point[1]) < 0.5, `turned ${rotate}: ${point} comes back at ${x}, ${y}`)
    }
  }
})
await check('construction lines stop at small type and run on behind it', async () => {
  const block = { id: 'block', shape: [{ d: 'M0 0H100V100H0Z' }], frame: { x: 400, y: 800, w: 600, h: 600 } }
  const lines = { id: 'lines', tool: 'construction', parameters: { 'lines.style': 'edges', 'lines.count': 1, 'lines.numbers': false }, frame: { x: 0, y: 0, w: 1600, h: 2000 } }
  /** The uprights drawn at x = 400, as pairs of ends. */
  const uprights = async (size: number, rotate = 0) => {
    const { svg, page: read } = await draw(page({ elements: [block, lines, { id: 'note', text: '国国国国', size, frame: { x: 300, y: 300, w: 400, h: 120 } }], overrides: { note: { rotate } } } as never))
    const own = svg.slice(svg.indexOf('lines__lines'))
    return { box: composePage(read, {}).layers.find(({ id }) => id === 'note')!.box, ends: [...own.matchAll(/<path d="M400 ([\d.]+)L400 ([\d.]+)" \/>/g)].map(([, a, b]) => [Number(a), Number(b)].sort((p, q) => p - q)) }
  }
  const { box, ends } = await uprights(60)
  assert.equal(ends.length, 2, 'the line is not in two pieces')
  const [above, under] = ends.sort((a, b) => a[0] - b[0])
  assert.ok(above[0] === 0 && under[1] === 2000, 'the line does not run on behind the type')
  assert.ok(Math.abs(box.y - above[1] - 14) < 1 && Math.abs(under[0] - box.y - box.h - 14) < 1, `the gap ${above[1]} to ${under[0]} is not round ${JSON.stringify(box)}`)
  assert.equal((await uprights(60, 40)).ends.length, 2, 'a turned note is crossed')
  assert.equal((await uprights(180)).ends.length, 1, 'large type cuts the line')
  // In every style, nothing that is drawn has a point on the note.
  for (const style of ['edges', 'nodes', 'measure', 'rays']) {
    const tall = { ...block, frame: { x: 500, y: 300, w: 600, h: 1000 } }
    const other = { ...block, id: 'other', frame: { x: 520, y: 1500, w: 500, h: 300 } }
    for (const at of [{ x: 300, y: 770 }, { x: 600, y: 520 }, { x: 600, y: 1360 }]) {
      const { svg, page: read } = await draw(page({ elements: [tall, other, { ...lines, parameters: { ...lines.parameters, 'lines.style': style, 'lines.count': 2 } }, { id: 'note', text: '国国国国国国', size: 60, frame: { ...at, w: 400, h: 120 } }] } as never))
      const { box } = composePage(read, {}).layers.find(({ id }) => id === 'note')!
      const drawn = svg.slice(svg.indexOf('lines__lines"><rect'), svg.indexOf('data-element="note"'))
      const inside = (x: number, y: number) => x > box.x && x < box.x + box.w && y > box.y && y < box.y + box.h
      for (const [d] of drawn.matchAll(/(?<=<path d=")M[^"CZ]*(?=")/g)) {
        for (const run of d.split('M').slice(1)) {
          const points = run.split('L').map((pair) => pair.split(' ').map(Number))
          points.slice(1).forEach(([x, y], i) => {
            for (let t = 0; t <= 1; t += 0.02) assert.ok(!inside(points[i][0] + (x - points[i][0]) * t, points[i][1] + (y - points[i][1]) * t), `${style}: a line lies on the note at ${JSON.stringify(at)}`)
          })
        }
      }
      for (const [, x, y, r] of drawn.matchAll(/<circle cx="([\d.-]+)" cy="([\d.-]+)" r="([\d.]+)"/g)) {
        for (let a = 0; a < 6.28; a += 0.02) assert.ok(!inside(Number(x) + Number(r) * Math.cos(a), Number(y) + Number(r) * Math.sin(a)), `${style}: a circle lies on the note at ${JSON.stringify(at)}`)
      }
    }
  }
})

await check('construction lines stand on the elements of the page and follow them', async () => {
  const lines = { id: 'lines', tool: 'construction', parameters: { 'lines.style': 'measure', 'lines.numbers': false, 'lines.reach': 0 }, frame: { x: 0, y: 0, w: 1600, h: 2000 } }
  const block = { id: 'block', shape: [{ d: 'M0 0H100V100H0Z' }], frame: { x: 400, y: 600, w: 500, h: 500 } }
  const drawn = async (override: object) => {
    const { svg } = await draw(page({ elements: [block, lines], overrides: { block: override } } as never))
    const [, body] = /data-element="lines"[^>]*>(.*?)<\/g><\/g>/s.exec(svg) ?? []
    assert.ok(body, 'no lines are drawn')
    return [...body.matchAll(/<path d="M(\S+) (\S+)L(\S+) (\S+)"/g)].slice(0, 2).map((match) => match.slice(1).map(Number))
  }
  const [width, height] = await drawn({})
  assert.deepEqual([width[0], width[2], height[1], height[3]], [400, 900, 600, 1100], 'the lines are not as long as the block')
  // Cut at a fold, the block stands in two places, each with its own height.
  const split = await draw(page({ elements: [{ ...block, split: true }, lines], fold: { lines: [{ at: 850, depth: 200 }] } } as never))
  const downs = [...(split.svg.split('data-element="lines"')[1]).matchAll(/<path d="M(\S+) (\S+)L(\S+) (\S+)" \/>/g)].map((match) => match.slice(1).map(Number)).filter(([x, , to]) => x === to).map(([, y, , to]) => `${y} ${to}`)
  assert.ok(downs.includes('600 850') && downs.includes('1250 1500') && !downs.includes('600 1100'), `the block's halves are measured as ${downs}`)
  const faded = await draw(page({ elements: [block, { ...lines, finish: { kind: 'foil' } }], overrides: { lines: { opacity: 0 } } } as never))
  assert.match(faded.finishes[0].svg, /opacity="0"/, 'lines out of sight keep their foil')
  const onBoard = await draw(page({ elements: [lines, { id: 'glass', tool: 'ribbed-glass' }, block], finish: { kind: 'board' } } as never))
  assert.ok(!onBoard.finishes.some(({ finish }) => finish.kind === 'white'), 'clear glass or lines hide the metal of the board')
  const [turned] = await drawn({ rotate: 90 })
  assert.ok(Math.abs(turned[0] - turned[2]) < 0.1 && Math.abs(Math.abs(turned[1] - turned[3]) - 500) < 0.1, 'the lines do not turn with the block')
})
await check('the paper knows where a sheet lies, as it is turned, hidden and moved', () => {
  const sheet = { id: 'sheet', tool: 'overlay-sheet', align: 'center', anchor: 'center', frame: { x: 400, y: 500, w: 800, h: 1000 } }
  const said = (extra: object, t = 0) => effectPass(resolved(page({ paper: { kind: 'map' }, elements: [sheet], ...extra } as never)), t)!.steps[0].uniforms
  const turned = said({ overrides: { sheet: { rotate: 90, opacity: 0.5 } } })
  // 1376 x 1776 of its own canvas is the sheet, as high as the frame.
  assert.deepEqual(turned.uSheet0.map(Math.round), [800, 1000, 387, 500])
  assert.deepEqual(turned.uLies0, [Math.PI / 2, 0.5])
  const cut = effectPass(resolved(page({ paper: { kind: 'map' }, elements: [{ ...sheet, fit: 'cover', frame: { x: 300, y: 200, w: 300, h: 800 } }] } as never)))!.steps[0].uniforms
  assert.deepEqual(cut.uSheet0.map(Math.round), [450, 600, 150, 400], 'a sheet that covers its frame is not cut to it')
  const loose = { ...sheet, frame: undefined }
  assert.deepEqual(effectPass(resolved(page({ paper: { kind: 'map' }, elements: [loose] } as never)))!.steps[0].uniforms.uSheet0.slice(0, 2), [800, 1000], 'a sheet without a frame lies on the whole page')
  assert.deepEqual(said({ overrides: { sheet: { hidden: true } } }).uLies0, [0, 0])
  const timeline = { seconds: 1, fps: 10, ease: 'linear', tracks: [{ target: 'sheet.position', keys: [{ t: 0, value: [0, 0] }, { t: 0.5, value: [100, 40] }] }] }
  const [rest, moved] = [said({ timeline }), said({ timeline }, 0.5)]
  assert.deepEqual([moved.uSheet0[0] - rest.uSheet0[0], moved.uSheet0[1] - rest.uSheet0[1]].map(Math.round), [100, 40], 'the paper leaves the sheet behind when it moves')
  // A tape across the sheet's edge goes with the sheet, whole; one beside it, or under it, has the page's paper on it.
  const tape = { id: 'tape', tool: 'tape', frame: { x: 700, y: 440, w: 200, h: 100 } }
  const holding = (elements: object[], extra = {}) => effectPass(resolved(page({ paper: { kind: 'map' }, elements, ...extra } as never)))!.steps[0].uniforms
  const upright = { ...sheet, frame: { x: 400, y: 500, w: 800, h: 1032 } }
  assert.deepEqual(holding([upright, tape]).uSheet0, [800, 490, 100, 50])
  for (const elements of [[tape, upright], [upright, { ...tape, frame: { x: 700, y: 100, w: 200, h: 100 } }], [tape], [upright, { ...tape, preset: 'clip' }]]) assert.ok(!Object.values(holding(elements)).some((box) => box[1] === 490 || box[1] === 150))
})
await check('effects are read, with a warning for each number they cannot use', () => {
  const { effects, issues } = resolved(page({ effects: { grain: { amount: 0.5 }, halftone: { cell: 1000, dots: 2 }, ripple: { waves: 1.5 }, blur: {} } }))
  assert.deepEqual(effects, { grain: { amount: 0.5, size: 2.5 }, halftone: { amount: 1, cell: 10, angle: 45 }, ripple: { amount: 24, length: 480, angle: 90, waves: 1 } })
  assert.deepEqual(issues.map(({ level, path }) => `${level} ${path}`), ['warning effects.halftone.cell', 'warning effects.halftone.dots', 'warning effects.ripple.waves', 'warning effects.blur'])
  assert.equal(effectPass(resolved(page())), undefined)
  assert.equal(effectPass(resolved(page({ effects: { grain: { amount: 0 } } }))), undefined)
})
await check('the strength of an effect goes along a track of its own, and the track goes with the effect', () => {
  const timeline = { seconds: 2, fps: 30, ease: 'linear', tracks: [{ target: 'effects.bulge.amount', keys: [{ t: 0, value: 0 }, { t: 0.5, value: 1 }] }, { target: 'effects.grain.amount', keys: [{ t: 0, value: 1 }] }] }
  const raw = page({ effects: { bulge: { shake: 0, breath: 0, amount: 0 } }, timeline } as never) as AxisPage
  const read = resolved(raw)
  assert.deepEqual(read.issues.map(({ path }) => path), ['timeline.tracks.1'], 'an effect that is off is keyed')
  assert.deepEqual([0, 0.25, 0.5].map((t) => effectsAt(read, t).bulge!.amount), [0, 0.5, 1])
  assert.ok(effectPass(read, 0) && effectPass(read, 0.5)!.steps[0].uniforms.uBulge[3] === 1, 'an effect that starts at nothing is not drawn')
  assert.equal(dropLostTracks({ ...raw, effects: {} }).timeline?.tracks.length, 0)
})
await check('what stays with the print is given the bulge: the paper around a sheet that lies on it, and a finish', () => {
  const { steps } = effectPass(resolved(page({ paper: { kind: 'riso' }, finish: { kind: 'holo-film' }, effects: { bulge: { amount: 1 } } } as never)), 0.05)!
  assert.equal(steps.length, 3)
  for (const { fragment, uniforms } of steps) assert.ok(fragment.includes('unbulged(') && uniforms.uBulge[3] === 1 && uniforms.uJelly[2] > 0, 'a layer lies where the page was flat')
})
await check('the split follows the shake: strong at its hardest, gone at rest, and as it was where nothing moves', () => {
  const split = (t: number, bulge: object | undefined, follow = 1) => effectPass(resolved(page({ effects: { ...(bulge ? { bulge } : {}), chromatic: { amount: 40, follow } } } as never)), t)!.steps[0].uniforms.uChromatic[0]
  const over = Array.from({ length: 120 }, (_, i) => split(i / 120, {}))
  assert.ok(over[0] === 0 && over[119] < 0.01 && Math.max(...over) > 20, `it goes from ${over[0]} to ${Math.max(...over)} and ends at ${over[119]}`)
  assert.equal(split(0, {}, 0.5), 20)
  assert.deepEqual([split(0, undefined), split(0, { shake: 0, breath: 0 })], [40, 40])
  const hardest = (bulge: object) => Math.max(...Array.from({ length: 120 }, (_, i) => split(i / 120, bulge)))
  assert.ok(hardest({ shake: 0.01, breath: 0 }) < 2 && hardest({ amount: 0.01 }) < 2, 'a movement too small to see splits the colours')
  assert.ok(split(0, { shake: 0 }) < 0.01 && hardest({ shake: 0, breath: 1 }) > 10, 'the split does not follow the breath')
})

await check('defaults', () => {
  const read = resolved(page())
  assert.deepEqual([read.canvas, read.palette.id, read.output, read.issues], ['4:5', 'studio-white', { png: { scale: 2 }, svg: false, video: null, separation: null }, []])
})

await check('errors', () => {
  assert.deepEqual(paths({ ...page(), format: 'axis/1' }, 'error'), ['format'])
  assert.deepEqual(paths(page({ canvas: '2:1' as never }), 'error'), ['canvas'])
  assert.deepEqual(paths(page({ palette: 'nope' }), 'error'), ['palette'])
  assert.deepEqual(paths({ format: 'axis/2' }, 'error'), ['elements'])
  const elements = [{ id: 'a', tool: 'contour' }, { id: 'a', tool: 'contour' }, { id: 'B', text: 'x' }, { id: 'c' }, { id: 'd', tool: 'nope' }, { id: 'e', text: ' ' }, 3]
  assert.deepEqual(paths(page({ elements: elements as never }), 'error'), ['elements.1.id', 'elements.2.id', 'elements.3', 'elements.4.tool', 'elements.5.text', 'elements.6'])
})

await check('warnings fall back', () => {
  const raw = page({
    elements: [
      { id: 'a', tool: 'contour', parameters: { 'layout.mode': 'overprint', 'post.grain': 0.5, nope: 1 }, timeline: {} },
      { id: 't', text: 'x', size: 0, face: 'comic', constructor: 1, frame: { columns: [3, 13], rows: [1, 1] } },
      { id: 'c', tool: 'photo-slice', inputs: { caption: 'x' }, fit: 'stretch', align: 'left', frame: { columns: [1, 2] } },
    ] as never,
    grid: { columns: 2.5, rows: 4, nope: 1 },
    overrides: { a: { rotate: 10, opacity: -1, frame: { x: 0, y: 0, w: 0, h: 1 } }, gone: { rotate: 1 } },
    layout: { title: 3, subtitle: 'kept', picture: 't', pick: 0, made: { t: 'title', a: 'title', gone: 'body' }, nope: 1 },
    timeline: { seconds: 1, fps: 10, ease: 'wobble', tracks: [{ target: 'gone.scale', keys: [{ t: 0, value: 1 }] }, { target: 't.scale', keys: [{ t: 0, value: -1 }] }, { target: 't.position', keys: [{ t: 0, value: 3 }, { t: 0.5, value: [1, 2] }] }] },
    t: 1,
    nope: 1,
  })
  const warned = paths(raw, 'warning')
  for (const path of ['elements.0.timeline', 'elements.0.parameters.layout.mode', 'elements.0.parameters.nope', 'elements.1.size', 'elements.1.face', 'elements.1.constructor', 'elements.1.frame', 'elements.2.inputs.caption', 'elements.2.fit', 'elements.2.align', 'elements.2.frame', 'grid.columns', 'grid.nope', 'overrides.a.opacity', 'overrides.a.frame', 'overrides.gone', 'layout.title', 'layout.picture', 'layout.pick', 'layout.made.a', 'layout.made.gone', 'layout.nope', 'timeline.ease', 'timeline.tracks.0', 'timeline.tracks.1', 'timeline.tracks.1.keys.0.value', 'timeline.tracks.2.keys.0.value', 't', 'nope']) {
    assert.ok(warned.includes(path), `no warning for ${path}: ${warned}`)
  }
  const read = resolved(raw)
  assert.deepEqual(read.overrides, { a: { rotate: 10 } })
  assert.deepEqual(read.layout, { subtitle: 'kept', made: { t: 'title' } })
  assert.deepEqual([read.grid.columns, read.grid.rows], [12, 4])
  assert.ok(read.elements[1].kind === 'text' && read.elements[1].text.size === 160)
})

await check('the grid fills the type area, and a grid with no room falls back', () => {
  for (const ratio of Object.keys(RATIO_SIZES) as (keyof typeof RATIO_SIZES)[]) {
    const grid = pageGrid(ratio)!
    const { x, y, w, h } = frameRect(grid, { columns: [1, grid.columns], rows: [1, grid.rows] })
    const { width, height } = RATIO_SIZES[ratio]
    for (const [a, b] of [[x, 96], [y, 96], [x + w, width - 96], [y + h, height - 96]]) assert.ok(Math.abs(a - b) < 1e-6)
    assert.ok(Math.abs(grid.cell.h / grid.cell.w - 1) < 0.1, `${ratio}: a cell is ${grid.cell.w}×${grid.cell.h}`)
  }
  assert.deepEqual(paths(page({ grid: { columns: 24, margin: 400, gutter: 200 } }), 'warning'), ['grid'])
})

await loadAllSampleImages(readToolAsset)

await check('every preset of every tool is an element', async () => {
  let count = 0
  for (const tool of tools) {
    for (const preset of tool.presets) {
      const { svg } = await draw(page({ elements: [{ id: 'one', tool: tool.id, preset: preset.id }, { id: 'two', tool: tool.id, preset: preset.id, seed: 2 }] }))
      const ids = [...svg.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1])
      assert.equal(new Set(ids).size, ids.length, `${tool.id}/${preset.id}: an id is used twice`)
      const known = new Set(ids)
      for (const [, ref] of svg.matchAll(/(?:url\(|href=")#([^")]+)/g)) assert.ok(known.has(ref), `${tool.id}/${preset.id}: ${ref} is not defined`)
      count += 1
    }
  }
  console.log(`   ${count} presets`)
})

const mixed = page({
  palette: 'ref-cream-blue',
  elements: [
    { id: 'rings', tool: 'contour', seed: 3 },
    { id: 'title', text: '回声\n现场', face: 'hanSans', size: 380, frame: { columns: [1, 8], rows: [1, 7] } },
    { id: 'hero', tool: 'photo-slice', inputs: { subject: { sample: 'headphones' } }, frame: { columns: [5, 12], rows: [6, 15] } },
  ],
  overrides: { hero: { rotate: -8 } },
})

await check('the same page gives the same bytes', async () => {
  assert.equal((await draw(mixed)).svg, (await draw(mixed)).svg)
})

await check('page palette and own palette', async () => {
  const { page: read, inputs } = await draw(page({ palette: 'ref-cream-blue', elements: [{ id: 'a', tool: 'contour' }, { id: 'b', tool: 'contour', parameters: { 'palette.preset': 'night-brass' } }] }))
  const [a, b] = read.elements.map((element) => {
    assert.ok(element.kind === 'graphic')
    return elementRequest(read, element, inputs[element.id]).palette.background
  })
  assert.deepEqual([a, b], ['#ede8d7', '#15181C'])
})

await check("the editor's sample fits its frames in both languages, and no line stands on another", async () => {
  for (const messages of [zh, en]) {
    const { placed, notices } = await draw(samplePage({ title: messages['page.sample.title'], name: messages['page.sample.name'], body: messages['page.sample.body'] }))
    assert.deepEqual(notices, [])
    const [title, name, body] = ['title', 'name', 'body'].map((id) => placed.find((item) => item.id === id)!.box)
    for (const [a, b] of [[title, name], [title, body], [name, body]]) {
      assert.ok(a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h, `the sample's text overlaps: ${JSON.stringify([a, b])}`)
    }
  }
})

await check("the poster-layout skill's example pages read clean and every text fits its frame", async () => {
  for (const part of ['examples', 'shapes', 'formulas']) {
    const folder = new URL(`../.claude/skills/poster-layout/${part}/`, import.meta.url)
    const files = (await readdir(folder)).filter((name) => name.endsWith('.axis.json'))
    assert.ok(files.length > 0, `no pages found in ${part}`)
    for (const name of files) {
      const { page: read, notices } = await draw(JSON.parse(await readFile(new URL(name, folder), 'utf8')))
      assert.deepEqual([read.issues, notices], [[], []], `${part}/${name}`)
    }
  }
})

await check('the folded sample fits its frames in both languages', async () => {
  for (const messages of [zh, en]) {
    const words = Object.fromEntries((['title', 'latin', 'dates', 'time', 'kind', 'programme', 'line', 'more', 'place', 'when'] as const).map((key) => [key, messages[`page.folded.${key}`]]))
    const folded = foldedPage(words as unknown as FoldedWords)
    assert.deepEqual(resolved(folded).issues, [])
    assert.deepEqual((await draw(folded)).notices, [])
  }
})

await check('letters come in one by one: none before, exactly the text at rest after, and something else in between', async () => {
  const text = page({ elements: [{ id: 'title', text: '影子 first\n先到', face: 'hanSans', size: 200, frame: { columns: [1, 12], rows: [1, 6] } }, { id: 'side', text: '回声 A', face: 'hanSong', size: 160, vertical: true, frame: { columns: [9, 12], rows: [7, 15] } }] as never })
  const session = await openSession()
  try {
    const { width, height } = RATIO_SIZES['4:5']
    const pixels = async (raw: unknown) => Buffer.from((await session.pixels((await draw(raw)).svg, width / 4, height / 4)).data)
    const rest = await pixels(text)
    const ground = await pixels(page())
    const ways = LETTER_MOVES.flatMap((move) => (['in', 'out'] as const).map((way) => ({ move, way })))
    // On a spring a fade is over early, so the way is looked at near its start.
    for (const { move, way } of ways) {
      const keys = way === 'in' ? [{ t: 0.1, value: 0 }, { t: 0.5, value: 1 }, { t: 0.95, value: 1 }] : [{ t: 0, value: 1 }, { t: 0.5, value: 1 }, { t: 0.9, value: 0 }]
      const at = (t: number) => pixels({ ...text, t, timeline: { seconds: 2, fps: 30, ease: 'spring', tracks: ['title', 'side'].map((id) => ({ target: `${id}.letters`, keys, [way]: { move } })) } })
      const [away, going, there] = [await at(way === 'in' ? 0.1 : 0.9), await at(way === 'in' ? 0.14 : 0.54), await at(way === 'in' ? 0.6 : 0.4)]
      assert.ok(away.equals(ground), `${move} ${way}: the page is not empty while the text is away`)
      assert.ok(there.equals(rest), `${move} ${way}: the text at rest is not the text`)
      assert.ok(!going.equals(rest) && !going.equals(ground), `${move} ${way}: nothing happens on the way`)
    }
    // A finish goes where the letters are, not where the text will stand.
    const plate = async (fields: object) => {
      const [title] = text.elements
      const { finishes } = await draw({ ...text, elements: [{ ...(title as object), finish: { kind: 'foil' } }], ...fields })
      return Buffer.from((await session.pixels(finishes[0].svg, width / 4, height / 4)).data)
    }
    const coming = (t: number) => plate({ t, timeline: { seconds: 2, fps: 30, ease: 'linear', tracks: [{ target: 'title.letters', keys: [{ t: 0, value: 0 }, { t: 0.5, value: 1 }], in: { move: 'rise' } }] } })
    const [bare, partly, whole] = [await coming(0), await coming(0.25), await coming(0.5)]
    const lit = (data: Buffer) => data.filter((value, i) => i % 4 === 0 && value > 128).length
    assert.ok(lit(bare) === 0 && whole.equals(await plate({})), 'the finish does not come with the letters')
    assert.ok(lit(partly) > 0 && lit(partly) < lit(whole), 'the finish is all there before the letters are')
    // Turned or small text also slides in from off the page: just after it sets off, next to nothing of it shows.
    const inked = (data: Buffer) => data.filter((value, i) => Math.abs(value - ground[i]) > 24).length
    for (const { rotate, scale } of [{ rotate: 90, scale: 1 }, { rotate: 0, scale: 0.4 }]) {
      const tracks = [{ target: 'title.letters', keys: [{ t: 0, value: 0 }, { t: 0.5, value: 1 }], in: { move: 'slide', stagger: 0 } }, { target: 'title.scale', keys: [{ t: 0, value: scale }] }]
      const at = async (t: number) => inked(await pixels({ ...text, elements: text.elements.slice(0, 1), overrides: { title: { rotate } }, t, timeline: { seconds: 2, fps: 30, ease: 'linear', tracks } }))
      const [away, off, there] = [await at(0), await at(1 / 60), await at(0.5)]
      assert.ok(away === 0 && off < there / 4, `turned ${rotate}, at ${scale}: ${off} of ${there} channel values show as the slide starts`)
    }
  } finally {
    await session.close()
  }
  const wrong = page({ elements: [{ id: 'hill', tool: 'contour' }, { id: 'title', text: 'A' }] as never, timeline: { seconds: 1, fps: 20, tracks: [{ target: 'hill.letters', keys: [{ t: 0, value: 1 }] }, { target: 'title.letters', keys: [{ t: 0, value: 2 }, { t: 0.5, value: 1 }], in: { move: 'fly', by: 'word', stagger: 3, speed: 1 } }] } })
  assert.deepEqual(paths(wrong, 'warning').filter((path) => path.startsWith('timeline')).sort(), ['timeline.tracks.0', 'timeline.tracks.1.in.move', 'timeline.tracks.1.in.speed', 'timeline.tracks.1.in.stagger', 'timeline.tracks.1.keys.0.value'])
  assert.deepEqual(resolved(wrong).timeline.tracks[0].in, { move: 'rise', by: 'word', order: 'start', stagger: 0.3 })
})

await check('a shape pulled by its corners is the shape drawn there, closed onto an edge it is gone, and text turns where it lies', async () => {
  const drawn = (d: string, fields: Record<string, unknown> = {}) => page({ palette: 'ref-cream-blue', elements: [{ id: 's', shape: [{ d, stroke: 'accent' }], textOver: 'background', ...fields }, { id: 't', text: 'HHHH', size: 400, frame: { x: 100, y: 500, w: 1400, h: 500 } }] as never })
  const at = (corners: unknown, t = 0) => ({ ...drawn('M400 400H1200V1200H400Z'), t, timeline: { seconds: 1, fps: 20, ease: 'linear', tracks: [{ target: 's.corners', keys: [{ t: 0, value: corners }, { t: 0.5, value: [[0, 0], [0, 0], [0, 0], [0, 0]] }] }] } })
  const session = await openSession()
  try {
    const { width, height } = RATIO_SIZES['4:5']
    const pixels = async (raw: unknown) => Buffer.from((await session.pixels((await draw(raw)).svg, width / 2, height / 2)).data)
    const away = (a: Buffer, b: Buffer) => a.filter((value, i) => Math.abs(value - b[i]) > 40).length
    // Leaning, narrowing like a floor, and half way back from there.
    const lean = [[0.25, 0], [0.25, 0], [0, 0], [0, 0]]
    const floor = [[0.25, 0.5], [-0.25, 0.5], [0.25, 0], [-0.25, 0]]
    assert.ok(away(await pixels(at(lean)), await pixels(drawn('M600 400H1400L1200 1200H400Z'))) < 40, 'the lean is not the shape drawn leaning')
    assert.ok(away(await pixels(at(floor)), await pixels(drawn('M600 800H1000L1400 1200H200Z'))) < 40, 'the floor is not the shape drawn narrowing')
    assert.ok(away(await pixels(at(floor, 0.25)), await pixels(drawn('M500 600H1100L1300 1200H300Z'))) < 40, 'half way is not half way')
    assert.equal(away(await pixels(at(floor, 0.5)), await pixels(drawn('M400 400H1200V1200H400Z'))), 0, 'at rest it is not the shape')
    const closed = await pixels(at([[0, 1], [0, 1], [0, 0], [0, 0]]))
    assert.equal(away(closed, await pixels(page({ palette: 'ref-cream-blue', elements: drawn('').elements.slice(1) }))), 0, 'closed onto its foot something of it shows')
  } finally {
    await session.close()
  }
  const wrong = { ...drawn('M0 0H9V9H0Z'), timeline: { seconds: 1, fps: 20, tracks: [{ target: 't.corners', keys: [{ t: 0, value: [[0, 0], [0, 0], [0, 0], [0, 0]] }] }, { target: 's.corners', keys: [{ t: 0, value: [[0, 0], [0, 0], [0, 0]] }, { t: 0.2, value: [[0, 0], [0, 0], [0, 0], [0, 99]] }, { t: 0.5, value: [[0, 0], [0, 0], [0, 0], [0, 1]] }] }] } }
  assert.deepEqual(paths(wrong, 'warning').filter((path) => path.startsWith('timeline')).sort(), ['timeline.tracks.0', 'timeline.tracks.1.keys.0.value', 'timeline.tracks.1.keys.1.value'])
})

await check('a moving element is drawn where its keys put it, and a page at rest is the page without a timeline', async () => {
  const still = { ...mixed, overrides: {} }
  const animated = (tracks: unknown, t: number) => ({ ...still, t, timeline: { seconds: 1, fps: 20, ease: 'linear', tracks } })
  const rest = [{ target: 'hero.position', keys: [{ t: 0, value: [0, 0] }] }, { target: 'hero.scale', keys: [{ t: 0, value: 1 }] }, { target: 'title.opacity', keys: [{ t: 0, value: 1 }] }]
  assert.equal((await draw(animated(rest, 0.3))).svg, (await draw(still)).svg)
  // Half way from its place to 80 px right and 40 px down it stands where a frame 40 and 20 px further would put it, turned as an override would turn it.
  const moving = [{ target: 'hero.position', keys: [{ t: 0, value: [0, 0] }, { t: 0.5, value: [80, 40] }] }, { target: 'hero.rotate', keys: [{ t: 0, value: 0 }, { t: 0.5, value: 30 }] }, { target: 'title.opacity', keys: [{ t: 0, value: 0 }, { t: 0.5, value: 1 }] }]
  const { x, y, w, h } = frameRect(pageGrid('4:5')!, { columns: [5, 12], rows: [6, 15] })
  const session = await openSession()
  try {
    const { width, height } = RATIO_SIZES['4:5']
    // One after the other: the session holds one raster at a time.
    const pixels = async (raw: unknown) => (await session.pixels((await draw(raw)).svg, width, height)).data
    const a = await pixels(animated(moving, 0.25))
    const b = await pixels({ ...still, overrides: { hero: { frame: { x: x + 40, y: y + 20, w, h }, rotate: 15 }, title: { opacity: 0.5 } } })
    let worst = 0
    let off = 0
    for (let i = 0; i < a.length; i += 1) {
      const by = Math.abs(a[i] - b[i])
      if (by > 24) off += 1
      worst = Math.max(worst, by)
    }
    assert.ok(off < 200, `${off} channel values differ, the worst by ${worst}`)
  } finally {
    await session.close()
  }
})

await check('a picture whose numbers are keyed is drawn as the same picture set to them, in the place it rests in', async () => {
  const picture = (fields: object) => page({ elements: [{ id: 'hill', tool: 'contour', seed: 3, frame: { columns: [1, 12], rows: [1, 9] }, ...fields }] as never })
  const tracks = [{ target: 'hill.parameters.contour.relief', keys: [{ t: 0, value: 0.2 }, { t: 0.5, value: 0.8 }] }, { target: 'hill.seed', keys: [{ t: 0, value: 3 }] }]
  const moving = await draw({ ...picture({ parameters: { 'contour.relief': 0.2 } }), timeline: { seconds: 1, fps: 20, ease: 'linear', tracks } })
  const { ink } = drawPictures(moving.page, moving.inputs).hill
  const at = (read: ResolvedPage, inputs: Record<string, ToolInputValues>, t: number) => renderPage({ ...read, t }, { hill: { ...drawPictures(read, inputs).hill, ink } }, { frames: drawFrames(read, inputs, t) }).svg
  const set = await draw(picture({ parameters: { 'contour.relief': 0.5 } }))
  assert.equal(at(moving.page, moving.inputs, 0), moving.svg, 'its first frame is not the picture at rest')
  assert.equal(at(moving.page, moving.inputs, 0.25), at(set.page, set.inputs, 0), 'half way there it is another picture')
  const wrong = page({ elements: [{ id: 'hill', tool: 'contour' }] as never, timeline: { seconds: 1, fps: 20, tracks: [{ target: 'hill.parameters.contour.nope', keys: [{ t: 0, value: 1 }] }, { target: 'hill.parameters.layout.scale', keys: [{ t: 0, value: 1 }] }, { target: 'hill.parameters.contour.relief', keys: [{ t: 0, value: 90 }] }, { target: 'hill.seed', keys: [{ t: 0, value: 0 }] }] } })
  const said = paths(wrong, 'warning')
  for (const path of ['timeline.tracks.0', 'timeline.tracks.1', 'timeline.tracks.2.keys.0.value', 'timeline.tracks.3.keys.0.value']) assert.ok(said.includes(path), `nothing is said about ${path}: ${said.join(', ')}`)
})

await check('a page split into plates draws every picture in its own inks', () => {
  const photo = (output: object) => resolved(page({ palette: 'studio-white', elements: [{ id: 'p', tool: 'image-stretch', parameters: { 'palette.preset': 'night-brass' } }] as never, output } as never))
  const request = (read: ResolvedPage) => elementRequest(read, read.elements[0] as never, {})
  const [on, off] = [photo({ separation: {} }), photo({})]
  assert.notDeepEqual(request(off).palette, off.palette.roles)
  assert.deepEqual([request(on).palette, request(on).premap, request(off).premap], [on.palette.roles, true, undefined])
})

await check('a sheet whose softness is keyed softens the page under it as the same sheet set to it', async () => {
  const lying = (soft: number, fields: object = {}, thick = 'medium') => draw(page({ elements: [{ id: 'title', text: '回声', size: 288 }, { id: 'sheet', tool: 'overlay-sheet', preset: 'follow', frame: { x: 400, y: 500, w: 900, h: 1130 }, parameters: { 'sheet.soft': soft, 'sheet.thick': thick } }] as never, ...fields }))
  const blurs = (svg: string) => [...svg.matchAll(/stdDeviation="([^"]+)" \/><\/filter>/g)].map(([, by]) => by)
  const moving = await lying(2, { timeline: { seconds: 1, fps: 20, ease: 'linear', tracks: [{ target: 'sheet.parameters.sheet.soft', keys: [{ t: 0, value: 2 }, { t: 0.5, value: 6 }] }] } })
  const { svg } = renderPage(moving.page, drawPictures(moving.page, moving.inputs), { frames: drawFrames(moving.page, moving.inputs, 0.25) })
  const set = blurs((await lying(4)).svg)
  assert.ok(set.length >= 2, 'the page does not show through the sheet')
  assert.deepEqual(blurs(svg), set)
  const [thin, , thick] = await Promise.all(['thin', 'medium', 'thick'].map(async (weight) => Number(blurs((await lying(4, {}, weight)).svg)[0])))
  assert.ok(thin < Number(set[0]) && Number(set[0]) < thick, 'a thicker sheet does not soften the page more')
  // A tape is cut by its frame, so its own length is nothing to key.
  const tape = page({ elements: [{ id: 'tape', tool: 'tape' }] as never, timeline: { seconds: 1, fps: 20, tracks: [{ target: 'tape.parameters.tape.length', keys: [{ t: 0, value: 300 }] }] } })
  assert.ok(paths(tape, 'warning').includes('timeline.tracks.0'))
})

await check('hidden elements are not drawn', async () => {
  const { svg, placed } = await draw({ ...mixed, overrides: { ...mixed.overrides, hero: { hidden: true } } })
  assert.deepEqual(placed.map(({ id }) => id), ['rings', 'title'])
  assert.ok(!svg.includes('hero'))
})

await check('missing characters are named', async () => {
  const { notices } = await draw(page({ elements: [{ id: 't', text: 'A回', face: 'poppinsBold' }] }))
  assert.deepEqual(notices, [{ id: 't', kind: 'missing', text: '回' }])
  assert.ok(!(await draw(page({ elements: [{ id: 't', text: '回', face: 'poppinsBold' }] }))).svg.includes('NaN'))
})

await check('text wraps in its frame and says when it does not fit', async () => {
  const body = '每一件物品都会留下声音。把它们放在同一张纸上，声音就有了形状。Axis 2026'
  const inFrame = async (fields: object) => draw(page({ elements: [{ id: 't', text: body, face: 'hanSans', size: 40, frame: { columns: [2, 6], rows: [3, 8] }, ...fields }] as never }))
  for (const vertical of [false, true]) {
    for (const align of ['start', 'center', 'end']) {
      for (const anchor of ['start', 'center', 'end']) {
        const { placed, notices } = await inFrame({ vertical, align, anchor })
        const { frame, box } = placed[0]
        assert.deepEqual(notices, [], `${align} ${anchor}`)
        assert.ok(box.x >= frame.x - 4 && box.x + box.w <= frame.x + frame.w + 4 && box.y >= frame.y - 4 && box.y + box.h <= frame.y + frame.h + 10, `${align} ${anchor}: ${JSON.stringify({ frame, box })}`)
      }
    }
  }
  // Two characters whose ink fits, though their em squares are wider than the frame, stay on one line.
  assert.deepEqual((await inFrame({ text: '回声', size: 288 })).notices, [])
  assert.match((await inFrame({ size: 160 })).notices[0].kind, /taller/)
  assert.match((await inFrame({ text: 'Procedural', size: 200 })).notices[0].kind, /wider/)
  assert.deepEqual((await inFrame({ text: '声音', size: 500 })).notices[0], { id: 't', kind: 'cut', text: '声音' })
})

await check('frames side by side share their first baseline', async () => {
  const frame = (from: number) => ({ columns: [from, from + 3], rows: [2, 5] })
  const { svg } = await draw(page({ elements: ['Hxg', 'ace', 'Éclat'].map((text, i) => ({ id: `t${i}`, text, size: 80, frame: frame(1 + i * 4) })) as never }))
  const lines = [...svg.matchAll(/data-element="t\d"><g[^>]*><use[^>]*translate\(\S+ (\S+)\)/g)].map((match) => match[1])
  assert.equal(lines.length, 3)
  assert.equal(new Set(lines).size, 1, lines.join())
})

await check('a picture without exactly one ground is refused', () => {
  assert.throws(() => elementSvg({ svg: '<svg></svg>', width: 1, height: 1 }, 'x', '#fff'), /exactly one ground/)
})

const session = await openSession()
const dir = await mkdtemp(join(tmpdir(), 'axis-page-'))
try {
  const pixels = async (svg: string, ratio: keyof typeof RATIO_SIZES, k = 0.5) => session.pixels(svg, RATIO_SIZES[ratio].width * k, RATIO_SIZES[ratio].height * k)

  await check('a full-page element looks as the tool draws it', async () => {
    for (const tool of tools) {
      const drawn = await draw(page({ palette: 'ref-cream-blue', elements: [{ id: 'one', tool: tool.id, preset: tool.presets[0].id }] }))
      const element = drawn.page.elements[0]
      assert.ok(element.kind === 'graphic')
      const own = tool.run(elementRequest(drawn.page, element, drawn.inputs.one))
      if (element.config.ratio !== '4:5') continue
      // Glass shows a photo of its own only where no page is behind it, and construction lines are drawn from the page's other elements.
      if (own.backdrop?.bend || own.construct) continue
      // The page draws a card's own colour under it, with what shows through; the tool leaves that to the page.
      const { d, through } = own.backdrop ?? {}
      const alone = through ? own.svg.replace(/(<rect width="100%" height="100%" fill="#[^"]+" \/>)(?!<path)(?=\n)/, `$1<path d="${d}" fill="${through.ground}" />`) : own.svg
      const [a, b] = [await pixels(drawn.svg, '4:5'), await pixels(alone, '4:5')]
      let off = 0
      for (let i = 0; i < a.data.length; i += 1) if (Math.abs(a.data[i] - b.data[i]) > 8) off += 1
      assert.ok(off / a.data.length < 0.001, `${tool.id}: ${((off / a.data.length) * 100).toFixed(2)}% of the values differ`)
      console.log(`   ${tool.id}`)
    }
  })

  await check('glass that reaches the edge of the page shows no strip of bare ground there', async () => {
    for (const preset of ['blocks', 'fine', 'waves', 'steps', 'reeds']) {
      const { svg } = await draw(page({ elements: [
        { id: 'dark', shape: [{ d: 'M0 0H1600V2000H0Z' }], frame: { x: 0, y: 0, w: 1600, h: 2000 } },
        { id: 'glass', tool: 'ribbed-glass', preset, parameters: { 'glass.bend': 1, 'glass.rib': 100 }, frame: { x: 0, y: 0, w: 1600, h: 2000 } },
      ] } as never))
      // Without its shine: what is left is the page alone, seen through the pane.
      const { data } = await pixels(svg.replace(/<g data-element="glass">.*$/s, '</svg>'), '4:5')
      let bare = 0
      for (let i = 0; i < data.length; i += 4) if (data[i] > 120) bare += 1
      assert.equal(bare, 0, `${preset}: ${bare} px of bare ground`)
    }
  })

  await check('an overprint makes a third colour where two inks meet, and leaves each alone elsewhere', async () => {
    const block = (id: string, fill: string, x: number, more = {}) => ({ id, shape: [{ d: 'M0 0H100V100H0Z', fill }], frame: { x, y: 500, w: 800, h: 800 }, ...more })
    const colors = async (palette: string, more: object) => {
      const { svg } = await draw(page({ palette, elements: [block('under', 'accent', 200), block('over', 'secondary', 600, { overprint: true, ...more })] } as never))
      const { data, width } = await pixels(svg, '4:5')
      return [400, 800, 1200].map((x) => { const i = (Math.round(450) * width + x / 2) * 4; return [data[i], data[i + 1], data[i + 2]] })
    }
    const light = ([r, g, b]: number[]) => r + g + b
    for (const [palette, darker] of [['ref-cream-blue', true], ['ref-black-yellow-orange', false]] as const) {
      const plain = await colors(palette, { overprint: false })
      for (const more of [{}, { split: true }, { fit: 'cover' }]) {
        const [one, both, two] = await colors(palette, more)
        assert.deepEqual(one, plain[0], `${palette}: the ink under it changes where nothing lies on it`)
        assert.ok(darker ? light(both) < Math.min(light(one), light(two)) : light(both) > Math.max(light(one), light(two)), `${palette}: ${both} where ${one} and ${two} meet`)
      }
    }
  })

  await check('an overprint in ink paler than the ground still shows', async () => {
    const block = { id: 'over', shape: [{ d: 'M0 0H100V100H0Z', fill: 'ink' }], frame: { x: 200, y: 500, w: 800, h: 800 }, overprint: true }
    for (const palette of ['ref-rose-cream', 'ref-cream-blue', 'ref-black-yellow-orange']) {
      const { svg } = await draw(page({ palette, elements: [block] } as never))
      const { data, width } = await pixels(svg, '4:5')
      const at = (x: number, y: number) => [0, 1, 2].map((ch) => data[(y * width + x) * 4 + ch])
      const apart = at(300, 450).reduce((sum, v, ch) => sum + Math.abs(v - at(50, 50)[ch]), 0)
      assert.ok(apart > 60, `${palette}: the block is ${apart} from its ground`)
    }
  })

  await check('an overprint mixes with the ground behind an overlay sheet too, and leaves the foil under it', async () => {
    const block = (id: string, fill: string, x: number, more = {}) => ({ id, shape: [{ d: 'M0 0H100V100H0Z', fill }], frame: { x, y: 500, w: 800, h: 800 }, ...more })
    const sheet = { id: 'sheet', tool: 'overlay-sheet', parameters: { 'sheet.follow': false, 'sheet.thick': 'thin' }, frame: { x: 200, y: 500, w: 1100, h: 800 } }
    const behind = async (overprint: boolean) => {
      const { svg } = await draw(page({ palette: 'ref-orange-black', elements: [block('over', 'secondary', 400, { overprint }), sheet] } as never))
      const { data, width } = await pixels(svg, '4:5')
      return [0, 1, 2].map((ch) => data[(450 * width + 400) * 4 + ch])
    }
    const [mixed, solid] = [await behind(true), await behind(false)]
    assert.ok(mixed.reduce((sum, v, ch) => sum + Math.abs(v - solid[ch]), 0) > 8, `behind the sheet the overprint is ${mixed}, solid ink ${solid}`)
    const foil = async (overprint: boolean) => {
      const { finishes } = await draw(page({ elements: [block('under', 'accent', 200, { finish: { kind: 'foil' } }), block('over', 'secondary', 600, { overprint })] } as never))
      const { data, width } = await pixels(finishes[0].svg, '4:5')
      return Math.max(...data.subarray((450 * width + 400) * 4, (450 * width + 400) * 4 + 3))
    }
    assert.ok((await foil(true)) > 200, 'an overprint cuts a hole in the foil under it')
    assert.ok((await foil(false)) < 50, 'solid ink leaves the foil under it bare')
  })

  const inkOnPage = async (svg: string) => {
    const { data, width, height } = await pixels(svg, '4:5', 1)
    const ink = inkBounds(data, width, height, '#FFFFFF')
    assert.ok(ink)
    return ink
  }
  const ground = (svg: string) => svg.replace(/<rect width="100%" height="100%" fill="[^"]*" \/>/, '<rect width="100%" height="100%" fill="#FFFFFF" />')
  const close = (a: { x: number; y: number; w: number; h: number }, b: typeof a, within: number, name: string) => {
    for (const [p, q] of [[a.x, b.x], [a.y, b.y], [a.x + a.w, b.x + b.w], [a.y + a.h, b.y + b.h]]) assert.ok(Math.abs(p - q) <= within, `${name}: ink ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`)
  }

  await check('text stands with its ink on its frame', async () => {
    const frame = { x: 200, y: 300, w: 1200, h: 1300 }
    for (const vertical of [false, true]) {
      for (const at of ['start', 'center', 'end'] as const) {
        for (const text of ['国田', 'HEH']) {
          const name = `${text} ${at}${vertical ? ' vertical' : ''}`
          const { svg, placed } = await draw(page({ elements: [{ id: 't', text, face: 'hanSans', size: 300, frame, align: at, anchor: at, vertical }] }))
          const ink = await inkOnPage(ground(svg))
          close(ink, placed[0].box, 1.5, name)
          const share = { start: 0, center: 0.5, end: 1 }[at]
          const across = vertical ? 1 - share : share
          const along = vertical ? share : across
          close({ ...ink, w: 0, h: 0 }, { x: frame.x + (frame.w - ink.w) * (vertical ? across : along), y: frame.y + (frame.h - ink.h) * (vertical ? along : across), w: 0, h: 0 }, 2, name)
        }
      }
    }
  })

  await check('a framed picture stands with its ink on its frame', async () => {
    const frame = { x: 300, y: 500, w: 900, h: 700 }
    // Construction lines have no picture to fit: the page draws them.
    for (const tool of tools.filter(({ id }) => id !== 'construction')) {
      for (const fit of ['contain', 'cover'] as const) {
        const { svg, placed } = await draw(page({ palette: tool.palettes[0].id, elements: [{ id: 'p', tool: tool.id, preset: tool.presets[0].id, frame, fit }] }), session.pixels)
        const { box } = placed[0]
        const fits = fit === 'contain' ? Math.min(frame.w - box.w, frame.h - box.h) : Math.min(box.w - frame.w, box.h - frame.h)
        assert.ok(Math.abs(fits) < 1e-6, `${tool.id} ${fit}: one side of the ink is the frame's`)
        if (fit === 'cover') continue
        const read = resolved(page({ palette: tool.palettes[0].id }))
        const { data, width, height } = await pixels(svg, '4:5', 1)
        const ink = inkBounds(data, width, height, read.palette.roles.background)
        assert.ok(ink)
        // A piece has a shadow, and a torn end inside its box; what it says about its box is checked on its own.
        if (!tool.piece) close(ink, box, 3, tool.id)
      }
    }
  })

  await check('effects come out whole when the browser takes the WebGL context away', async () => {
    const pass = effectPass(resolved(page({ paper: { kind: 'copier' } })))!
    const browser = await openBrowser()
    const tab = await browser.newPage()
    await tab.evaluate(EFFECTS)
    const seen = await tab.evaluate(
      ({ pass }) => {
        const { draw, lay } = window.__axisEffects!
        const kept: { glass?: HTMLCanvasElement } = {}
        const canvas = Object.assign(document.createElement('canvas'), { width: 100, height: 100 })
        const context = canvas.getContext('2d')!
        context.fillStyle = '#ff0000'
        context.fillRect(0, 0, 100, 100)
        const red = () => context.getImageData(50, 50, 1, 1).data.join() === '255,0,0,255'
        const lose = () => (kept.glass!.getContext('webgl2') as WebGL2RenderingContext).getExtension('WEBGL_lose_context')!.loseContext()
        const during = lay(canvas, pass, kept, (...given) => {
          draw(...given)
          lose()
          return given[2]
        })
        const untouched = red()
        const again = lay(canvas, pass, kept, draw)
        const copied = !red()
        lose()
        return { during, untouched, again, copied, after: lay(canvas, pass, kept, draw), then: lay(canvas, pass, kept, draw) }
      },
      { pass },
    )
    await browser.close()
    assert.deepEqual(seen, { during: false, untouched: true, again: true, copied: true, after: false, then: true })
  })

  await check('axis check, render and describe', async () => {
    const axis = async (...argv: string[]) => {
      let [stdout, stderr] = ['', '']
      const code = await run(argv, { cwd: dir, stdout: (s) => (stdout += s), stderr: (s) => (stderr += s) })
      return { code, stdout, stderr }
    }
    await writeFile(join(dir, 'p.axis.json'), JSON.stringify(mixed))
    assert.deepEqual(await axis('check', 'p.axis.json'), { code: 0, stdout: '', stderr: '' })
    const drawn = await axis('render', 'p.axis.json', '--svg', '--png')
    assert.deepEqual([drawn.code, drawn.stderr], [0, ''])
    assert.equal(await readFile(join(dir, 'out/p.svg'), 'utf8'), (await draw(mixed, session.pixels)).svg)
    await axis('render', 'p.axis.json', '--svg', '--grid', '--out', 'guides')
    assert.match(await readFile(join(dir, 'guides/p.svg'), 'utf8'), /data-guides/)
    const png = await readFile(join(dir, 'out/p.png'))
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [3200, 4000])
    assert.match((await axis('render', 'p.axis.json', '--mp4')).stderr, /no tracks to animate/)
    const lettering = { ...page({ elements: [{ id: 'title', text: '回声', face: 'hanSans', size: 380 }] as never }), timeline: { seconds: 0.4, fps: 30, tracks: [{ target: 'title.position', keys: [{ t: 0, value: [0, 0] }, { t: 0.5, value: [400, 900] }] }] } }
    await writeFile(join(dir, 'moving.axis.json'), JSON.stringify(lettering))
    if (spawnSync('ffmpeg', ['-version']).error) console.log('   skip mp4: ffmpeg not found')
    else {
      const { code, stderr } = await axis('render', 'moving.axis.json', '--mp4')
      assert.equal(code, 0, stderr)
      const film = join(dir, 'out', 'moving.mp4')
      const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'stream=codec_name,width,height,nb_read_frames', '-of', 'json', film], { encoding: 'utf8' })).streams[0]
      assert.deepEqual(probe, { codec_name: 'h264', width: 1080, height: 1350, nb_read_frames: '12' })
      const grey = execFileSync('ffmpeg', ['-v', 'error', '-i', film, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 64 * 1024 * 1024 })
      /** The first row with ink in a frame. */
      const top = (frame: number) => Math.floor(grey.subarray(frame * 1080 * 1350, (frame + 1) * 1080 * 1350).findIndex((value) => value < 100) / 1080)
      // 900 canvas px down at half the loop, in a film 1080 px wide of a page of 1600.
      assert.ok(Math.abs(top(6) - top(0) - 900 * (1080 / 1600)) < 3, `the title went from row ${top(0)} to ${top(6)}`)
    }
    // One black bar on white through every effect, read back from the PNG. The software renderer is allowed a little error.
    const bar = { palette: 'studio-white', elements: [{ id: 'bar', text: '一', face: 'hanSans', size: 1200, frame: { x: 200, y: 400, w: 1200, h: 1200 }, align: 'center', anchor: 'center' }], output: { png: { scale: 1 } } }
    type Look = Pick<AxisPage, 'effects' | 'paper' | 'wear' | 'film' | 'palette' | 'finish' | 'light' | 'elements'>
    const pngPixels = async (name: string) =>
      session.pixels(`<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="2000"><image width="1600" height="2000" href="data:image/png;base64,${(await readFile(join(dir, `out/${name}.png`))).toString('base64')}" /></svg>`, 1600, 2000)
    /** Renders the looks with one command: a browser takes seconds to build the shaders, and only once a command. */
    const renderLooks = async (looks: Look[], name: string) => {
      const names = looks.map((_, i) => `${name}${i}`)
      for (const [i, look] of looks.entries()) await writeFile(join(dir, `${names[i]}.axis.json`), JSON.stringify(page({ ...bar, ...look } as never)))
      const { code, stderr } = await axis('render', ...names.map((file) => `${file}.axis.json`), '--png')
      assert.equal(code, 0, stderr)
      return names
    }
    const through = async (effects: AxisPage['effects'], paper?: AxisPage['paper']) => {
      await renderLooks([{ effects, paper }], 'fx')
      return pngPixels('fx0')
    }
    const plain = await through(undefined)
    const at = ({ data }: { data: ArrayLike<number> }, x: number, y: number) => [0, 1, 2].map((channel) => data[(y * 1600 + x) * 4 + channel])
    const dark = (raster: { data: ArrayLike<number> }, channel = 0) => {
      const ink = { x0: 1600, x1: -1, y0: 2000, y1: -1, count: 0 }
      for (let y = 0; y < 2000; y += 1) for (let x = 0; x < 1600; x += 1) if (raster.data[(y * 1600 + x) * 4 + channel] < 128) {
        ink.count += 1
        ink.x0 = Math.min(ink.x0, x)
        ink.x1 = Math.max(ink.x1, x)
        ink.y0 = Math.min(ink.y0, y)
        ink.y1 = Math.max(ink.y1, y)
      }
      return ink
    }
    // As plates: one for the only colour used, in the chosen ink on the chosen paper, under the effects; gone with the setting.
    const plates = async () => (await readdir(join(dir, 'out'))).filter((file) => file.startsWith('ink.plate-'))
    const printed = async (separation: object | undefined, more: object = {}) => {
      await writeFile(join(dir, 'ink.axis.json'), JSON.stringify(page({ ...bar, ...more, output: { png: { scale: 1 }, separation } } as never)))
      const { code, stderr } = await axis('render', 'ink.axis.json', '--png')
      assert.equal(code, 0, stderr)
      return pngPixels('ink')
    }
    const flatly = { inks: { ink: 'blue' }, paper: '#F2EEE3', misregistration: 0, grain: 0 }
    const print = await printed(flatly)
    assert.deepEqual([at(print, 800, 1000), at(print, 20, 20)], [[0, 0x78, 0xbf], [0xf2, 0xee, 0xe3]], 'the bar is not blue on natural paper')
    assert.deepEqual(await plates(), ['ink.plate-ink.png'])
    const plate = await pngPixels('ink.plate-ink')
    assert.deepEqual([at(plate, 800, 1000), at(plate, 20, 20)], [[0, 0, 0], [255, 255, 255]])
    const lensed = await printed(flatly, { effects: { chromatic: { amount: 40, angle: 0 } } })
    assert.notDeepEqual(Buffer.from(lensed.data as Uint8ClampedArray), Buffer.from(print.data as Uint8ClampedArray), 'the effects are not over the print')
    assert.deepEqual(Buffer.from((await pngPixels('ink.plate-ink')).data as Uint8ClampedArray), Buffer.from(plate.data as Uint8ClampedArray), 'the effects are on the plate')
    await printed(undefined)
    assert.deepEqual(await plates(), [], 'plates of an earlier render stay')
    console.log('   plates')
    const rest = dark(plain)
    const [split, waved, dots, rough] = [await through({ chromatic: { amount: 40, angle: 0 } }), await through({ ripple: { amount: 60, length: 400, angle: 0 } }), await through({ halftone: { cell: 16 } }), await through({ grain: { amount: 0.5 } })]
    const [red, green, blue] = [dark(split, 0), dark(split, 1), dark(split, 2)]
    assert.deepEqual([red.x0 - rest.x0, green.x0 - rest.x0, blue.x0 - rest.x0].map((by) => Math.round(by / 2) * 2), [-40, 0, 40], 'the lens splits red and blue by its amount')
    const wave = dark(waved)
    // Two and more waves across the bar, so it reaches the full amount up and down.
    assert.ok(Math.abs(rest.y0 - wave.y0 - 60) < 4 && Math.abs(wave.y1 - rest.y1 - 60) < 4, `the bar's rows ${rest.y0}-${rest.y1} went to ${wave.y0}-${wave.y1}`)
    const middle = [Math.round((rest.x0 + rest.x1) / 2), Math.round((rest.y0 + rest.y1) / 2)] as const
    assert.ok(Math.max(...at(dots, ...middle)) < 40, 'full ink is solid under the screen')
    assert.deepEqual(at(dots, 20, 20), at(plain, 20, 20), 'the paper has no dots')
    assert.ok(Math.abs(dark(dots).count / rest.count - 1) < 0.12, `the screen keeps the ink: ${dark(dots).count} px of ${rest.count}`)
    const speckled = new Set(Array.from({ length: 400 }, (_, i) => at(rough, 20 + (i % 20) * 3, 20 + Math.floor(i / 20) * 3)[0]))
    assert.ok(speckled.size > 10, 'the grain lies on the paper')
    assert.deepEqual(rough.data, (await through({ grain: { amount: 0.5 } })).data, 'the same page has the same grain')
    // A square 420 px from the middle of a ball of 800 goes out along the sine of its share of the way, and its foil goes with it.
    const square = (finish?: object) => ({ id: 'square', shape: [{ d: 'M0 0H100V100H0Z' }], frame: { x: 1200, y: 980, w: 40, h: 40 }, ...(finish ? { finish } : {}) })
    const ball = { bulge: { amount: 1, radius: 800, shake: 0, breath: 0 } }
    const [bare, foiled] = await renderLooks([{ elements: [square()], effects: ball }, { elements: [square({ kind: 'foil' })], effects: ball }] as never, 'ball')
    const [out, shiny] = [await pngPixels(bare), await pngPixels(foiled)]
    const gone = dark(out)
    const want = 800 + 800 * Math.sin((420 / 800) * (Math.PI / 2))
    assert.ok(Math.abs((gone.x0 + gone.x1) / 2 - want) < 4 && Math.abs((gone.y0 + gone.y1) / 2 - 1000) < 3, `the square went to ${gone.x0}-${gone.x1}, not to ${want}`)
    let beside = 0
    let on = 0
    for (let y = 900; y < 1100; y += 1) for (let x = 1100; x < 1500; x += 1) if (Math.max(...at(out, x, y).map((value, channel) => Math.abs(value - at(shiny, x, y)[channel]))) > 60) {
      if (x < gone.x0 - 4 || x > gone.x1 + 4 || y < gone.y0 - 4 || y > gone.y1 + 4) beside += 1
      else on += 1
    }
    assert.ok(on > gone.count * 0.3 && beside < gone.count * 0.05, `the foil is on ${on} px of ${gone.count}, and ${beside} beside them`)
    const sheets = new Set<string>()
    const papers = await renderLooks(PAPER_KINDS.map((kind) => ({ paper: { kind } })), 'paper')
    for (const [index, kind] of PAPER_KINDS.entries()) {
      const sheet = await pngPixels(papers[index])
      const ink = dark(sheet)
      // On a black card and a blueprint the ink is light and the sheet is dark.
      const turned = kind === 'black' || kind === 'blueprint'
      const [inked, bare] = [middle, [300, 1700] as const].map(([x, y]) => {
        let sum = 0
        for (let i = -12; i < 12; i += 1) for (let j = -12; j < 12; j += 1) sum += at(sheet, x + i, y + j)[0]
        return sum / 576
      })
      assert.ok(turned ? inked > 150 : inked < 90, `${kind}: the ink is worn away (${inked})`)
      assert.ok(turned ? bare < 90 : bare > 150, `${kind}: the bare sheet is ${bare}`)
      // Specks, holes and edges count too, so only the count is held.
      const count = turned ? 1600 * 2000 - ink.count : ink.count
      assert.ok(count > rest.count * 0.9 && count < rest.count * 1.25, `${kind}: ${count} px of ink for ${rest.count}`)
      sheets.add(createHash('sha1').update(sheet.data).digest('hex'))
    }
    assert.equal(sheets.size, PAPER_KINDS.length, 'two papers look the same')
    // The thin rim of a blueprint's coat once broke out in the middle of the sheet, on some seeds.
    const blues = await renderLooks([3, 8, 21].map((seed) => ({ paper: { kind: 'blueprint', seed } })), 'blue')
    for (const [index, name] of blues.entries()) {
      const light = 1600 * 2000 - dark(await pngPixels(name)).count
      assert.ok(light < rest.count * 1.1, `blueprint ${index}: ${light} light px for ${rest.count} of ink`)
    }
    // A black sheet of gold-flecked paper still shows its gold.
    const night = await printed(undefined, { palette: 'ref-black-white', paper: { kind: 'gold' }, elements: [] })
    let gold = 0
    for (let i = 0; i < night.data.length; i += 4) if (night.data[i] > 100 && night.data[i] > night.data[i + 2] * 1.5) gold += 1
    assert.ok(gold > 8000, `${gold} px of gold on a black sheet`)
    // Black ink over leaf on a coloured sheet stays black over gold: it once turned green.
    const dyed = await printed(undefined, { palette: 'ref-orange-black', paper: { kind: 'gold' } })
    let greenish = 0
    for (let i = 0; i < dyed.data.length; i += 4) if (dyed.data[i + 1] > dyed.data[i] + 12) greenish += 1
    assert.ok(greenish < 200, `${greenish} px of green on a sheet with gold`)
    // On the papers with one ink a panel in the accent is a middle tone: the type on it once went under.
    const oneInk = ['thermal', 'carbon', 'blueprint'] as const
    const panels = await renderLooks(oneInk.map((kind) => ({ paper: { kind }, elements: [{ id: 'panel', shape: [{ d: 'M100 500H1500V1500H100Z', fill: 'accent' }] }, ...bar.elements] }) as Look), 'panel')
    for (const [index, kind] of oneInk.entries()) {
      const sheet = await pngPixels(panels[index])
      const [type, panel, bare] = [middle[1], 700, 1800].map((y) => {
        let sum = 0
        for (let x = -300; x < 300; x += 1) for (let j = -30; j < 30; j += 1) sum += at(sheet, middle[0] + x, y + j)[0]
        return sum / 36000
      })
      assert.ok(Math.abs(type - panel) > 40 && Math.abs(panel - bare) > 40, `${kind}: type ${type.toFixed()}, panel ${panel.toFixed()}, sheet ${bare.toFixed()}`)
    }
    // Wear and film: the bar stays where it is, at its size, and can still be read.
    const covers: Look[] = [{ wear: {} }, ...FILM_KINDS.map((kind) => ({ film: { kind } })), { wear: { seed: 2 } }, { film: { kind: FILM_KINDS[0], seed: 2 } }]
    const lain = await renderLooks(covers, 'cover')
    for (const [index, look] of covers.entries()) {
      const name = JSON.stringify(look)
      const sheet = await pngPixels(lain[index])
      // A crease can glare on one point, so the middle of the bar is read as a patch.
      let [ink, bare] = [0, 0]
      for (let x = -200; x <= 200; x += 8) for (let y = -16; y <= 16; y += 8) {
        ink += at(sheet, middle[0] + x, middle[1] + y)[1] / 255
        bare += at(sheet, middle[0] + x, 1700 + y)[1] / 255
      }
      ;[ink, bare] = [ink, bare].map((sum) => sum / (51 * 5))
      assert.ok(bare - ink > 0.4, `${name}: ink ${ink.toFixed(2)} against ${bare.toFixed(2)}`)
      const box = dark(sheet)
      assert.ok(Math.abs(box.count / rest.count - 1) < 0.3, `${name}: ${box.count} dark px of ${rest.count}`)
      sheets.add(createHash('sha1').update(sheet.data).digest('hex'))
    }
    assert.equal(sheets.size, PAPER_KINDS.length + covers.length, 'two covers look the same')
    // Acrylic: a clear sheet leaves the bar sharp, a frosted one softens it, and what lies on the sheet stays sharp.
    const pane = { id: 'pane', shape: [{ d: 'M0 0H100V100H0Z', fill: '#ffffff' }], fit: 'stretch', frame: { x: 0, y: 0, w: 1600, h: 2000 } }
    const behindPane = (kind: string, on = false) => ({ elements: on ? [{ ...pane, acrylic: { kind } }, bar.elements[0]] : [bar.elements[0], { ...pane, acrylic: { kind } }] }) as unknown as Look
    const panes = await renderLooks([behindPane('clear'), behindPane('frosted'), behindPane('frosted', true)], 'pane')
    const steepest = async (name: string) => {
      const sheet = await pngPixels(name)
      return Math.max(...Array.from({ length: 400 }, (_, i) => Math.abs(at(sheet, middle[0], middle[1] - 200 + i)[1] - at(sheet, middle[0], middle[1] - 196 + i)[1])))
    }
    const [clear, frosted, onTop] = [await steepest(panes[0]), await steepest(panes[1]), await steepest(panes[2])]
    assert.ok(clear > 100 && onTop > 100 && frosted < 60, `the edge of the bar falls by ${clear} under a clear sheet, ${frosted} under a frosted one, ${onTop} on it`)
    // Finishes: they change the bar and what is close to it, and leave the rest of the page as it was.
    const [barElement] = bar.elements
    const withFinish = (finish: object, more: object = {}) => ({ elements: [{ ...barElement, finish }], ...more }) as Look
    const finished = await renderLooks([withFinish({ kind: 'foil' }), withFinish({ kind: 'foil' }, { light: 1 }), withFinish({ kind: 'holo' }), withFinish({ kind: 'ink' }), withFinish({ kind: 'uv' }), withFinish({ kind: 'emboss' }), { finish: { kind: 'board' } }, withFinish({ kind: 'white' }, { finish: { kind: 'board' } }), { finish: { kind: 'holo-film' } }], 'finish')
    const [foil, lit, holo, silver, varnish, blind, board, underlaid, laminated] = await Promise.all(finished.map(pngPixels))
    const spread = (picture: typeof plain, y: number, channel = 1) => {
      const values = Array.from({ length: 101 }, (_, i) => at(picture, middle[0] - 400 + i * 8, y)[channel])
      return Math.max(...values) - Math.min(...values)
    }
    for (const [name, picture] of Object.entries({ foil, lit, holo, silver, varnish, blind })) {
      for (const [x, y] of [[20, 20], [300, 1700], [1580, 1980]]) assert.deepEqual(at(picture, x, y), at(plain, x, y), `${name}: the page away from it has changed`)
      assert.notDeepEqual(at(picture, ...middle), at(plain, ...middle), `${name}: the bar has not changed`)
    }
    const [goldR, , goldB] = at(foil, ...middle)
    assert.ok(goldR > goldB + 20, `gold foil is not gold: ${at(foil, ...middle).join(' ')}`)
    assert.ok(Math.abs(at(lit, ...middle)[0] - goldR) > 5 || Math.abs(spread(lit, middle[1]) - spread(foil, middle[1])) > 5, 'the foil does not answer the light')
    assert.ok([0, 1, 2].some((channel) => spread(holo, middle[1], channel) > 40), 'the holographic foil is one colour')
    assert.ok(Math.min(...at(blind, ...middle)) > 200, 'a blind embossed bar is printed too')
    assert.ok(spread(board, 1700) > 8, 'the board under the page is flat')
    assert.notDeepEqual(at(underlaid, ...middle), at(board, ...middle), 'white ink under the bar does nothing')
    assert.ok([0, 1, 2].some((channel) => spread(laminated, 1700, channel) > 10), 'the holographic film is not seen on white')
    // Pages one after the other on one canvas: a finish that goes takes nothing else with it.
    const panel = { id: 'panel', shape: [{ d: 'M0 0H100V100H0Z' }], frame: { x: 100, y: 300, w: 1400, h: 1400 }, fit: 'stretch', finish: { kind: 'foil' } }
    const [, plainSheet, pressed] = await Promise.all((await renderLooks([withFinish({ kind: 'foil' }, { paper: { kind: 'riso' } }), { paper: { kind: 'riso' } }, { elements: [panel, { ...barElement, finish: { kind: 'emboss' } }] } as Look], 'after')).map(pngPixels))
    assert.ok(Math.max(...at(plainSheet, ...middle)) < 90, 'the paper is gone with the finish')
    const [pressedR, , pressedB] = at(pressed, ...middle)
    assert.ok(pressedR > pressedB + 15, `embossing on foil shows the ink under it: ${at(pressed, ...middle).join(' ')}`)
    // An SVG shows the ink, the embossed bar too.
    const flatInk = await draw(page({ ...bar, ...withFinish({ kind: 'emboss' }) } as never))
    assert.equal(flatInk.svg, (await draw(page(bar as never))).svg)
    // A sheet that lies on the page has its own paper: the fold of a map stops at its edge.
    const lies = { elements: [{ id: 'sheet', tool: 'overlay-sheet', parameters: { 'sheet.follow': false }, inputs: { mark: '2' }, frame: { x: 300, y: 1050, w: 760, h: 850 } }] }
    const [folded, bareSheet] = await Promise.all((await renderLooks([{ ...lies, paper: { kind: 'map' } }, lies], 'lies')).map(pngPixels))
    /** What the paper's fold adds to a row over the same page without a paper. */
    const fold = (y: number) => {
      const row = (picture: typeof folded, x: number) => Array.from({ length: 40 }, (_, i) => at(picture, x, y + i)[1]).reduce((sum, value) => sum + value, 0) / 40
      const added = (x: number) => row(folded, x) - row(bareSheet, x)
      return Math.max(...Array.from({ length: 13 }, (_, i) => Math.abs(added(794 + i) - added(780))))
    }
    assert.ok(fold(800) > 20 && fold(1300) < fold(800) / 4, `the page's fold runs over the sheet: ${fold(800)} beside it, ${fold(1300)} on it`)
    const [copied] = await Promise.all((await renderLooks([{ ...lies, palette: pagePalettes(tools).find(({ roles }) => new Set([1, 3, 5].map((i) => roles.background.slice(i, i + 2))).size > 1)!.id, paper: { kind: 'copier' } }], 'copied')).map(pngPixels))
    const [r, g, b] = at(copied, 680, 1300)
    assert.ok(Math.max(r, g, b) - Math.min(r, g, b) < 12, `a copied sheet has colours: ${[r, g, b].join(' ')}`)
    // A copier has no colours: on every palette the type must still stand out from the ground.
    const palettes = pagePalettes(tools).map(({ id }) => id)
    const copies = await renderLooks(palettes.map((palette) => ({ palette, paper: { kind: 'copier' } })), 'copy')
    for (const [index, id] of palettes.entries()) {
      const copy = await pngPixels(copies[index])
      const apart = Math.abs(at(copy, ...middle)[1] - at(copy, 300, 1700)[1])
      assert.ok(apart > 120, `${id}: the copier loses the type, ${apart} apart`)
    }
    // The paper after an effect: the intermediate picture must not come out upside down.
    const upright = dark(await through({ chromatic: { amount: 1, angle: 0 } }, { kind: 'cotton', amount: 0 }))
    assert.ok(Math.abs(upright.y1 - rest.y1) < 6 && Math.abs(upright.y0 - rest.y0) < 6, 'the page under the paper is turned over')
    assert.deepEqual((await through(undefined, { kind: 'xuan', seed: 4 })).data, (await through(undefined, { kind: 'xuan', seed: 4 })).data, 'the same sheet comes out the same')
    assert.notDeepEqual((await through(undefined, { kind: 'xuan', seed: 5 })).data, (await through(undefined, { kind: 'xuan', seed: 4 })).data, 'another seed is another sheet')
    assert.match((await axis('render', 'fx0.axis.json', '--svg')).stderr, /without them/)
    assert.equal(await readFile(join(dir, 'out/fx0.svg'), 'utf8'), (await draw(page(bar as never))).svg)
    console.log('   effects and paper')

    // Shapes: under the type, which turns colour exactly at their edge, also while they move.
    const line = { id: 'line', text: '一', face: 'hanSans', size: 1200, frame: { x: 100, y: 400, w: 1400, h: 1200 }, align: 'center', anchor: 'center' }
    const half = { id: 'half', shape: [{ d: 'M0 0H800V2000H0Z', fill: 'accent' }], textOver: 'background' }
    const track = { seconds: 2, fps: 30, ease: 'linear', tracks: [{ target: 'half.position', keys: [{ t: 0, value: [0, 0] }, { t: 0.5, value: [400, 0] }] }] }
    const shot = async (elements: unknown[], fields: object = {}) => session.pixels((await draw(page({ elements, ...fields } as never))).svg, 1600, 2000)
    const roles = resolved(page()).palette.roles
    const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
    const stroke = dark(await shot([line]))
    const row = Math.round((stroke.y0 + stroke.y1) / 2)
    const flat = await shot([half, line])
    assert.deepEqual([at(flat, 700, row), at(flat, 900, row), at(flat, 700, 100)], [rgb(roles.background), rgb(roles.ink), rgb(roles.accent)], 'the type turns at the edge of the shape')
    assert.deepEqual(at(await shot([line, half]), 700, row), rgb(roles.accent), 'a shape in front covers the type')
    assert.deepEqual(at(await shot([{ ...half, textOver: undefined }, line]), 700, row), rgb(roles.ink), 'type keeps its colour where the shape asks for none')
    const covered = await shot([half, { id: 'patch', shape: [{ d: 'M600 0H700V2000H600Z', fill: 'secondary' }] }, line])
    assert.deepEqual([at(covered, 650, row), at(covered, 550, row)], [rgb(roles.ink), rgb(roles.background)], 'a later shape hides the one behind it')
    // A text turns the text in front of it as a shape does, on its letters alone, also cut at the letters' edge.
    const under = { ...line, id: 'under', text: '丨', textOver: 'accent' }
    const stem = dark(await shot([under]))
    const [stemX, stemY] = [Math.round((stem.x0 + stem.x1) / 2), Math.round((stem.y0 + stem.y1) / 2)]
    const crossed = await shot([under, line])
    assert.ok(stem.y0 < row - 60 && stem.y1 > row + 60, 'the two strokes cross')
    assert.deepEqual([at(crossed, stemX, row), at(crossed, stem.x0 - 100, row), at(crossed, stemX, Math.min(stemY, stroke.y0 - 60))], [rgb(roles.accent), rgb(roles.ink), rgb(roles.ink)], 'the type turns on the letters behind it and nowhere else')
    assert.deepEqual(at(await shot([{ ...under, textOver: undefined }, line]), stemX, row), rgb(roles.ink), 'type keeps its colour on a text that asks for none')
    assert.deepEqual(paths(page({ elements: [{ ...under, textOver: 'teal' }] }), 'warning'), ['elements.0.textOver'])
    const going = await shot([half, line], { timeline: track, t: 0.25 })
    assert.deepEqual([at(going, 900, row), at(going, 1100, row), at(going, 150, 100)], [rgb(roles.background), rgb(roles.ink), rgb(roles.background)], 'the turn does not go along with the shape')
    // On the shape no rim of the type's own colour is left round it: what is not the turned colour is the shape's.
    const [low, high] = [rgb(roles.accent), rgb(roles.background)]
    let rims = 0
    for (let y = stroke.y0 - 3; y <= stroke.y1 + 3; y += 1) {
      const got = at(flat, 700, y)
      const share = (got[2] - low[2]) / (high[2] - low[2])
      if (got.some((value, i) => Math.abs(value - (low[i] + (high[i] - low[i]) * share)) > 6)) rims += 1
    }
    assert.equal(rims, 0, 'the type has a rim of its own colour on the shape')
    const faded = at(await shot([half, line], { overrides: { half: { opacity: 0.5 } } }), 700, row)
    assert.ok(faded.every((value, i) => Math.abs(value - (rgb(roles.background)[i] + rgb(roles.ink)[i]) / 2) < 4), 'type on a shape half there is not half turned')
    // Cut at a fold through its middle, the type's lower half stands 200 px lower and turns where the shape is there.
    const cut = async (split: boolean) =>
      shot([{ id: 'top', split, shape: [{ d: `M0 0H800V${row + 60}H0Z`, fill: 'accent' }], textOver: 'background' }, { ...line, split: true }], { fold: { lines: [{ at: row, depth: 100 }] } })
    const [whole, both] = [await cut(false), await cut(true)]
    const [upper, lower] = [row - 5, row + 205]
    assert.deepEqual([at(whole, 700, upper), at(whole, 700, lower), at(whole, 900, lower)], [rgb(roles.background), rgb(roles.ink), rgb(roles.ink)], 'the turn went down with the lower half')
    assert.deepEqual([at(both, 700, upper), at(both, 700, lower), at(both, 900, lower), at(both, 700, row + 100)], [rgb(roles.background), rgb(roles.background), rgb(roles.ink), rgb(roles.background)], 'a shape cut at the fold does not turn the lower half')
    const framed = (fit?: string) => shot([{ id: 's', shape: [{ d: 'M0 0H100V100H0Z' }], frame: { x: 200, y: 200, w: 400, h: 800 }, ...(fit ? { fit } : {}) }])
    const extent = async (fit?: string) => (({ x0, x1, y0, y1 }) => [x0, x1 + 1, y0, y1 + 1])(dark(await framed(fit)))
    assert.deepEqual([await extent(), await extent('cover'), await extent('stretch')], [[200, 600, 400, 800], [200, 600, 200, 1000], [200, 600, 200, 1000]], 'a shape meets its frame')
    assert.deepEqual(paths(page({ elements: [{ id: 's', shape: [{ d: 'M0 0L' }] }, { id: 'b', shape: [], text: 'x' }] }), 'error'), ['elements.0.shape.0.d', 'elements.1'])
    console.log('   shapes, and type that turns colour on them')
    assert.equal(JSON.parse((await axis('describe', 'page')).stdout).format, 'axis/2')
    await writeFile(join(dir, 'photo.png'), png)
    const withPhoto = page({ elements: [{ id: 'a', tool: 'subject-mask', inputs: { subject: { file: 'photo.png' } } }, { id: 'b', tool: 'subject-mask', inputs: { subject: { file: 'gone.png' } } }], overrides: { b: { hidden: true } } })
    await writeFile(join(dir, 'q.axis.json'), JSON.stringify(withPhoto))
    assert.equal((await axis('render', 'q.axis.json', '--svg')).code, 0)
    await writeFile(join(dir, 'q.axis.json'), JSON.stringify({ ...withPhoto, overrides: {} }))
    assert.match((await axis('render', 'q.axis.json', '--svg')).stderr, /b\.inputs\.subject: gone\.png not found/)
    // Packed, the page needs nothing beside it; a sheet's photo is in it too, and unpacking gives the files back.
    const sheet = { elements: [{ id: 'c', tool: 'subject-mask', inputs: { subject: { file: 'sub/photo.jpg' } } }] }
    await mkdir(join(dir, 'sub'))
    await copyFile('public/samples/table-lamp.jpg', join(dir, 'photo.jpg'))
    await copyFile('public/samples/banana.jpg', join(dir, 'sub', 'photo.jpg'))
    await writeFile(join(dir, 'named.axis.json'), JSON.stringify(page({ elements: [{ id: 'a', tool: 'subject-mask', inputs: { subject: { file: 'photo.jpg' } } }, { id: 's', sheet: 'card' }], sheets: { card: sheet } })))
    assert.equal((await axis('pack', 'named.axis.json', '-o', 'away/packed.axis.json')).code, 0)
    assert.match((await axis('pack', 'named.axis.json', '-o', 'away/packed.axis.json')).stderr, /exists/)
    const packed = JSON.parse(await readFile(join(dir, 'away', 'packed.axis.json'), 'utf8')) as AxisPage
    assert.deepEqual(Object.keys(packed.photos!), ['photo.jpg', 'photo-2.jpg'], 'two photos of one name')
    assert.equal((await axis('check', 'away/packed.axis.json')).stdout, '')
    for (const name of ['named', 'away/packed']) assert.equal((await axis('render', `${name}.axis.json`, '--svg', '--out', 'drawn')).code, 0)
    assert.equal(await readFile(join(dir, 'drawn', 'packed.svg'), 'utf8'), await readFile(join(dir, 'drawn', 'named.svg'), 'utf8'), 'a packed page is drawn differently')
    await writeFile(join(dir, 'away', 'photo.jpg'), 'something else')
    assert.equal((await axis('unpack', 'away/packed.axis.json')).code, 0)
    const unpacked = JSON.parse(await readFile(join(dir, 'away', 'packed.axis.json'), 'utf8')) as AxisPage
    assert.equal(unpacked.photos, undefined)
    assert.equal(await readFile(join(dir, 'away', 'photo.jpg'), 'utf8'), 'something else', 'unpacking wrote over a file')
    const unpackedFiles = pagePhotos(unpacked).map((ref) => (ref as { file: string }).file)
    assert.equal(new Set(unpackedFiles).size, 2)
    assert.deepEqual(await Promise.all(unpackedFiles.map((file) => readFile(join(dir, 'away', file)))), [await readFile(join(dir, 'photo.jpg')), await readFile(join(dir, 'sub', 'photo.jpg'))])
    assert.deepEqual(paths(page({ photos: { a: 'data:text/html;base64,AAAA', b: 'data:image/png;base64,A_==' } }), 'warning'), ['photos.a', 'photos.b'])
    console.log('   photos carried in the page file, packed and unpacked')
    // The loop: arrangements beside the page, what a hand changed since, and what is wrong with a page.
    const brief = page({ elements: [{ id: 'lamp', tool: 'subject-mask', inputs: { subject: { sample: 'table-lamp' } }, frame: { columns: [1, 12], rows: [4, 15] } }, { id: 'name', text: 'Shadow first', size: 200 }, { id: 'mark', text: 'No. 7', size: 40, frame: { columns: [11, 12], rows: [1, 1] } }], overrides: { mark: { locked: true } } })
    await writeFile(join(dir, 'brief.axis.json'), JSON.stringify(brief))
    const round = await axis('generate', 'brief.axis.json', '--count', '3')
    assert.equal(round.code, 0, round.stderr)
    assert.match(round.stderr, /^3 of \d+ arrangements/)
    const versions = await Promise.all([1, 2, 3].map(async (n) => JSON.parse(await readFile(join(dir, `brief-${n}.axis.json`), 'utf8')) as AxisPage))
    assert.equal(new Set(versions.map(({ elements }) => JSON.stringify(elements))).size, 3, 'two versions are one')
    for (const version of versions) {
      assert.deepEqual(version.elements.find(({ id }) => id === 'mark'), brief.elements[2], 'a locked element was touched')
      assert.deepEqual(resolvePage(version, tools).issues, [])
    }
    assert.match((await axis('generate', 'brief.axis.json')).stderr, /brief-1\.axis\.json exists/)
    assert.match((await axis('generate', 'brief.axis.json', '--pick', '999')).stderr, /no 999/)
    assert.match((await axis('generate', 'brief.axis.json', '--count', 'two')).stderr, /whole number/)
    // A series: one arrangement for several pages, with one title size.
    for (const [name, title, subtitle] of [['boat', '末班船', 'Last Boat Out'], ['hills', '五座山一个人', 'Five Hills, One Walker']]) {
      await writeFile(join(dir, `${name}.axis.json`), JSON.stringify(page({ elements: [], layout: { title, subtitle, meta: '展览 · 10.01 · 半山邮局' } })))
    }
    const series = await axis('generate', 'boat.axis.json', 'hills.axis.json', '--series')
    assert.equal(series.code, 0, series.stderr)
    assert.match(series.stderr, /arrangements for 2 pages: .*cover/)
    const titles = await Promise.all(['boat', 'hills'].map(async (name) => {
      const { elements, layout } = JSON.parse(await readFile(join(dir, `${name}-cover.axis.json`), 'utf8')) as AxisPage
      return elements.flatMap((element) => ('text' in element && layout?.made?.[element.id] === 'title' ? [element.size] : []))
    }))
    assert.equal(new Set(titles.flat()).size, 1, `titles at ${titles.flat().join(', ')}`)
    assert.match((await axis('generate', 'boat.axis.json', 'hills.axis.json', '--series')).stderr, /exists/)
    assert.match((await axis('generate', 'boat.axis.json', '--series')).stderr, /two page files or more/)
    const looked = await axis('inspect', 'brief-1.axis.json', 'brief-2.axis.json', 'brief-3.axis.json')
    assert.equal(looked.code, 0, looked.stdout)
    assert.equal(looked.stdout.match(/nothing to put right/g)?.length, 3)

    assert.match((await axis('diff', 'brief-1.axis.json')).stdout, /not changed by hand/)
    const byHand = { ...versions[0], palette: 'night-brass', overrides: { ...versions[0].overrides, mark: { locked: true, frame: { columns: [1, 2], rows: [1, 1] } } } }
    const saved = `${JSON.stringify(byHand, null, 2)}\n`
    await mkdir(join(dir, '.axis'))
    await copyFile(join(dir, 'brief-1.axis.json'), join(dir, '.axis', 'brief-1.axis.json'))
    await writeFile(join(dir, 'brief-1.axis.json'), saved)
    await writeFile(join(dir, '.axis', 'brief-1.saved'), createHash('sha256').update(saved).digest('hex'))
    assert.match((await axis('verdicts', 'brief-1.axis.json')).stdout, /^brief-1\.axis\.json: not judged$/m)
    const told = await axis('diff', 'brief-1.axis.json')
    assert.match(told.stdout, /^brief-1\.axis\.json: 2 changes by hand\n {2}page: palette set to "night-brass"\n {2}mark: moved \d+(\.\d)? px left\n$/)
    assert.equal((JSON.parse((await axis('diff', 'brief-1.axis.json', '--json')).stdout) as { changes: unknown[] }).changes.length, 2)
    assert.match((await axis('diff', 'brief-2.axis.json', 'brief-1.axis.json')).stdout, /changes from brief-1/)

    const lidded = page({ elements: [
      { id: 'under', text: 'UNDER', size: 200, frame: { x: 100, y: 100, w: 900, h: 300 } },
      { id: 'lid', shape: [{ d: 'M0 0H100V100H0Z' }], fit: 'stretch', frame: { x: 0, y: 0, w: 1080, h: 1440 } },
      { id: 'verso', side: 'back', text: 'BACK\nBACK\nBACK', size: 200, frame: { x: 100, y: 100, w: 900, h: 300 } },
    ] })
    await mkdir(join(dir, 'round'))
    await writeFile(join(dir, 'round', 'covered.axis.json'), JSON.stringify(lidded))
    const behind = await axis('inspect', join('round', 'covered.axis.json'))
    assert.match(behind.stdout, /! verso: .*taller than its frame/)
    assert.match(behind.stdout, /under: .*behind lid/)
    assert.match((await axis('verdicts', '.')).stdout, /^round\/covered\.axis\.json: not judged$/m, 'a version in a folder is left out')
    await writeFile(join(dir, 'tool-1.axis.json'), JSON.stringify({ format: 'axis/1', tool: 'contour', seed: 1 }))
    await writeFile(join(dir, 'tool-2.axis.json'), JSON.stringify({ format: 'axis/1', tool: 'contour', seed: 2 }))
    assert.match((await axis('diff', 'tool-2.axis.json', 'tool-1.axis.json')).stdout, /seed 1, now 2/)

    await writeFile(join(dir, 'wrong.axis.json'), JSON.stringify(page({ elements: [
      { id: 'one', text: 'ONE', size: 200, frame: { x: 100, y: 100, w: 600, h: 300 } },
      { id: 'on', text: 'TWO', size: 200, frame: { x: 160, y: 130, w: 600, h: 300 } },
      { id: 'out', text: 'OUT', size: 200, frame: { x: 1400, y: 900, w: 600, h: 300 } },
      { id: 'pale', text: 'PALE', size: 200, color: 'background', frame: { x: 100, y: 1400, w: 900, h: 300 } },
    ] })))
    const wrong = await axis('inspect', 'wrong.axis.json')
    assert.equal(wrong.code, 1)
    assert.deepEqual([...wrong.stdout.matchAll(/^ {2}! (\w+: [a-z]+)/gm)].map(([, what]) => what), ['one: lies', 'out: runs', 'pale: contrast'], wrong.stdout)
    // Type over type is no fault where the two are told apart: by the colour of the crossing, or by 3:1.
    const over = [{ id: 'one', text: 'ONE', size: 200, frame: { x: 100, y: 100, w: 600, h: 300 } }, { id: 'on', text: 'TWO', size: 200, frame: { x: 160, y: 130, w: 600, h: 300 } }]
    await writeFile(join(dir, 'crossed.axis.json'), JSON.stringify(page({ elements: [{ ...over[0], textOver: 'accent' }, over[1]] })))
    await writeFile(join(dir, 'quiet.axis.json'), JSON.stringify(page({ elements: over, overrides: { one: { opacity: 0.3 } } })))
    const crossedOver = await axis('inspect', 'crossed.axis.json', 'quiet.axis.json')
    assert.equal(crossedOver.code, 0, crossedOver.stdout)
    // Ink on a band of its own colour is gone though both are whole; the same words beside the band are not.
    const band = { id: 'band', shape: [{ d: 'M0 0H100V100H0Z', fill: 'ink' }], fit: 'stretch', frame: { x: 0, y: 1000, w: 1080, h: 200 } }
    await writeFile(join(dir, 'lost.axis.json'), JSON.stringify(page({ elements: [band, { id: 'gone', text: 'GONE', size: 60, frame: { x: 100, y: 1050, w: 600, h: 100 } }, { id: 'seen', text: 'SEEN', size: 60, color: 'background', frame: { x: 700, y: 1050, w: 300, h: 100 } }] })))
    assert.deepEqual([...(await axis('inspect', 'lost.axis.json')).stdout.matchAll(/^ {2}! (.+)$/gm)].map(([, line]) => line), ['gone: 100% of it cannot be seen against what it lies on or under'])
    // A thin rule through small words strikes them out; one under them does not, nor does one through a title.
    const ruled = (id: string, y: number, size: number, at: number) => [{ id, text: id.toUpperCase(), size, frame: { x: 100, y, w: 900, h: size * 1.2 } }, { id: `${id}-rule`, shape: [{ d: 'M0 0H100V100H0Z', fill: 'accent' }], fit: 'stretch', frame: { x: 0, y: y + size * at, w: 1080, h: 3 } }]
    await writeFile(join(dir, 'struck.axis.json'), JSON.stringify(page({ elements: [...ruled('struck', 100, 40, 0.6), ...ruled('under', 400, 40, 1.4), ...ruled('title', 700, 300, 0.6)] })))
    assert.deepEqual([...(await axis('inspect', 'struck.axis.json')).stdout.matchAll(/^ {2}! (.+)$/gm)].map(([, line]) => line), ['struck: struck-rule runs through it like a line through words'])
    // 3.3:1 is enough for a title and too little for a small line.
    const quiet = { color: 'secondary', frame: { x: 100, y: 100, w: 900, h: 300 } }
    await writeFile(join(dir, 'faint.axis.json'), JSON.stringify(page({ palette: 'night-brass', elements: [{ id: 'large', text: 'LARGE', size: 200, ...quiet }, { id: 'small', text: 'SMALL', size: 40, ...quiet, frame: { ...quiet.frame, y: 600 } }] })))
    assert.deepEqual([...(await axis('inspect', 'faint.axis.json')).stdout.matchAll(/^ {2}! (.+)$/gm)].map(([, line]) => line), ['small: contrast 3.3 on the page, under 4.5 for text this small'])
    console.log('   arranged, compared and inspected from the command line')
    await writeFile(join(dir, 'bad.axis.json'), JSON.stringify(page({ palette: 'nope' })))
    assert.equal((await axis('check', 'bad.axis.json')).code, 1)
  })
} finally {
  await session.close()
  await rm(dir, { recursive: true, force: true })
}
