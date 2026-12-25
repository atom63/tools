import { isRecord } from '../config/resolve'
import type { ConfigIssue } from '../config/types'
import { effectDefaults, EFFECT_IDS, EFFECTS, effectsMove, effectsShow, effectUniforms, type EffectId, type EffectValues } from '../effects/effects'
import { FRAGMENT, VERTEX, type EffectPass } from '../effects/shader'
import { ACRYLIC, acrylicDefaults, ACRYLIC_KINDS, acrylicPlate, acrylicUniforms, TOUCHES, type Acrylic, type AcrylicPlate } from '../acrylic/acrylic'
import { ACRYLIC_FRAGMENT } from '../acrylic/shader'
import { FOLD_AMOUNT, FOLD_DEPTH, FOLD_GROUND, FOLD_LINES, FOLD_THICKNESS, foldProblem, foldUniforms, lyingBox, type FoldLine, type FoldValues } from '../fold/fold'
import { FOLD_FRAGMENT } from '../fold/shader'
import { FINISHES, finishDefaults, finishUniforms, LIGHT_AT, reliefRange, SHEET_FINISHES, sheetFinishDefaults, TINTS, PATTERNS, type Finish, type FinishKind, type FinishPlate, type FinishScene, type SheetFinish, type SheetFinishKind } from '../finish/finish'
import { FINISH_FRAGMENT, PLATE_BLUR } from '../finish/shader'
import { PAPER_AMOUNT, PAPER_KINDS, PAPER_SEED, paperUniforms, type PaperValues } from '../paper/paper'
import { paperFragment } from '../paper/shader'
import { FILM_FRAGMENT, WEAR_FRAGMENT } from '../surface/shader'
import { FILM, FILM_KINDS, filmDefaults, filmPlate, filmUniforms, WEAR, wearDefaults, wearPlate, wearUniforms, type FilmValues, type WearValues } from '../surface/surface'
import { RATIO_SIZES, toolCanvas } from '../tools/ratios'
import { frameCount } from '../tools/timeline'
import { frameRect } from './grid'
import { effectsAt, effectTracks, foldAmountAt, lightAt, movesAt, shines } from './motion'
import { sheetColour } from './plates'
import { SHARE, sideOf } from './render'
import type { ResolvedElement, ResolvedPage } from './types'

/** Reads a page's `effects`: an effect that is named is on, and what it leaves out has its default. */
export function readEffects(raw: unknown, issues: ConfigIssue[]): EffectValues {
  const effects: EffectValues = {}
  if (raw === undefined) return effects
  const warn = (path: string, message: string) => issues.push({ level: 'warning', path: `effects${path}`, message })
  if (!isRecord(raw)) {
    warn('', 'not an object; ignored')
    return effects
  }
  for (const [key, given] of Object.entries(raw)) {
    const id = EFFECT_IDS.find((item) => item === key)
    if (!id || !isRecord(given)) {
      warn(`.${key}`, id ? 'not an object; ignored' : `not one of ${EFFECT_IDS.join(', ')}; ignored`)
      continue
    }
    const values = effectDefaults(id)
    for (const [name, value] of Object.entries(given)) {
      const parameter = EFFECTS[id].find((item) => item.id === name)
      if (!parameter) warn(`.${id}.${name}`, `not one of ${Object.keys(values).join(', ')}; ignored`)
      else if (typeof value !== 'number' || !(value >= parameter.min && value <= parameter.max) || ('whole' in parameter && !Number.isInteger(value)))
        warn(`.${id}.${name}`, `must be a ${'whole' in parameter ? 'whole ' : ''}number from ${parameter.min} to ${parameter.max}; the default stays`)
      else values[name] = value
    }
    effects[id as EffectId] = values
  }
  return effects
}

type Ranges = Record<string, { min: number; max: number }>

