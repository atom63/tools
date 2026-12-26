import { isRecord, readOutput, resolveConfig } from '../config/resolve'
import { CONFIG_FORMAT, type ConfigIssue } from '../config/types'
import { FACE_NAMES, type FaceName } from '../tools/layout/face'
import { RATIO_IDS, RATIO_SIZES, toolRatios, type RatioId } from '../tools/ratios'
import { GRAIN_PARAMETER, PALETTE_PARAMETER } from '../tools/request'
import type { ToolDefinition, ToolPalettePreset } from '../tools/types'
import { CAPTION_INPUT } from '../tools/annotation'
import { readShape } from '../shape/shape'
import { readAcrylic, readEffects, readFinish, readFold, readFilm, readLight, readPaper, readSheetFinish, readWear } from './effects'
import { GRID_RANGES, pageGrid, type PageGrid } from './grid'
import { readTimeline } from './motion'
import { readPhoto } from './photos'
import { ALIGNS, FITS, LAYOUT_LOOKS, LAYOUT_STYLES, LAYOUT_TEXTS, PAGE_FORMAT, SHAPE_FITS, SHEET_FIELDS, TEXT_COLORS, type Align, type Fit, type Frame, type LayoutLook, type LayoutStyle, type LayoutText, type Override, type PageGridSettings, type PageLayout, type ResolvedElement, type ResolvedPage, type ResolvedText, type ShapeFit } from './types'

const PAGE_KEYS = new Set(['format', 'canvas', 'palette', 'grid', 'elements', 'overrides', 'layout', 'timeline', 'effects', 'paper', 'finish', 'light', 'wear', 'fold', 'film', 't', 'output', 'sheets', 'mono', 'photos'])
/** What a sheet that lies on a page can have. */
const SHEET_KEYS = new Set<string>(SHEET_FIELDS)
/** Parts of the format that are planned and not drawn yet: named, so nobody takes silence for support. */
const PLANNED_KEYS = new Set(['text'])
/** Fields of an `axis/1` file that a picture element takes, and its own. */
const CONFIG_KEYS = new Set(['tool', 'preset', 'seed', 'inputs', 'parameters', 'canvas'])
const FRAME_KEYS = new Set(['id', 'frame', 'align', 'anchor', 'split', 'overprint', 'side', 'finish'])
const LAYOUT_MODE = 'layout.mode'
/** Letters, digits and dashes: the id also prefixes the element's SVG ids, which end the prefix with `__`. */
const ID = /^[a-z][a-z0-9-]*$/

export const DEFAULT_PALETTE = 'studio-white'
export const TEXT_DEFAULTS: Omit<ResolvedText, 'text'> = { face: 'grotesk', size: 160, color: 'ink', leading: 1.2, tracking: 0, vertical: false, outline: false }
/** The accepted numbers, ends included. */
export const TEXT_RANGES = { size: [8, 4000], leading: [0.5, 4], tracking: [-200, 2000] } as const
/** A frame in canvas px. */
export const FRAME_RANGES = { x: [-20000, 20000], y: [-20000, 20000], w: [1, 20000], h: [1, 20000] } as const
export const OVERRIDE_RANGES = { rotate: [-360, 360], opacity: [0, 1] } as const

export function isPage(raw: unknown): boolean {
  return isRecord(raw) && raw.format === PAGE_FORMAT
}

/** Every palette the tools offer, each id once. */
export function pagePalettes(tools: ToolDefinition[]): ToolPalettePreset[] {
  const byId = new Map<string, ToolPalettePreset>()
  for (const tool of tools) for (const palette of tool.palettes) if (!byId.has(palette.id)) byId.set(palette.id, palette)
  return [...byId.values()]
}

const isRatio = (value: unknown): value is RatioId => RATIO_IDS.includes(value as RatioId)
const within = (value: unknown, [min, max]: readonly [number, number]): value is number => typeof value === 'number' && value >= min && value <= max