/** Reads the numbers of `values` that are given, whole for a `seed`; one it cannot use keeps its default. */
function readNumbers<T extends object>(at: string, raw: Record<string, unknown>, ranges: Ranges, values: T, issues: ConfigIssue[]): T {
  const read = { ...values } as Record<string, unknown>
  for (const [name, value] of Object.entries(raw)) {
    if (name === 'kind' && 'kind' in values) continue
    const range = Object.hasOwn(ranges, name) ? ranges[name] : undefined
    const whole = name === 'seed'
    if (!range) issues.push({ level: 'warning', path: `${at}.${name}`, message: `not one of ${Object.keys(values).join(', ')}; ignored` })
    else if (typeof value !== 'number' || !(value >= range.min && value <= range.max) || (whole && !Number.isInteger(value)))
      issues.push({ level: 'warning', path: `${at}.${name}`, message: `must be a ${whole ? 'whole ' : ''}number from ${range.min} to ${range.max}; the default stays` })
    else read[name] = value
  }
  return read as T
}

/** Reads a layer that is one of a few kinds with numbers: the kind is enough. */
function readKind<K extends string, T extends { kind: K }>(at: string, raw: unknown, kinds: readonly K[], ranges: Ranges, defaults: (kind: K) => T, issues: ConfigIssue[]): T | undefined {
  if (raw === undefined) return undefined
  const kind = isRecord(raw) ? kinds.find((item) => item === raw.kind) : undefined
  if (isRecord(raw) && kind) return readNumbers(at, raw, ranges, defaults(kind), issues)
  issues.push({ level: 'warning', path: isRecord(raw) ? `${at}.kind` : at, message: `${isRecord(raw) ? `not one of ${kinds.join(', ')}` : 'not an object'}; there is no ${at.slice(at.lastIndexOf('.') + 1)}` })
  return undefined
}

/** Reads a page's `paper`: a kind is enough, and what it leaves out has its default. */
export const readPaper = (raw: unknown, issues: ConfigIssue[]): PaperValues | undefined =>
  readKind('paper', raw, PAPER_KINDS, { amount: PAPER_AMOUNT, seed: PAPER_SEED }, (kind) => ({ kind, amount: PAPER_AMOUNT.value, seed: PAPER_SEED.value }), issues)

/** Reads a page's `film`, the same way. */
export const readFilm = (raw: unknown, issues: ConfigIssue[]): FilmValues | undefined => readKind('film', raw, FILM_KINDS, FILM, filmDefaults, issues)

/** Reads a finish: its kind is enough, and a field the kind does not have is left out. */
function readFinishOf<K extends string, T extends { kind: K }>(at: string, raw: unknown, kinds: Record<K, object>, defaults: (kind: K) => T, relief: (kind: K) => { min: number; max: number }, issues: ConfigIssue[]): T | undefined {
  if (raw === undefined) return undefined
  const warn = (path: string, message: string) => issues.push({ level: 'warning', path: `${at}${path}`, message })
  const names = Object.keys(kinds) as K[]
  const kind = isRecord(raw) ? names.find((item) => item === raw.kind) : undefined
  if (!isRecord(raw) || !kind) {
    warn(isRecord(raw) ? '.kind' : '', `${isRecord(raw) ? `not one of ${names.join(', ')}` : 'not an object'}; there is no finish`)
    return undefined
  }
  const finish: Record<string, unknown> = defaults(kind)
  for (const [name, value] of Object.entries(raw)) {
    if (name === 'kind') continue
    const { min, max } = relief(kind)
    const list: readonly string[] | undefined = name === 'tint' ? TINTS : name === 'pattern' ? PATTERNS : undefined
    if (!Object.hasOwn(finish, name)) warn(`.${name}`, `${kind} has ${Object.keys(finish).slice(1).join(' and ') || 'nothing to set'}; ignored`)
    else if (list ? list.includes(value as string) : typeof value === 'number' && value >= min && value <= max) finish[name] = value
    else warn(`.${name}`, `must be ${list ? `one of ${list.join(', ')}` : `a number from ${min} to ${max}`}; the default stays`)
  }
  return finish as T
}

/** Reads an element's `finish`. */
export const readFinish = (raw: unknown, at: string, issues: ConfigIssue[]): Finish | undefined => readFinishOf<FinishKind, Finish>(at, raw, FINISHES, finishDefaults, reliefRange, issues)

/** Reads a shape's `acrylic`: a kind is enough, and what it leaves out is what that kind starts at. */
export function readAcrylic(raw: unknown, at: string, issues: ConfigIssue[]): Acrylic | undefined {
  if (!isRecord(raw) || raw.touch === undefined) return readKind(at, raw, ACRYLIC_KINDS, ACRYLIC, acrylicDefaults, issues)
  const { touch, ...rest } = raw
  const acrylic = readKind(at, rest, ACRYLIC_KINDS, ACRYLIC, acrylicDefaults, issues)
  const known = TOUCHES.find((item) => item === touch)
  if (acrylic && !known) issues.push({ level: 'warning', path: `${at}.touch`, message: `must be one of ${TOUCHES.join(', ')}; the default stays` })
  return acrylic && known ? { ...acrylic, touch: known } : acrylic
}

/** Reads the `finish` of the whole sheet. */
export const readSheetFinish = (raw: unknown, issues: ConfigIssue[]): SheetFinish | undefined => readFinishOf<SheetFinishKind, SheetFinish>('finish', raw, SHEET_FINISHES, sheetFinishDefaults, () => ({ min: 0, max: 0 }), issues)

/** Reads where the light on the finishes stands. */
export function readLight(raw: unknown, issues: ConfigIssue[]): number {
  if (raw === undefined) return LIGHT_AT.value
  if (typeof raw === 'number' && raw >= LIGHT_AT.min && raw <= LIGHT_AT.max) return raw
  issues.push({ level: 'warning', path: 'light', message: `must be a number from ${LIGHT_AT.min} to ${LIGHT_AT.max}; the default stays` })
  return LIGHT_AT.value
}

/** Reads a page's `wear`: `{}` is a sheet with all its defaults. */
export function readWear(raw: unknown, issues: ConfigIssue[]): WearValues | undefined {
  if (raw === undefined) return undefined
  if (isRecord(raw)) return readNumbers('wear', raw, WEAR, wearDefaults(), issues)
  issues.push({ level: 'warning', path: 'wear', message: 'not an object; the page is not worn' })
  return undefined
}

/** Reads a page's `fold`: its lines are enough, and one the sheet has no room for is left out. */
export function readFold(raw: unknown, height: number, issues: ConfigIssue[]): FoldValues | undefined {
  if (raw === undefined) return undefined
  const warn = (path: string, message: string) => issues.push({ level: 'warning', path: `fold${path}`, message })
  if (!isRecord(raw) || !Array.isArray(raw.lines)) {
    warn('', 'needs a list of lines; the page is not folded')
    return undefined
  }
  const why = { shallow: `depth must be at least ${FOLD_DEPTH}`, above: 'its strip is deeper than the panel above it is tall', below: 'the sheet ends before the pleat does' }
  const lines: FoldLine[] = []
  const given = raw.lines.map((line, index) => ({ line, index })).sort((a, b) => (isRecord(a.line) && isRecord(b.line) ? Number(a.line.at) - Number(b.line.at) || 0 : 0))
  for (const { line, index } of given) {
    const path = `.lines.${index}`
    if (!isRecord(line) || typeof line.at !== 'number' || typeof line.depth !== 'number') warn(path, 'needs at and depth in canvas px; left out')
    else if (lines.length === FOLD_LINES) warn(path, `a page has at most ${FOLD_LINES} folds; left out`)
    else {
      const next = { at: line.at, depth: line.depth }
      const problem = foldProblem(lines, next, height)
      if (problem) warn(path, `${why[problem]}; left out`)
      else lines.push(next)
    }
  }
  if (!lines.length) {
    warn('.lines', 'has no fold the sheet has room for; the page is not folded')
    return undefined
  }
  const fold: FoldValues = { lines, amount: FOLD_AMOUNT.value, thickness: FOLD_THICKNESS.value, ground: FOLD_GROUND }
  for (const [name, value] of Object.entries(raw)) {
    if (name === 'lines') continue
    if (name === 'ground') {
      if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) fold.ground = value
      else warn('.ground', 'must be a colour as #rrggbb; the default stays')
    } else if (name === 'amount' || name === 'thickness') {
      const { min, max } = name === 'amount' ? FOLD_AMOUNT : FOLD_THICKNESS
      if (typeof value === 'number' && value >= min && value <= max) fold[name] = value
      else warn(`.${name}`, `must be a number from ${min} to ${max}; the default stays`)
    } else warn(`.${name}`, 'not one of lines, amount, thickness, ground; ignored')
  }
  return fold
}