function readGrid(raw: unknown, ratio: RatioId, issues: ConfigIssue[]): PageGrid {
  const settings: PageGridSettings = {}
  if (raw !== undefined && !isRecord(raw)) issues.push({ level: 'warning', path: 'grid', message: 'not an object; the default columns and rows stay' })
  for (const [key, value] of Object.entries(isRecord(raw) ? raw : {})) {
    const range = Object.hasOwn(GRID_RANGES, key) ? GRID_RANGES[key as keyof typeof GRID_RANGES] : undefined
    const whole = key === 'columns' || key === 'rows'
    if (!range) issues.push({ level: 'warning', path: `grid.${key}`, message: 'not one of columns, rows, margin, gutter and bleed; ignored' })
    else if (!within(value, range) || (whole && !Number.isInteger(value))) issues.push({ level: 'warning', path: `grid.${key}`, message: `must be a ${whole ? 'whole ' : ''}number from ${range[0]} to ${range[1]}; the default stays` })
    else settings[key as keyof PageGridSettings] = value
  }
  const grid = pageGrid(ratio, settings)
  if (!grid) issues.push({ level: 'warning', path: 'grid', message: 'the margins and gutters leave no room for the columns and rows; the defaults stay' })
  return grid ?? pageGrid(ratio)!
}

/** A frame the grid has, or undefined with a warning. */
function readFrame(raw: unknown, grid: PageGrid, path: string, issues: ConfigIssue[]): Frame | undefined {
  const refuse = (message: string) => {
    issues.push({ level: 'warning', path, message: `${message}; ignored` })
    return undefined
  }
  const span = (value: unknown, count: number): value is [number, number] => Array.isArray(value) && value.length === 2 && value.every(Number.isInteger) && value[0] >= 1 && value[0] <= value[1] && value[1] <= count
  const keys = isRecord(raw) ? Object.keys(raw).sort().join() : ''
  if (isRecord(raw) && keys === 'columns,rows') {
    const { columns, rows } = raw
    if (!span(columns, grid.columns)) return refuse(`columns must be the first and last column, from 1 to ${grid.columns}`)
    if (!span(rows, grid.rows)) return refuse(`rows must be the first and last row, from 1 to ${grid.rows}`)
    return { columns: [...columns], rows: [...rows] }
  }
  if (isRecord(raw) && keys === 'h,w,x,y') {
    const { x, y, w, h } = raw
    if (within(x, FRAME_RANGES.x) && within(y, FRAME_RANGES.y) && within(w, FRAME_RANGES.w) && within(h, FRAME_RANGES.h)) return { x, y, w, h }
    return refuse('x, y, w and h must be numbers in canvas px, w and h at least 1')
  }
  return refuse('needs { columns, rows } or { x, y, w, h }')
}

/** The fields every kind of element shares; `center` is where a picture or a shape stands, `start` where text does. */
function readInFrame(raw: Record<string, unknown>, grid: PageGrid, fallback: Align, at: string, issues: ConfigIssue[]) {
  const pick = (key: 'align' | 'anchor'): Align => {
    if (raw[key] === undefined || ALIGNS.includes(raw[key] as Align)) return (raw[key] as Align | undefined) ?? fallback
    issues.push({ level: 'warning', path: `${at}.${key}`, message: `must be one of ${ALIGNS.join(', ')}; the default stays` })
    return fallback
  }
  const frame = raw.frame === undefined ? undefined : readFrame(raw.frame, grid, `${at}.frame`, issues)
  if (raw.split !== undefined && typeof raw.split !== 'boolean') issues.push({ level: 'warning', path: `${at}.split`, message: 'must be true or false; ignored' })
  if (raw.overprint !== undefined && typeof raw.overprint !== 'boolean') issues.push({ level: 'warning', path: `${at}.overprint`, message: 'must be true or false; ignored' })
  if (raw.side !== undefined && raw.side !== 'front' && raw.side !== 'back') issues.push({ level: 'warning', path: `${at}.side`, message: 'must be front or back; it is on the front' })
  const finish = readFinish(raw.finish, `${at}.finish`, issues)
  return { ...(raw.side === 'back' ? { side: 'back' as const } : {}), id: raw.id as string, ...(frame ? { frame } : {}), ...(finish ? { finish } : {}), align: pick('align'), anchor: pick('anchor'), ...(raw.split === true ? { split: true as const } : {}), ...(raw.overprint === true ? { overprint: true as const } : {}) }
}