/** Whether anything is drawn over the finished page: an effect, the paper under all of it, a finish, its wear, its folds, a film, or acrylic. */
export const pageShaded = (page: Pick<ResolvedPage, 'effects' | 'timeline' | 'paper' | 'finish' | 'elements' | 'overrides' | 'wear' | 'fold' | 'film'>) =>
  !!page.paper || !!page.wear || !!page.fold || !!page.film || effectsShow(page.effects) || effectTracks(page).length > 0 || acrylicOn(page) || shines({ finish: page.finish, elements: page.elements.filter(({ id }) => !page.overrides[id]?.hidden) })

/** Whether a piece of acrylic lies on the page. */
const acrylicOn = ({ elements, overrides }: Pick<ResolvedPage, 'elements' | 'overrides'>) => elements.some((element) => element.kind === 'shape' && element.acrylic && !overrides[element.id]?.hidden)

/** The papers whose tooth foil shows. */
const ROUGH_PAPERS = ['cotton', 'xuan', 'board', 'black', 'laid', 'corrugated', 'gold']

/** What draws the page's finishes: the board it is printed on, each element's in turn, and a film over them all. */
function finishSteps(page: ResolvedPage, plates: FinishPlate[], t: number, bend: FinishScene['bend']): EffectPass['steps'] {
  const { width, height } = RATIO_SIZES[page.canvas]
  const scene = { page: { width, height }, light: lightAt(page, t), tooth: !page.paper ? 0.15 : ROUGH_PAPERS.includes(page.paper.kind) ? 1 : 0.4, bend }
  const step = (finish: Finish | SheetFinish, plate?: FinishPlate): EffectPass['steps'][number] => {
    const run = (x: number, y: number, channel: number) => ({ fragment: PLATE_BLUR, uniforms: { uPage: [width, height], uRun: [x, y, channel], ...bend } })
    return { fragment: FINISH_FRAGMENT, uniforms: finishUniforms(finish, scene, plate), ...(plate ? { mask: { svg: plate.svg, blur: [run(1, 0, plate.channel), run(0, 1, -1)] } } : {}) }
  }
  const over = page.finish?.kind === 'holo-film'
  return [
    ...(page.finish && !over ? [step(page.finish, plates.find(({ finish }) => finish.kind === 'white'))] : []),
    ...plates.flatMap((plate) => (plate.finish.kind === 'white' ? [] : [step(plate.finish, plate)])),
    ...(page.finish && over ? [step(page.finish)] : []),
  ]
}

const hex = (channels: number[]) => `#${channels.map((value) => Math.round(value * 255).toString(16).padStart(2, '0')).join('')}`

/** The most sheets, and tapes that hold one, the paper's shader knows of. */
const SHEETS = 6

interface Lying {
  box: number[]
  how: number[]
}

/** Whether a tape's middle line, or an end's corner, is on a sheet. */
function holds({ box: [x, y, halfW, halfH], how: [angle] }: Lying, { box: [sheetX, sheetY, sheetW, sheetH], how: [turn] }: Lying): boolean {
  return [-1, -0.5, 0, 0.5, 1].some((along) =>
    [-1, 0, 1].some((across) => {
      const [dx, dy] = [along * halfW, across * halfH]
      const [fromX, fromY] = [x + dx * Math.cos(angle) - dy * Math.sin(angle) - sheetX, y + dx * Math.sin(angle) + dy * Math.cos(angle) - sheetY]
      return Math.abs(fromX * Math.cos(turn) + fromY * Math.sin(turn)) < sheetW && Math.abs(fromY * Math.cos(turn) - fromX * Math.sin(turn)) < sheetH
    }),
  )
}

/**
 * Where sheets of their own paper lie on the page at a loop position, for the paper under them. A tape that holds one
 * down goes with it, or it would change where it crosses the sheet's edge; which it holds is settled by where they rest.
 */
export function sheetUniforms(page: ResolvedPage, t: number): Record<string, number[]> {
  const at = (element: ResolvedElement, t?: number): Lying[] => {
    const { frame = element.frame, rotate = 0, opacity = 1, hidden } = page.overrides[element.id] ?? {}
    if ((element.kind !== 'graphic' && element.kind !== 'sheet') || hidden) return []
    const box = frame ? frameRect(page.grid, frame) : element.kind === 'sheet' ? page.grid.area : { x: 0, y: 0, w: RATIO_SIZES[page.canvas].width, h: RATIO_SIZES[page.canvas].height }
    const covers = element.kind === 'graphic' && element.fit === 'cover'
    const content = element.kind === 'sheet' ? lyingBox(element.sheet) : element.config.tool.piece?.fills?.(element.config.parameters) ? box : toolCanvas(element.config.tool, element.config.ratio).content
    const scale = Math[covers ? 'max' : 'min'](box.w / content.w, box.h / content.h)
    const { position = { x: 0, y: 0 }, scale: zoom = 1, rotate: turn = rotate, opacity: shown = opacity } = t === undefined ? {} : movesAt(page.timeline, element.id, t)
    const angle = (turn * Math.PI) / 180
    /** Its middle from the frame's middle, and half its size; what covers its frame is cut to it. */
    const along = (size: number, room: number, share: number) => {
      const [from, to] = [(room - size) * share - room / 2, (room - size) * share - room / 2 + size]
      const [start, end] = covers ? [Math.max(from, -room / 2), Math.min(to, room / 2)] : [from, to]
      return [((start + end) / 2) * zoom, ((end - start) / 2) * zoom]
    }
    const [offX, halfW] = along(content.w * scale, box.w, SHARE[element.align])
    const [offY, halfH] = along(content.h * scale, box.h, SHARE[element.anchor])
    // An element turns and grows about its frame's middle, wherever in the frame it stands.
    const x = box.x + box.w / 2 + position.x + offX * Math.cos(angle) - offY * Math.sin(angle)
    const y = box.y + box.h / 2 + position.y + offX * Math.sin(angle) + offY * Math.cos(angle)
    return [{ box: [x, y, halfW, halfH], how: [angle, shown] }]
  }
  const below: Lying[] = []
  const lying = page.elements.flatMap((element) => {
    if (element.kind === 'sheet') {
      below.push(...at(element))
      return at(element, t)
    }
    if (element.kind !== 'graphic') return []
    const { tool: { piece }, parameters } = element.config
    if (piece?.sheet) below.push(...at(element))
    else if (!piece?.fills?.(parameters) || !below.length || !at(element).some((tape) => below.some((sheet) => holds(tape, sheet)))) return []
    return at(element, t)
  })
  return Object.fromEntries(Array.from({ length: SHEETS }, (_, i) => lying[lying.length - 1 - i]).flatMap((sheet, i) => [[`uSheet${i}`, sheet?.box ?? [0, 0, 0, 0]], [`uLies${i}`, sheet?.how ?? [0, 0]]]))
}

/**
 * What draws the page's effects, then its paper, its finishes, its wear, its folds, the film and the acrylic, at a loop
 * position; undefined when it has none of them. `finishes` and `acrylics` are the plates `pageDrawer` gave with the picture of that moment.
 */