function readGraphic(raw: Record<string, unknown>, page: RatioId, grid: PageGrid, at: string, tools: ToolDefinition[], issues: ConfigIssue[]): ResolvedElement | undefined {
  const warn = (path: string, message: string) => issues.push({ level: 'warning', path: `${at}.${path}`, message })
  for (const key of Object.keys(raw)) if (!CONFIG_KEYS.has(key) && !FRAME_KEYS.has(key) && key !== 'fit') warn(key, 'not a field of a picture element; ignored')
  if (raw.canvas !== undefined && !isRatio(raw.canvas)) {
    issues.push({ level: 'error', path: `${at}.canvas`, message: `must be one of ${RATIO_IDS.join(', ')}` })
    return undefined
  }
  const { canvas, ...fields } = Object.fromEntries(Object.entries(raw).filter(([key]) => CONFIG_KEYS.has(key)))
  const tool = tools.find((item) => item.id === raw.tool)
  const ratio = (canvas as RatioId | undefined) ?? (tool && toolRatios(tool).includes(page) ? page : undefined)
  const config = resolveConfig({ format: CONFIG_FORMAT, ...fields, ...(ratio ? { canvas: RATIO_SIZES[ratio] } : {}) }, tools)
  for (const issue of config.issues) issues.push({ ...issue, path: `${at}.${issue.path}` })
  if (!('tool' in config)) return undefined

  // The page sets the type and the grain lies over the whole picture, so an element carries neither.
  const given = isRecord(raw.parameters) ? raw.parameters : {}
  if (given[LAYOUT_MODE] !== undefined && given[LAYOUT_MODE] !== 'off') warn(`parameters.${LAYOUT_MODE}`, 'an element carries no type of its own; add text elements to the page')
  if (Number(given[GRAIN_PARAMETER]) > 0) warn(`parameters.${GRAIN_PARAMETER}`, 'an element carries no grain; ignored')
  if (isRecord(raw.inputs) && raw.inputs[CAPTION_INPUT.id] !== undefined) warn(`inputs.${CAPTION_INPUT.id}`, 'an element carries no caption; add a text element to the page')
  if (raw.fit !== undefined && !FITS.includes(raw.fit as Fit)) warn('fit', `must be one of ${FITS.join(', ')}; the default stays`)
  const fit = FITS.find((item) => item === raw.fit) ?? 'contain'
  const parameters = { ...config.parameters }
  if (LAYOUT_MODE in parameters) parameters[LAYOUT_MODE] = 'off'
  if (GRAIN_PARAMETER in parameters) parameters[GRAIN_PARAMETER] = 0
  return { kind: 'graphic', ...readInFrame(raw, grid, 'center', at, issues), fit, config: { ...config, parameters }, ownPalette: given[PALETTE_PARAMETER] === parameters[PALETTE_PARAMETER] }
}

function readText(raw: Record<string, unknown>, grid: PageGrid, at: string, issues: ConfigIssue[]): ResolvedElement | undefined {
  if (typeof raw.text !== 'string' || !raw.text.trim()) {
    issues.push({ level: 'error', path: `${at}.text`, message: 'needs some text' })
    return undefined
  }
  const text: ResolvedText = { text: raw.text, ...TEXT_DEFAULTS }
  const allowed: Record<string, [(value: unknown) => boolean, string]> = {
    face: [(value) => FACE_NAMES.includes(value as FaceName), 'not a face; see `axis describe page`'],
    color: [(value) => TEXT_COLORS.includes(value as never), `must be one of ${TEXT_COLORS.join(', ')}`],
    textOver: [(value) => TEXT_COLORS.includes(value as never), `must be one of ${TEXT_COLORS.join(', ')}`],
    vertical: [(value) => typeof value === 'boolean', 'must be true or false'],
    outline: [(value) => typeof value === 'boolean', 'must be true or false'],
    ...Object.fromEntries(Object.entries(TEXT_RANGES).map(([key, range]) => [key, [(value: unknown) => within(value, range), `must be a number from ${range[0]} to ${range[1]}`]])),
  }
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'text' || FRAME_KEYS.has(key)) continue
    const rule = Object.hasOwn(allowed, key) ? allowed[key] : undefined
    if (!rule) issues.push({ level: 'warning', path: `${at}.${key}`, message: 'not a field of a text element; ignored' })
    else if (!rule[0](value)) issues.push({ level: 'warning', path: `${at}.${key}`, message: `${rule[1]}; the default stays` })
    else Object.assign(text, { [key]: value })
  }
  return { kind: 'text', ...readInFrame(raw, grid, 'start', at, issues), text }
}