export function effectPass(page: ResolvedPage, t = page.t, finishes: FinishPlate[] = [], acrylics: AcrylicPlate[] = [], trim = 0): EffectPass | undefined {
  if (!pageShaded(page)) return undefined
  const size = { ...RATIO_SIZES[page.canvas], background: sheetColour(page), ink: page.palette.roles.ink }
  const steps: EffectPass['steps'] = []
  const now = effectsAt(page, t)
  const effects = effectUniforms(now, size, { t, frame: Math.round(t * frameCount(page.timeline)), seconds: page.timeline.seconds })
  const bend = { uRipple: effects.uRipple, uBulge: effects.uBulge, uJelly: effects.uJelly, uBreath: effects.uBreath }
  if (effectsShow(now)) steps.push({ fragment: FRAGMENT, uniforms: effects })
  if (page.paper) steps.push({ fragment: paperFragment(PAPER_KINDS.indexOf(page.paper.kind)), uniforms: { ...paperUniforms(page.paper, size, trim), ...sheetUniforms(sideOf(page, 'front'), t), ...bend } })
  steps.push(...finishSteps(page, finishes, t, bend))
  if (page.wear) steps.push({ fragment: WEAR_FRAGMENT, uniforms: wearUniforms(page.wear, size), plate: wearPlate(page.wear) })
  if (page.fold) {
    const sheet = page.paper ? hex(paperUniforms(page.paper, size).uStock) : size.background
    steps.push({ fragment: FOLD_FRAGMENT, uniforms: foldUniforms({ ...page.fold, amount: foldAmountAt(page, t) }, { ...size, sheet }, { back: hasBack(page), mono: page.mono }) })
  }
  if (page.film) steps.push({ fragment: FILM_FRAGMENT, uniforms: filmUniforms(page.film, size), plate: filmPlate(page.film) })
  const run = (x: number, y: number, channel: number) => ({ fragment: PLATE_BLUR, uniforms: { uPage: [size.width, size.height], uRun: [x, y, channel] } })
  for (const plate of acrylics)
    steps.push({
      fragment: ACRYLIC_FRAGMENT,
      uniforms: acrylicUniforms(plate, size, lightAt(page, t)),
      plate: acrylicPlate(plate.acrylic),
      mask: { svg: plate.outline, blur: [run(1, 0, 0), run(0, 1, -1)] },
      ...(plate.over ? { over: plate.over } : {}),
    })
  // The faces or pictures of what is finished may still be loading: until then the page goes through as it is, on the same WebGL canvas.
  if (!steps.length) steps.push({ fragment: FRAGMENT, uniforms: effects })
  return { vertex: VERTEX, steps }
}

/** Whether anything is printed on the back of the page. */
export const hasBack = (page: Pick<ResolvedPage, 'elements'>) => page.elements.some(({ side }) => side === 'back')

/** What the back of a page goes through before the page folds: the same paper and the same hands. */
export const backPass = (page: ResolvedPage, finishes: FinishPlate[] = [], trim = 0) => effectPass({ ...page, finish: undefined, elements: page.elements.flatMap(({ side, ...element }) => (side ? [element] : [])), effects: {}, fold: undefined, film: undefined }, page.t, finishes, [], trim)

/** Px cut off a sheet that lies on a page, so that its paper's rim does not draw a second frame inside its own edge. */
export const LYING_TRIM = 80

/** What draws a sheet that lies on a page, on a clear ground. One without folds is a single thin sheet. */
export function lyingPass(sheet: ResolvedPage, flip: boolean, finishes: FinishPlate[] = []): EffectPass {
  const fold = sheet.fold ?? { lines: [], amount: 0, thickness: FOLD_THICKNESS.value, ground: FOLD_GROUND }
  const pass = effectPass({ ...sheet, fold }, sheet.t, finishes, [], LYING_TRIM)!
  const last = pass.steps.at(-1)!
  return { ...pass, clear: true, steps: [...pass.steps.slice(0, -1), { ...last, uniforms: { ...last.uniforms, ...foldUniforms(fold, { ...RATIO_SIZES[sheet.canvas], sheet: '#ffffff' }, { flip, back: hasBack(sheet), clear: true, mono: sheet.mono }), uSheet: last.uniforms.uSheet } }] }
}

/** Whether the page has a loop to play: something on its timeline, or an effect that moves by itself. */
export const pageMoves = (page: ResolvedPage) => page.timeline.tracks.some(({ muted }) => !muted) || effectsMove(page.effects)