function readFlat(raw: Record<string, unknown>, grid: PageGrid, at: string, issues: ConfigIssue[]): ResolvedElement | undefined {
  const shape = readShape(raw, at, issues)
  if (!shape) return undefined
  const warn = (path: string, message: string) => issues.push({ level: 'warning', path: `${at}.${path}`, message })
  for (const key of Object.keys(raw)) if (!['shape', 'textOver', 'fit', 'acrylic'].includes(key) && !FRAME_KEYS.has(key)) warn(key, 'not a field of a shape element; ignored')
  if (raw.fit !== undefined && !SHAPE_FITS.includes(raw.fit as ShapeFit)) warn('fit', `must be one of ${SHAPE_FITS.join(', ')}; the default stays`)
  const placed = readInFrame(raw, grid, 'center', at, issues)
  const acrylic = readAcrylic(raw.acrylic, `${at}.acrylic`, issues)
  if (acrylic && placed.side) warn('acrylic', 'nothing on the back of a page is acrylic; ignored')
  return { kind: 'shape', ...placed, ...(acrylic && !placed.side ? { acrylic } : {}), fit: SHAPE_FITS.find((item) => item === raw.fit) ?? 'contain', shape }
}

function readOverrides(raw: unknown, ids: Set<string>, grid: PageGrid, issues: ConfigIssue[]): Record<string, Override> {
  const overrides: Record<string, Override> = {}
  if (raw === undefined) return overrides
  if (!isRecord(raw)) {
    issues.push({ level: 'warning', path: 'overrides', message: 'not an object; ignored' })
    return overrides
  }
  for (const [id, value] of Object.entries(raw)) {
    if (!ids.has(id) || !isRecord(value)) {
      issues.push({ level: 'warning', path: `overrides.${id}`, message: ids.has(id) ? 'not an object; ignored' : 'no element has this id; ignored' })
      continue
    }
    const kept: Override = {}
    for (const [key, field] of Object.entries(value)) {
      if (key === 'frame') {
        const frame = readFrame(field, grid, `overrides.${id}.frame`, issues)
        if (frame) kept.frame = frame
        continue
      }
      const range = Object.hasOwn(OVERRIDE_RANGES, key) ? OVERRIDE_RANGES[key as keyof typeof OVERRIDE_RANGES] : undefined
      const ok = range ? within(field, range) : (key === 'hidden' || key === 'locked') && typeof field === 'boolean'
      if (ok) Object.assign(kept, { [key]: field })
      else issues.push({ level: 'warning', path: `overrides.${id}.${key}`, message: range ? `must be a number from ${range[0]} to ${range[1]}; ignored` : 'not understood; ignored' })
    }
    overrides[id] = kept
  }
  return overrides
}

/** The recipe the editor generates from. It draws nothing itself, so what it gets wrong is only left out. */
function readLayout(raw: unknown, elements: ResolvedElement[], issues: ConfigIssue[]): PageLayout | undefined {
  if (raw === undefined) return undefined
  const warn = (path: string, message: string) => issues.push({ level: 'warning', path, message: `${message}; ignored` })
  if (!isRecord(raw)) {
    warn('layout', 'not an object')
    return undefined
  }
  const kindOf = (id: unknown) => elements.find((element) => element.id === id)?.kind
  const layout: PageLayout = {}
  for (const [key, value] of Object.entries(raw)) {
    // Taken off in the editor, not yet saved.
    if (value === undefined) continue
    if (LAYOUT_TEXTS.includes(key as LayoutText)) {
      if (typeof value === 'string') layout[key as LayoutText] = value
      else warn(`layout.${key}`, 'must be text')
    } else if (key === 'rows') {
      if (typeof value === 'string') layout.rows = value
      else warn('layout.rows', 'must be text')
    } else if (key === 'style') {
      if (LAYOUT_STYLES.includes(value as LayoutStyle)) layout.style = value as LayoutStyle
      else warn('layout.style', `one of ${LAYOUT_STYLES.join(', ')}`)
    } else if (key === 'look') {
      if (LAYOUT_LOOKS.includes(value as LayoutLook)) layout.look = value as LayoutLook
      else warn('layout.look', `one of ${LAYOUT_LOOKS.join(', ')}`)
    } else if (key === 'picture') {
      if (kindOf(value) === 'graphic') layout.picture = value as string
      else warn('layout.picture', 'not the id of a picture element')
    } else if (key === 'pick') {
      if (Number.isInteger(value) && Number(value) >= 1) layout.pick = Number(value)
      else warn('layout.pick', 'must be a whole number from 1')
    } else if (key === 'made' && isRecord(value)) {
      const made = Object.entries(value).filter(([id, part]) => {
        const ok = part === 'shape' ? kindOf(id) === 'shape' : part === 'look' ? ['graphic', 'shape'].includes(kindOf(id) ?? '') : part === 'rows' ? kindOf(id) === 'graphic' : kindOf(id) === 'text' && LAYOUT_TEXTS.includes(part as LayoutText)
        if (!ok) warn(`layout.made.${id}`, `needs the id of a text element and one of ${LAYOUT_TEXTS.join(', ')}, or of a shape and "shape", or of a data-chart and "rows", or of a graphic or shape and "look"`)
        return ok
      })
      layout.made = Object.fromEntries(made) as PageLayout['made']
    } else warn(`layout.${key}`, 'not understood')
  }
  return layout
}

/** The photos a page carries, by file name. */
function readPhotos(raw: unknown, issues: ConfigIssue[]): Record<string, string> {
  if (raw === undefined) return {}
  if (!isRecord(raw)) {
    issues.push({ level: 'warning', path: 'photos', message: 'needs an object of photos by file name; ignored' })
    return {}
  }
  return Object.fromEntries(
    Object.entries(raw).filter((photo): photo is [string, string] => {
      const ok = !!readPhoto(photo[1])
      if (!ok) issues.push({ level: 'warning', path: `photos.${photo[0]}`, message: 'needs a data URL (base64) of a JPEG, PNG, WebP, GIF or AVIF; ignored' })
      return ok
    }),
  )
}

/** Reads the sheets that lie on a page, each as a page of its own; one that cannot be drawn stops the page. */
function readSheets(raw: unknown, tools: ToolDefinition[], issues: ConfigIssue[]): Map<string, ResolvedPage> {
  const sheets = new Map<string, ResolvedPage>()
  if (raw === undefined) return sheets
  if (!isRecord(raw)) {
    issues.push({ level: 'error', path: 'sheets', message: 'needs an object of sheets by name' })
    return sheets
  }
  for (const [name, given] of Object.entries(raw)) {
    const at = `sheets.${name}`
    if (!isRecord(given)) {
      issues.push({ level: 'error', path: at, message: 'not an object' })
      continue
    }
    for (const key of Object.keys(given)) if (!SHEET_KEYS.has(key)) issues.push({ level: 'warning', path: `${at}.${key}`, message: `not one of ${[...SHEET_KEYS].join(', ')}; ignored` })
    const sheet = resolvePage({ format: PAGE_FORMAT, ...Object.fromEntries(Object.entries(given).filter(([key]) => SHEET_KEYS.has(key))) }, tools)
    for (const issue of sheet.issues) issues.push({ ...issue, path: `${at}.${issue.path}` })
    if (!('elements' in sheet)) continue
    for (const element of sheet.elements) {
      if (element.kind !== 'shape' || !element.acrylic) continue
      issues.push({ level: 'warning', path: `${at}.${element.id}.acrylic`, message: 'acrylic lies on the page, not on a sheet; ignored' })
      delete element.acrylic
    }
    sheets.set(name, sheet)
  }
  return sheets
}

function readLying(raw: Record<string, unknown>, sheets: Map<string, ResolvedPage>, grid: PageGrid, at: string, issues: ConfigIssue[]): ResolvedElement | undefined {
  const sheet = typeof raw.sheet === 'string' ? sheets.get(raw.sheet) : undefined
  if (!sheet) {
    issues.push({ level: 'error', path: `${at}.sheet`, message: `${JSON.stringify(raw.sheet)} is not one of the page's sheets` })
    return undefined
  }
  for (const key of Object.keys(raw)) if ((!FRAME_KEYS.has(key) || key === 'finish') && key !== 'sheet' && key !== 'flip') issues.push({ level: 'warning', path: `${at}.${key}`, message: 'not a field of a sheet element; ignored' })
  if (raw.flip !== undefined && typeof raw.flip !== 'boolean') issues.push({ level: 'warning', path: `${at}.flip`, message: 'must be true or false; ignored' })
  // What is on the sheet has the finish, not the sheet as a thing on the page.
  return { kind: 'sheet', ...readInFrame({ ...raw, finish: undefined }, grid, 'center', at, issues), sheet, flip: raw.flip === true }
}

/**
 * Reads a page: a wrong format, canvas or palette, or an element that cannot be drawn, is an error and stops
 * it; anything else it does not understand is a warning and falls back to the default.
 */
export function resolvePage(raw: unknown, tools: ToolDefinition[]): ResolvedPage | { issues: ConfigIssue[] } {
  if (!isRecord(raw)) return { issues: [{ level: 'error', path: '', message: 'a page is a JSON object' }] }
  const issues: ConfigIssue[] = []
  const fail = (path: string, message: string) => issues.push({ level: 'error', path, message })
  if (raw.format !== PAGE_FORMAT) fail('format', `must be "${PAGE_FORMAT}"`)
  const canvas = raw.canvas === undefined ? '4:5' : raw.canvas
  if (!isRatio(canvas)) fail('canvas', `must be one of ${RATIO_IDS.join(', ')}`)
  const palette = pagePalettes(tools).find((item) => item.id === (raw.palette ?? DEFAULT_PALETTE))
  if (!palette) fail('palette', `unknown palette ${JSON.stringify(raw.palette)}; see \`axis describe page\``)
  const ratio = isRatio(canvas) ? canvas : '4:5'
  const grid = readGrid(raw.grid, ratio, issues)
  if (!Array.isArray(raw.elements)) fail('elements', 'needs a list of elements')
  for (const key of Object.keys(raw)) {
    if (PLANNED_KEYS.has(key)) issues.push({ level: 'warning', path: key, message: 'planned, not drawn yet; ignored' })
    else if (!PAGE_KEYS.has(key)) issues.push({ level: 'warning', path: key, message: 'unknown key; ignored' })
  }

  const sheets = readSheets(raw.sheets, tools, issues)
  const elements: ResolvedElement[] = []
  const ids = new Set<string>()
  for (const [index, item] of (Array.isArray(raw.elements) ? raw.elements : []).entries()) {
    const at = `elements.${index}`
    if (!isRecord(item)) {
      fail(at, 'not an object')
      continue
    }
    if (typeof item.id !== 'string' || !ID.test(item.id)) fail(`${at}.id`, 'needs a name of lower-case letters, digits and dashes, starting with a letter')
    else if (ids.has(item.id)) fail(`${at}.id`, `${item.id} is already used`)
    else ids.add(item.id)
    if (['tool', 'shape', 'text', 'sheet'].filter((key) => key in item).length !== 1) {
      fail(at, 'needs one of a tool (a picture), a shape, text and a sheet')
      continue
    }
    const element = 'tool' in item ? readGraphic(item, ratio, grid, at, tools, issues) : 'shape' in item ? readFlat(item, grid, at, issues) : 'sheet' in item ? readLying(item, sheets, grid, at, issues) : readText(item, grid, at, issues)
    if (element) elements.push(element)
  }
  const overrides = readOverrides(raw.overrides, ids, grid, issues)
  const layout = readLayout(raw.layout, elements, issues)
  const fold = readFold(raw.fold, RATIO_SIZES[ratio].height, issues)
  const drawn = new Map(elements.flatMap((element) => (element.kind === 'graphic' ? [[element.id, element.config.tool] as const] : [])))
  const idsOf = (wanted: ResolvedElement['kind']) => new Set(elements.flatMap(({ kind, id }) => (kind === wanted ? [id] : [])))
  const effects = readEffects(raw.effects, issues)
  const timeline = readTimeline(raw.timeline, ids, issues, !!fold, drawn, idsOf('text'), idsOf('shape'), effects)
  const paper = readPaper(raw.paper, issues)
  const finish = readSheetFinish(raw.finish, issues)
  const light = readLight(raw.light, issues)
  const wear = readWear(raw.wear, issues)
  const film = readFilm(raw.film, issues)
  const still = typeof raw.t === 'number' && raw.t >= 0 && raw.t < 1
  if (raw.t !== undefined && !still) issues.push({ level: 'warning', path: 't', message: 'must be a loop position from 0 to below 1; 0 is used' })
  if (raw.mono !== undefined && typeof raw.mono !== 'boolean') issues.push({ level: 'warning', path: 'mono', message: 'must be true or false; ignored' })
  const output = readOutput(raw.output, issues)
  const photos = readPhotos(raw.photos, issues)
  if (!palette || !isRatio(canvas) || issues.some((issue) => issue.level === 'error')) return { issues }
  return { canvas, palette, grid, elements, overrides, ...(layout ? { layout } : {}), timeline, effects, ...(paper ? { paper } : {}), ...(finish ? { finish } : {}), light, ...(wear ? { wear } : {}), ...(fold ? { fold } : {}), ...(film ? { film } : {}), ...(raw.mono === true ? { mono: true } : {}), t: still ? (raw.t as number) : 0, output, photos, issues }
}
