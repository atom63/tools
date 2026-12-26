import { uncaptioned } from '../tools/annotation'
import { loadFaces, type FaceName } from '../tools/layout/face'
import { loadPhrases } from '../tools/layout/phrases'
import { foldsOn, lyingBox, splitOf } from '../fold/fold'
import { FLAT_SHOWS, type Acrylic, type AcrylicPlate } from '../acrylic/acrylic'
import { isBlind, type Finish, type FinishPlate } from '../finish/finish'
import { missingIn, TypeDrawer, type TypeRun } from '../tools/layout/type/setter'
import { cutStanding, drawConstruct, type Standing } from '../tools/pieces/construct'
import { bendFilter } from '../tools/pieces/glass'
import { RATIO_SIZES, toolCanvas } from '../tools/ratios'
import { PHOTO_PRINT, printedOn } from '../tools/photo-print'
import { buildToolRequest, PALETTE_PARAMETER } from '../tools/request'
import type { ToolAssetLoader, ToolInputValues, ToolOutput, ToolRunRequest } from '../tools/types'
import { frameRect, type Rect } from './grid'
import { Letters, pageWithin, type LettersAt } from './letters'
import { inkMix } from './plates'
import { innerAt, innerTracks, lettersTarget, moveLayers, scrambles } from './motion'
import { findTrack } from '../tools/timeline'
import { shapeBody, shapeColors, shapeCore, shapeFrame } from '../shape/shape'
import type { Corners } from '../shape/warp'
import type { Align, ResolvedElement, ResolvedPage, ResolvedShape, TextColor } from './types'
import { setText } from './text'

type Graphic = Extract<ResolvedElement, { kind: 'graphic' }>

/** A picture element as its tool drew it. */
export interface Picture extends Pick<ToolOutput, 'svg' | 'width' | 'height'> {
  background: string
  /** Where its ink is, own canvas px, once measured (`inkBounds`); without it, the canvas inside the tool's margins. */
  ink: Rect
  /** `ink` is what the tool says, so nobody measures it. */
  exact?: true
  /** A sheet drawn open where nothing can fold it, however far it is folded. */
  open?: true
  /** Its ink is a filled rectangle: a sheet that lies on the page. */
  plain?: true
  /** What lies under it shows softened inside this path (own px). */
  backdrop?: ToolOutput['backdrop']
  /** Characters it was asked for and has no glyph of. */
  missing?: string[]
  /** It is lines drawn from where the other elements stand, and not its own drawing. */
  construct?: ToolOutput['construct']
}

export interface PageOutput {
  svg: string
  /** The page as the press inks it, for what is drawn in pixels: what is embossed blind is not on it, nor are pieces of acrylic and what lies in front of them. Else the same as `svg`. */
  print: string
  /** The finishes on the page, back to front, each with the plate that says where it goes. */
  finishes: FinishPlate[]
  /** The pieces of acrylic, back to front, each with its outline and what is printed on it. */
  acrylics: AcrylicPlate[]
  width: number
  height: number
  /** Every visible element, back to front, where the layout puts it: its frame and the box its ink takes; and its turn about the frame's centre. */
  placed: { id: string; frame: Rect; box: Rect; rotate: number }[]
  notices: Notice[]
}

/** What a person should look at in an element: characters its face lacks, words the frame cuts in two, px of text past its frame. */
export type Notice = { id: string; kind: 'missing' | 'cut'; text: string } | { id: string; kind: 'wider' | 'taller'; px: number }

function fmt(value: number) {
  return Number(value.toFixed(3)).toString()
}

/** The root tag ends at the first '>' outside a quoted attribute value. */
const ROOT = /^\s*<svg\b(?:[^>"']|"[^"]*"|'[^']*')*>/

/**
 * A tool's picture as an element: its ground taken out, and its ids under the element's own name, so two
 * elements of one tool never read each other's clips. Every tool draws its ground as one full-size rect
 * of the background colour (`verify:page` holds them to it).
 */
export function elementSvg(output: Pick<ToolOutput, 'svg' | 'width' | 'height'>, id: string, background: string): string {
  const open = ROOT.exec(output.svg)
  const close = output.svg.lastIndexOf('</svg>')
  const parts = output.svg.slice(open?.[0].length ?? 0, close).split(`<rect width="100%" height="100%" fill="${background}" />`)
  if (!open || close < 0 || parts.length !== 2) throw new Error(`${id}: the picture needs an <svg> root and exactly one ground, found ${parts.length - 1}`)
  const { width, height } = output
  const body = parts
    .join('')
    .replace(/\sid="/g, `$&${id}__`)
    .replace(/url\(#/g, `$&${id}__`)
    .replace(/href="#/g, `$&${id}__`)
  return `<svg x="0" y="0" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" overflow="hidden">${body}</svg>`
}

/** What the page says, the largest type first. */
const pageTexts = (page: ResolvedPage) =>
  visible(page)
    .flatMap((element) => (element.kind === 'text' ? [element.text] : []))
    .sort((a, b) => b.size - a.size)
    .map(({ text, size }) => ({ text, size }))

/**
 * The request an element is drawn from: its own, in the page's palette unless it keeps its own. At a loop position its
 * tracks have their say. A page split into plates has only its palette's inks, so every picture is drawn in those.
 */
export function elementRequest(page: ResolvedPage, element: Graphic, inputs: ToolInputValues, t?: number) {
  const { tool, ratio } = element.config
  const { separation } = page.output
  const ownPalette = element.ownPalette && !separation
  const now = t === undefined ? undefined : innerAt(page.timeline, { id: element.id, tool }, t)
  const parameters = { ...element.config.parameters, ...now?.parameters }
  // The palette also picks the glyph face of some tools, so a palette the tool offers is set by its id too.
  if (!ownPalette && tool.palettes.some((item) => item.id === page.palette.id)) parameters[PALETTE_PARAMETER] = page.palette.id
  const said = uncaptioned(tool, inputs)
  let set: typeof parameters = parameters
  if (tool.id === PHOTO_PRINT) {
    const framed = page.overrides[element.id]?.frame ?? element.frame
    const own = toolCanvas(tool, ratio)
    const { w, h } = framed ? frameRect(page.grid, framed) : { w: own.width, h: own.height }
    set = printedOn(parameters, page.paper?.kind, Math[element.fit === 'cover' ? 'max' : 'min'](w / own.width, h / own.height))
  }
  const { piece } = tool
  const words = piece?.words ? piece.words(said, set, pageTexts(page)) : said
  const request = buildToolRequest(tool, { seed: now?.seed ?? element.config.seed, seedBlend: now?.seedBlend, inputs: words, parameters: set, ratio, premap: !!separation })
  if (piece) {
    const { frame = element.frame, rotate = 0 } = page.overrides[element.id] ?? {}
    // In steps, so a drag does not draw it anew for every px.
    const { w, h } = frame && (piece.cut || piece.printed) ? frameRect(page.grid, frame) : { w: 0, h: 0 }
    const step = (value: number) => Math.max(4, Math.round(value / 4) * 4)
    request.place = { turn: Math.round(rotate), ...(w && h ? { w: step(w), h: step(h) } : {}) }
  }
  return ownPalette ? request : { ...request, palette: page.palette.roles }
}

const visible = (page: ResolvedPage) => page.elements.filter((element) => !page.overrides[element.id]?.hidden)

/** One side of a page: the back is drawn by itself, as it reads once the sheet is turned over top to bottom. A board has its metal and its film on the front. */
export const sideOf = (page: ResolvedPage, side: 'front' | 'back'): ResolvedPage => ({ ...page, finish: side === 'front' ? page.finish : undefined, elements: page.elements.filter((element) => (element.side ?? 'front') === side) })

/** A sheet as an element's picture, from its drawing on a clear ground (`href`): its ink is the sheet itself. */
export function lyingPicture(sheet: ResolvedPage, href: string, background: string): Picture {
  const { width, height } = RATIO_SIZES[sheet.canvas]
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${background}" /><image width="${width}" height="${height}" href="${href}" /></svg>`,
    width,
    height,
    background,
    ink: lyingBox(sheet),
    exact: true,
    plain: true,
  }
}

/** Loads what the page's visible elements draw with; `inputs` holds each picture element's input values. */
export async function preparePage(page: ResolvedPage, inputs: Record<string, ToolInputValues>, loadAsset: ToolAssetLoader) {
  for (const element of visible(page)) {
    if (element.kind !== 'graphic') continue
    const { tool } = element.config
    await tool.prepare?.(loadAsset)
    const request = elementRequest(page, element, inputs[element.id])
    await tool.prepareFor?.(request.parameters, loadAsset, request.inputs)
  }
  await prepareText(page, loadAsset)
}

/** Loads the faces and the line breaking of the page's text: all a page needs whose pictures are drawn elsewhere. */
export async function prepareText(page: ResolvedPage, loadAsset: ToolAssetLoader) {
  const faces = new Map<FaceName, string>()
  for (const element of visible(page)) if (element.kind === 'text') faces.set(element.text.face, (faces.get(element.text.face) ?? '') + element.text.text)
  // All at once: a Chinese face is a large file. Chinese lines break between words, which the phrases tell.
  if (faces.size) await Promise.all([...[...faces].map(([face, text]) => loadFaces([face], loadAsset, text)), loadPhrases()])
}

/** What a tool drew, as an element's picture; its ink is the tool's word or, until it is measured, the canvas inside the margins. */
export const pictureOf = ({ svg, width, height, ink, backdrop, construct, missing }: ToolOutput, { palette, canvas }: ToolRunRequest): Picture => ({
  svg,
  width,
  height,
  background: palette.background,
  ink: { ...(ink ?? canvas.content) },
  ...(ink ? { exact: true as const } : {}),
  ...(backdrop ? { backdrop } : {}),
  ...(missing ? { missing } : {}),
  ...(construct ? { construct } : {}),
})

/** Runs the tools of the page's visible pictures. Call `preparePage` first. */
export function drawPictures(page: ResolvedPage, inputs: Record<string, ToolInputValues>): Record<string, Picture> {
  const pictures: Record<string, Picture> = {}
  for (const element of visible(page)) {
    if (element.kind !== 'graphic') continue
    const request = elementRequest(page, element, inputs[element.id])
    pictures[element.id] = pictureOf(element.config.tool.run(request), request)
  }
  return pictures
}

/** A picture as it is at one moment of the loop. It stands where the still one does: its ink is not measured again. */
export type Frame = Omit<Picture, 'ink' | 'exact'>

/** What a tool drew for one moment, as a frame. */
export function frameOf(output: ToolOutput, request: ToolRunRequest): Frame {
  const { svg, width, height, background, backdrop, construct } = pictureOf(output, request)
  return { svg, width, height, background, ...(backdrop ? { backdrop } : {}), ...(construct ? { construct } : {}) }
}

/** The visible pictures that change inside, so that each moment has its own drawing of them. */
export const changingPictures = (page: ResolvedPage): Graphic[] => visible(page).filter((element): element is Graphic => element.kind === 'graphic' && innerTracks(page.timeline, element.id).length > 0)

/** Runs the tools of the changing pictures for a loop position. Call `preparePage` first. */
export function drawFrames(page: ResolvedPage, inputs: Record<string, ToolInputValues>, t: number): Record<string, Frame> {
  return Object.fromEntries(
    changingPictures(page).map((element) => {
      const request = elementRequest(page, element, inputs[element.id], t)
      return [element.id, frameOf(element.config.tool.run(request), request)]
    }),
  )
}

/** The pictures whose ink decides where they stand and has to be measured: those with a frame. */
export function framedPictures(page: ResolvedPage, pictures: Record<string, Picture>): Picture[] {
  return page.elements.filter((element) => pictures[element.id] && !pictures[element.id].exact && (page.overrides[element.id]?.frame ?? element.frame)).map(({ id }) => pictures[id])
}

/** Sum of the three channels' distances from the ground at which a pixel counts as ink. */
export const INK_FROM = 40

/** Where a picture drawn at its own size has ink, from its RGBA pixels: whatever is not the ground. Undefined when it is all ground. */
export function inkBounds(data: ArrayLike<number>, width: number, height: number, background: string): Rect | undefined {
  const [red, green, blue] = [1, 3, 5].map((i) => parseInt(background.slice(i, i + 2), 16))
  let [l, t, r, b] = [width, height, 0, 0]
  for (let i = 0; i < width * height; i += 1) {
    const at = i * 4
    if (Math.abs(data[at] - red) + Math.abs(data[at + 1] - green) + Math.abs(data[at + 2] - blue) < INK_FROM) continue
    const x = i % width
    const y = Math.floor(i / width)
    if (x < l) l = x
    if (x >= r) r = x + 1
    if (y < t) t = y
    b = y + 1
  }
  return r > l ? { x: l, y: t, w: r - l, h: b - t } : undefined
}

export const SHARE: Record<Align, number> = { start: 0, center: 0.5, end: 1 }

/** The page's columns and rows as lines, with their numbers: a review aid, never part of the picture. */
function guides(page: ResolvedPage): string {
  const { grid } = page
  const cells = Array.from({ length: grid.columns * grid.rows }, (_, i) => {
    const [column, row] = [(i % grid.columns) + 1, Math.floor(i / grid.columns) + 1]
    const { x, y, w, h } = frameRect(grid, { columns: [column, column], rows: [row, row] })
    return `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" />`
  })
  const label = (text: string, x: number, y: number) => `<text x="${fmt(x)}" y="${fmt(y)}">${text}</text>`
  const columns = Array.from({ length: grid.columns }, (_, i) => label(`C${i + 1}`, frameRect(grid, { columns: [i + 1, i + 1], rows: [1, 1] }).x, Math.max(20, grid.area.y - 12)))
  const rows = Array.from({ length: grid.rows }, (_, i) => label(`R${i + 1}`, Math.max(4, grid.area.x - 52), frameRect(grid, { columns: [1, 1], rows: [i + 1, i + 1] }).y + 22))
  return `<g data-guides="" fill="none" stroke="#ff2d6f" stroke-opacity="0.45" stroke-width="1.5">${cells.join('')}</g><g font-family="monospace" font-size="22" fill="#ff2d6f">${[...columns, ...rows].join('')}</g>`
}

/** An element placed on the page, back to front: what the editor draws live and `renderPage` writes out. */
export type Layer = {
  id: string
  frame: Rect
  /** The box its ink takes before turning. */
  box: Rect
  /** Degrees about the frame's centre. */
  rotate: number
  opacity: number
  /** Canvas px from where the layout puts it, and its size as a multiple, about the frame's centre: 0 and 1 at rest. */
  shift: { x: number; y: number }
  zoom: number
  /** Cut off at the frame. */
  clipped: boolean
  /** Cut in two at a fold: the part below `at` is drawn `gap` px lower. */
  split?: { at: number; gap: number }
  /** How its ink mixes with what is under it. */
  over?: 'multiply' | 'screen'
  finish?: Finish
} & (
  | { kind: 'graphic'; picture: Picture; x: number; y: number; scale: number }
  | { kind: 'shape'; shape: ResolvedShape; acrylic?: Acrylic; x: number; y: number; scale: { x: number; y: number }; /** Where its corners are pulled to; `shape` and `box` have it in them. */ corners?: Corners }
  | { kind: 'text'; runs: TypeRun[]; color: string; /** What text in front of it turns to on its letters. */ textOver?: TextColor; /** Its letters on their way in or out. */ letters?: LettersAt }
)

/** Places every visible element, at rest, whose picture is there. Pure; call `preparePage` (or `prepareText`) first. */
export function composePage(page: ResolvedPage, pictures: Record<string, Picture>): { layers: Layer[]; notices: Notice[] } {
  const size = RATIO_SIZES[page.canvas]
  const { roles } = page.palette
  const layers: Layer[] = []
  const notices: Notice[] = []
  const mixes = inkMix(roles)
  for (const element of visible(page)) {
    const { id, align, anchor } = element
    const { frame: moved, rotate = 0, opacity = 1 } = page.overrides[id] ?? {}
    const framed = moved ?? element.frame
    const whole: Rect = element.kind === 'graphic' ? { x: 0, y: 0, w: size.width, h: size.height } : element.kind === 'shape' ? shapeFrame(element.shape.box) : page.grid.area
    const frame = framed ? frameRect(page.grid, framed) : whole
    // What lies on a board is not printed on it, so no metal shines through; an overlay sheet and clear glass let it, and lines and charts are printed.
    const lies = element.kind === 'sheet' || (element.kind === 'graphic' && !!element.config.tool.piece && !element.config.tool.piece.sheet && !element.config.tool.piece.printed && !pictures[id]?.backdrop?.bend && !pictures[id]?.construct)
    const finish = element.finish ?? (lies && page.finish && page.finish.kind !== 'holo-film' ? ({ kind: 'white' } as const) : undefined)
    const extras = (box: Rect) => {
      const split = element.split && splitOf(foldsOn(page.fold, element.side, size.height), box)
      return { ...(split ? { split } : {}), ...(element.overprint ? { over: mixes } : {}), ...(finish ? { finish } : {}) }
    }
    if (element.kind === 'graphic' || element.kind === 'sheet') {
      const picture = pictures[id]
      if (!picture) continue
      if (picture.missing) notices.push({ id, kind: 'missing', text: picture.missing.join(' ') })
      // A sheet is as large as it lies now: while a hand folds it, its picture is still of a moment ago, and keeps to the same top edge.
      const ink = element.kind === 'sheet' && !picture.open ? lyingBox(element.sheet) : framed || picture.open ? picture.ink : { x: 0, y: 0, w: picture.width, h: picture.height }
      const from = element.kind === 'sheet' ? picture.ink : ink
      const covers = element.kind === 'graphic' && element.fit === 'cover'
      const scale = Math[covers ? 'max' : 'min'](frame.w / ink.w, frame.h / ink.h)
      const box = { x: frame.x + (frame.w - ink.w * scale) * SHARE[align], y: frame.y + (frame.h - ink.h * scale) * SHARE[anchor], w: ink.w * scale, h: ink.h * scale }
      layers.push({ kind: 'graphic', id, frame, box, ...extras(box), rotate, opacity, shift: { x: 0, y: 0 }, zoom: 1, clipped: covers, picture, x: box.x - from.x * scale, y: box.y - from.y * scale, scale })
      continue
    }
    if (element.kind === 'shape') {
      const { box: own } = element.shape
      // A line has no height, so its length alone says how large it is drawn.
      const fits = [own.w ? frame.w / own.w : 0, own.h ? frame.h / own.h : 0]
      const even = Math[element.fit === 'cover' ? 'max' : 'min'](...fits.filter(Boolean))
      const scale = !framed || !fits.some(Boolean) ? { x: 1, y: 1 } : element.fit === 'stretch' ? { x: fits[0] || 1, y: fits[1] || 1 } : { x: even, y: even }
      const [w, h] = [own.w * scale.x, own.h * scale.y]
      const box = framed ? { x: frame.x + (frame.w - w) * SHARE[align], y: frame.y + (frame.h - h) * SHARE[anchor], w, h } : own
      layers.push({ kind: 'shape', id, frame, box, ...extras(box), rotate, opacity, shift: { x: 0, y: 0 }, zoom: 1, clipped: element.fit === 'cover' && !!framed, shape: element.shape, ...(element.acrylic ? { acrylic: element.acrylic } : {}), x: box.x - own.x * scale.x, y: box.y - own.y * scale.y, scale })
      continue
    }
    const set = setText(element.text, frame, align, anchor)
    const missing = [...new Set(set.runs.flatMap(missingIn))]
    if (missing.length) notices.push({ id, kind: 'missing', text: missing.join(' ') })
    if (set.cut.length) notices.push({ id, kind: 'cut', text: set.cut.join(' ') })
    if (set.over.w > 0) notices.push({ id, kind: 'wider', px: Math.ceil(set.over.w) })
    if (set.over.h > 0) notices.push({ id, kind: 'taller', px: Math.ceil(set.over.h) })
    layers.push({ kind: 'text', id, frame, box: set.box, ...extras(set.box), rotate, opacity, shift: { x: 0, y: 0 }, zoom: 1, clipped: false, runs: set.runs, color: roles[element.text.color] ?? roles.ink, ...(element.text.textOver ? { textOver: element.text.textOver } : {}) })
  }
  return { layers, notices }
}

/** The two halves of the page an element cut at a fold is drawn in: above the line, and below it. */
export const splitClips = (at: number, { height }: { height: number }) => [
  { id: `fold-above-${fmt(at)}`, y: -height, h: at + height },
  { id: `fold-below-${fmt(at)}`, y: at, h: 2 * height },
]

/** A drawing in its two halves, where the element is cut at a fold. */
function cutAt(split: Layer['split'], size: { height: number }, body: string): string {
  if (!split) return body
  const [above, below] = splitClips(split.at, size)
  return `<g clip-path="url(#${above.id})">${body}</g><g transform="translate(0 ${fmt(split.gap)})"><g clip-path="url(#${below.id})">${body}</g></g>`
}

/** An element's SVG transform: turned and scaled about its frame's centre, then shifted. Empty at rest. */
export function layerTransform({ frame, rotate, shift, zoom }: Pick<Layer, 'frame' | 'rotate' | 'shift' | 'zoom'>): string {
  const [x, y] = [frame.x + frame.w / 2, frame.y + frame.h / 2]
  if (!shift.x && !shift.y && zoom === 1) return rotate ? `rotate(${fmt(rotate)} ${fmt(x)} ${fmt(y)})` : ''
  return `translate(${fmt(x + shift.x)} ${fmt(y + shift.y)})${rotate ? ` rotate(${fmt(rotate)})` : ''}${zoom === 1 ? '' : ` scale(${Number(zoom.toFixed(5))})`} translate(${fmt(-x)} ${fmt(-y)})`
}

/** What takes page px to the own px of an element's picture, wherever it stands: the way there, undone from its end. */
function undone({ frame, rotate, shift, zoom, x, y, scale }: Extract<Layer, { kind: 'graphic' }>): string {
  const [cx, cy] = [frame.x + frame.w / 2, frame.y + frame.h / 2]
  return `scale(${Number((1 / scale).toFixed(7))}) translate(${fmt(cx - x)} ${fmt(cy - y)}) scale(${Number((1 / zoom).toFixed(7))}) rotate(${fmt(-rotate)}) translate(${fmt(-cx - shift.x)} ${fmt(-cy - shift.y)})`
}

/**
 * The page with itself mirrored past each edge that a pane reaches, so glass at an edge throws in more of the picture and
 * not the bare ground beside the page. `reach` is how far past the pane it looks, page px.
 */
function mirrored(layer: Extract<Layer, { kind: 'graphic' }>, page: string, { width, height }: { width: number; height: number }, reach: number, id: string): string {
  const { x, y, w, h, turn } = standingOf(layer)
  const [c, s] = [Math.abs(Math.cos(turn)), Math.abs(Math.sin(turn))]
  const [across, down] = [(w * c + h * s) / 2 + reach, (w * s + h * c) / 2 + reach]
  const columns = [0, ...(x - across < 0 ? [-1] : []), ...(x + across > width ? [1] : [])]
  const rows = [0, ...(y - down < 0 ? [-1] : []), ...(y + down > height ? [1] : [])]
  const place = (i: number, size: number) => (i ? { from: i < 0 ? 0 : 2 * size, by: -1 } : { from: 0, by: 1 })
  const copies = rows.flatMap((j) => columns.map((i) => {
    const [a, b] = [place(i, width), place(j, height)]
    return `<g${i || j ? ` transform="translate(${a.from} ${b.from}) scale(${a.by} ${b.by})"` : ''} clip-path="url(#${id})">${page}</g>`
  }))
  return `<clipPath id="${id}"><rect width="${width}" height="${height}" /></clipPath>${copies.join('')}`
}

/** Type up to this size is there to be read, page px: construction lines stop at it. */
const SMALL_TYPE = 100

/** Where an element's box stands on the page: its middle, its size and its turn, as it is moved. What is cut at its frame ends there. */
function standingOf(layer: Layer): Standing {
  const { frame, box, clipped, rotate, shift, zoom } = layer
  const [left, top] = clipped ? [Math.max(box.x, frame.x), Math.max(box.y, frame.y)] : [box.x, box.y]
  const [right, foot] = clipped ? [Math.min(box.x + box.w, frame.x + frame.w), Math.min(box.y + box.h, frame.y + frame.h)] : [box.x + box.w, box.y + box.h]
  const [cx, cy] = [frame.x + frame.w / 2, frame.y + frame.h / 2]
  const turn = (rotate * Math.PI) / 180
  const [dx, dy] = [((left + right) / 2 - cx) * zoom, ((top + foot) / 2 - cy) * zoom]
  return { x: cx + shift.x + dx * Math.cos(turn) - dy * Math.sin(turn), y: cy + shift.y + dx * Math.sin(turn) + dy * Math.cos(turn), w: (right - left) * zoom, h: (foot - top) * zoom, turn, ...(layer.kind === 'text' && layer.runs.every(({ size }) => size * zoom <= SMALL_TYPE) ? { small: true } : {}) }
}

/** How much deeper the blur is where a translucent sheet stands off the page. */
const STANDS_OFF = 3

/** The steps of the tables that measure how far a colour is from the ground, and the distance that still counts as the ground. */
const APART_STEPS = 32
const APART_FROM = 0.02

/** How opaque a colour is by its distance, in even steps from none to the furthest: a pale colour shows well, and type on a coloured shape still stands out of it. */
const APART_SHOWS = [0, 0.35, 0.55, 0.7, 0.82, 0.92, 1]

/** Filter steps that turn a drawing into one colour, as opaque as it differs from the ground in all channels together. */
function apartFrom(ground: string, ink: string): string {
  const parts = (color: string) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16) / 255)
  const tables = parts(ground).map((own, i) => `<feFunc${'RGB'[i]} type="table" tableValues="${Array.from({ length: APART_STEPS + 1 }, (_, k) => fmt(Math.abs(k / APART_STEPS - own))).join(' ')}" />`)
  const color = parts(ink).map((value) => `0 0 0 0 ${fmt(value)}`)
  return `<feFlood flood-color="${ground}" result="ground" /><feMerge><feMergeNode in="ground" /><feMergeNode in="SourceGraphic" /></feMerge><feComponentTransfer>${tables.join('')}</feComponentTransfer><feColorMatrix values="${color.join(' ')} 0.35 0.35 0.35 0 ${-APART_FROM}" /><feComponentTransfer><feFuncA type="table" tableValues="${APART_SHOWS.join(' ')}" /></feComponentTransfer>`
}

/** Where a translucent element shows what is under it, softened. `under` is the id of the group that holds all of that. */
export function backdropSvg(layer: Layer, layers: Layer[], { palette, canvas }: Pick<ResolvedPage, 'palette' | 'canvas'>, under: string, frame?: Pick<Frame, 'backdrop'>): string {
  const backdrop = layer.kind === 'graphic' && (frame ?? layer.picture).backdrop
  if (layer.kind !== 'graphic' || !backdrop) return ''
  const { width, height } = RATIO_SIZES[canvas]
  const { d, blur, off, bend, through } = backdrop
  const lies = `${layerTransform(layer)} translate(${fmt(layer.x)} ${fmt(layer.y)}) scale(${Number(layer.scale.toFixed(5))})`.trim()
  const [clip, soft] = [`${under}__sheet`, `${under}__soft`]
  const deep = blur * layer.scale * layer.zoom
  // Overprinted ink mixes with the ground, so the ground has to be in the group that is blurred, and in the colours it is composited in.
  const inked = layers.slice(0, layers.indexOf(layer)).some((below) => below.over && below.opacity > 0)
  const region = `filterUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}"${inked && !backdrop.bend && !backdrop.through ? ' color-interpolation-filters="sRGB"' : ''}`
  const shown = layer.opacity < 1 ? ` opacity="${fmt(layer.opacity)}"` : ''
  const cut = `<clipPath id="${clip}"><path d="${d}" transform="${lies}" /></clipPath>`
  if (through) {
    const softened = deep > 0.05 ? `<feGaussianBlur stdDeviation="${fmt(deep)}" />` : ''
    return `<defs>${cut}<filter id="${soft}" ${region} color-interpolation-filters="sRGB">${apartFrom(palette.roles.background, through.ink)}${softened}</filter></defs><g clip-path="url(#${clip})"${shown}><rect width="${width}" height="${height}" fill="${through.ground}" /><use href="#${under}" filter="url(#${soft})" /></g>`
  }
  if (bend) {
    if (!(layer.zoom > 0 && layer.scale > 0)) return ''
    // The glass is turned with its ribs, so the page is thrown in the pane's own px: laid there turned back, and turned again with it.
    const back = undone(layer)
    return `<defs>${cut}${bendFilter(soft, bend, blur)}</defs><g clip-path="url(#${clip})"${shown}><g transform="${lies}"><g filter="url(#${soft})"><g transform="${back}">${mirrored(layer, `<rect width="${width}" height="${height}" fill="${palette.roles.background}" /><use href="#${under}" />`, { width, height }, (bend.by + 3 * blur) * layer.scale * layer.zoom, `${under}__page`)}</g></g></g></g>`
  }
  const ground = `<rect width="${width}" height="${height}" fill="${palette.roles.background}" />`
  const page = (filter: string) => (inked ? `<g${filter}>${ground}<use href="#${under}" /></g>` : `<use href="#${under}"${filter} />`)
  // Where the sheet stands off, the page is blurred once more, much deeper, and laid over through the sheet's own mask.
  const far = off && deep > 0.05 ? { mask: `${under}__off`, soft: `${under}__far` } : undefined
  const more = far && off ? `<filter id="${far.soft}" ${region}><feGaussianBlur stdDeviation="${fmt(deep * STANDS_OFF)}" /></filter><mask id="${far.mask}" maskUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}"><image x="${fmt(off.x)}" y="${fmt(off.y)}" width="${fmt(off.w)}" height="${fmt(off.h)}" preserveAspectRatio="none" transform="${lies}" href="${off.href}" /></mask>` : ''
  return `<defs>${cut}<filter id="${soft}" ${region}><feGaussianBlur stdDeviation="${fmt(deep)}" /></filter>${more}</defs><g clip-path="url(#${clip})"${shown}>${ground}${page(deep > 0.05 ? ` filter="url(#${soft})"` : '')}${far ? `<g mask="url(#${far.mask})">${page(` filter="url(#${far.soft})"`)}</g>` : ''}</g>`
}

/**
 * The lines of an element that draws them from the others: where each of those stands now, as it is moved and turned, so
 * the lines follow. They are cut at the element's own frame. Empty for any other element.
 */
export function constructSvg(layer: Layer, layers: Layer[], canvas: ResolvedPage['canvas'], frame?: Pick<Frame, 'construct'>): string {
  const settings = layer.kind === 'graphic' && (frame ?? layer.picture).construct
  if (!settings) return ''
  const others = layers.filter((other) => other !== layer && other.opacity > 0 && !(other.kind === 'graphic' && other.picture.construct))
  // One cut at a fold stands in two places. The lines are drawn from there, and are not cut themselves.
  const boxes = others.flatMap((other) => (other.split ? cutStanding(standingOf(other), other.split) : [standingOf(other)]))
  const { x, y, w, h } = layer.frame
  const clip = `${layer.id}__lines`
  const transform = layerTransform(layer)
  return `<clipPath id="${clip}"><rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h + (layer.split?.gap ?? 0))}"${transform ? ` transform="${transform}"` : ''} /></clipPath><g clip-path="url(#${clip})">${drawConstruct(boxes, RATIO_SIZES[canvas], settings)}</g>`
}

type ShapeLayer = Extract<Layer, { kind: 'shape' }>
type TextLayer = Extract<Layer, { kind: 'text' }>
/** What turns the text in front of it: a shape, or a text that names a colour. */
type TurningLayer = ShapeLayer | TextLayer

/** The colours that text on this page can turn to, each once. */
export const turnColors = (layers: Layer[], roles: ResolvedPage['palette']['roles']): string[] => [
  ...new Set(layers.flatMap((layer) => {
    const over = layer.kind === 'shape' ? layer.shape.textOver : layer.kind === 'text' ? layer.textOver : undefined
    return over ? [roles[over] ?? roles.ink] : []
  })),
]

/** A shape as it lies on the page, or another drawing (`body`) of it there. */
export function shapeSvg({ shape, x, y, scale }: ShapeLayer, roles: ResolvedPage['palette']['roles'], body = shapeBody(shape, roles)): string {
  const still = !x && !y && scale.x === 1 && scale.y === 1
  return still ? body : `<g transform="translate(${fmt(x)} ${fmt(y)}) scale(${Number(scale.x.toFixed(5))} ${Number(scale.y.toFixed(5))})">${body}</g>`
}

/** A shape as a drawing without pixels has it: a piece of acrylic is only translucent there. */
export const flatShape = (layer: ShapeLayer, roles: ResolvedPage['palette']['roles']) => (layer.acrylic ? `<g opacity="${FLAT_SHOWS}">${shapeSvg(layer, roles)}</g>` : shapeSvg(layer, roles))

/** The upright box round an element as it is moved, turned and cut at a fold. */
function reach({ frame, box, rotate, shift, zoom, split }: Layer): Rect {
  const [cx, cy] = [frame.x + frame.w / 2, frame.y + frame.h / 2]
  const turn = (rotate * Math.PI) / 180
  const corners = [box.x - cx, box.x + box.w - cx].flatMap((x) => [box.y - cy, box.y + box.h - cy].map((y) => [cx + shift.x + zoom * (x * Math.cos(turn) - y * Math.sin(turn)), cy + shift.y + zoom * (x * Math.sin(turn) + y * Math.cos(turn))]))
  const [xs, ys] = [corners.map(([x]) => x), corners.map(([, y]) => y)]
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) + (split?.gap ?? 0) }
}

const meet = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

export interface TextTurns {
  /** The areas the turned copies show in: one `<mask>` for each shape and each number of shapes over it. */
  masks: string
  /**
   * By text element: the mask its own colour shows through, then the colours it is drawn in again with the mask of
   * each copy, back to front.
   */
  over: Record<string, { own: string; turns: { color: string; mask: string }[] }>
}

/** Canvas px the text's own colour reaches past a shape's edge, under its copy, so the ground never shows between the two. */
const UNDER = 1.5

/**
 * Where text turns colour on a shape or a text behind it, for elements as they stand at one moment: the text is drawn
 * again in the other colour and shown only inside the shape, less what later shapes behind the text cover of it. Its
 * own colour goes from there, or it would show as a rim round every letter.
 * `clip` names an element's clip path; `written` draws a text's letters as they are now, in one colour, and `copy`
 * keeps the ids in that drawing apart from those of its other copies.
 */
export function textTurns(layers: Layer[], { palette, canvas }: Pick<ResolvedPage, 'palette' | 'canvas'>, clip: (id: string) => string, written: (layer: TextLayer, color: string, copy: string) => string): TextTurns {
  const { roles } = palette
  const { width, height } = RATIO_SIZES[canvas]
  const shapes: { layer: TurningLayer; reach: Rect; color?: string }[] = []
  const masks = new Map<string, string>()
  const over: TextTurns['over'] = {}
  const area = (layer: TurningLayer, body: string) => {
    const transform = layerTransform(layer)
    return cutAt(layer.split, { height }, `<g${transform ? ` transform="${transform}"` : ''}${layer.clipped ? ` clip-path="url(#${clip(layer.id)})"` : ''}${layer.opacity < 1 ? ` opacity="${fmt(layer.opacity)}"` : ''}>${layer.kind === 'shape' ? shapeSvg(layer, roles, body) : body}</g>`)
  }
  const flat = (layer: TurningLayer, color: string) => area(layer, layer.kind === 'shape' ? shapeBody(layer.shape, roles, color) : written(layer, color, `__area${color.slice(1)}`))
  const mask = (id: string, body: string) => `<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}">${body}</mask>`
  /** Where text over all of these keeps its colour. A shape that is only half there turns it only half, so the text stays under it. */
  const keeps = () =>
    shapes.map(({ layer, color }) => {
      if (!color || layer.opacity < 1) return flat(layer, '#fff')
      if (layer.kind === 'shape') return area(layer, shapeCore(layer.shape, UNDER / Math.max(1e-3, Math.min(layer.scale.x, layer.scale.y) * layer.zoom)))
      // Outlined letters are too thin to draw in.
      const [{ size, outline } = { size: 1, outline: true }] = layer.runs
      return outline ? '' : area(layer, `<g stroke="#fff" stroke-width="${fmt((2 * UNDER * 1000) / size / Math.max(1e-3, layer.zoom))}" stroke-linejoin="round">${written(layer, '#000', '__core')}</g>`)
    })
  const turn = (layer: TextLayer) => {
    // Letters on their way may be anywhere.
    const own = layer.letters ? { x: 0, y: 0, w: width, h: height } : reach(layer)
    const turns = shapes.flatMap(({ layer: shape, reach: at, color }, index) => {
      if (!color || !shape.opacity || !meet(own, at)) return []
      const id = `${shape.id}__over${shapes.length}`
      if (!masks.has(id)) {
        const later = shapes.slice(index + 1).filter((item) => meet(at, item.reach))
        masks.set(id, mask(id, flat(shape, '#fff') + later.map((item) => flat(item.layer, '#000')).join('')))
      }
      return [{ color, mask: id }]
    })
    if (!turns.length) return
    const kept = `${shapes.at(-1)!.layer.id}__own`
    if (!masks.has(kept)) masks.set(kept, mask(kept, `<rect width="100%" height="100%" fill="#fff" />${keeps().join('')}`))
    over[layer.id] = { own: kept, turns }
  }
  for (const layer of layers) {
    if (layer.kind === 'shape') {
      const { textOver } = layer.shape
      const wide = Math.max(0, ...layer.shape.parts.map(({ stroke, width }) => (stroke ? width : 0))) * Math.max(layer.scale.x, layer.scale.y) * layer.zoom
      const { x, y, w, h } = reach(layer)
      shapes.push({ layer, reach: { x: x - wide, y: y - wide, w: w + 2 * wide, h: h + 2 * wide }, color: textOver && (roles[textOver] ?? roles.ink) })
    }
    if (layer.kind !== 'text') continue
    if (shapes.some(({ color }) => color)) turn(layer)
    // It turns the text in front of it, not itself.
    if (layer.textOver) shapes.push({ layer, reach: layer.letters ? { x: 0, y: 0, w: width, h: height } : reach(layer), color: roles[layer.textOver] ?? roles.ink })
  }
  return { masks: [...masks.values()].join(''), over }
}

/** The colours of a plate's three channels: one drawing holds the plates of three finishes. */
const CHANNELS = ['#f00', '#0f0', '#00f']

/**
 * The plates of the page's finishes for elements as they stand at one moment. Elements with the same finish share a
 * plate, and what lies in front of a finish takes its place out of it. `drawn` writes an element in one flat colour.
 */
function finishPlates(layers: Layer[], { canvas }: Pick<ResolvedPage, 'canvas'>, defs: string, drawn: (layer: Layer, index: number, color: string) => string): FinishPlate[] {
  const { width, height } = RATIO_SIZES[canvas]
  const groups = new Map<string, { finish: Finish; layers: Set<Layer>; from: number }>()
  layers.forEach((layer, from) => {
    const { finish } = layer
    if (!finish) return
    // A lens has its middle on what it covers, so every element has its own.
    const key = JSON.stringify(finish) + (finish.pattern === 'lens' ? layer.id : '')
    const group = groups.get(key)
    if (group) group.layers.add(layer)
    else groups.set(key, { finish, layers: new Set([layer]), from })
  })
  const all = [...groups.values()]
  // White ink lies under all the print, and what is on an embossed place is embossed with it: nothing in front takes
  // their place, so each has a drawing of its own.
  const deep = ({ finish }: { finish: Finish }) => finish.kind === 'white' || isBlind(finish)
  const over = all.filter((group) => !deep(group))
  const sets = [...all.filter(deep).map((group) => [group]), ...over.flatMap((_, first) => (first % CHANNELS.length ? [] : [over.slice(first, first + CHANNELS.length)]))]
  const plates = sets.flatMap((shared) => {
    const body = layers.map((layer, index) => {
      if (index < shared[0].from) return ''
      const channel = shared.findIndex((group) => group.layers.has(layer))
      // Nothing is printed where it is embossed blind, so that hides nothing, and an overprint lets the finish through.
      return channel < 0 && (deep(shared[0]) || isBlind(layer.finish) || layer.over) ? '' : drawn(layer, index, CHANNELS[channel] ?? '#000')
    })
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs>${defs}</defs><rect width="100%" height="100%" fill="#000" />${body.join('')}</svg>`
    return shared.map(({ finish, layers, from }, channel) => {
      const boxes = [...layers].map(reach)
      const [x, y] = [Math.min(...boxes.map((box) => box.x)), Math.min(...boxes.map((box) => box.y))]
      return { from, plate: { finish, svg, channel: channel as FinishPlate['channel'], box: { x, y, w: Math.max(...boxes.map((box) => box.x + box.w)) - x, h: Math.max(...boxes.map((box) => box.y + box.h)) - y } } }
    })
  })
  // They are put on in the order the elements lie.
  return plates.sort((a, b) => a.from - b.from).map(({ plate }) => plate)
}

/** An element's picture in one flat colour: wherever it has ink. */
const flatFilter = (color: string, { width, height }: { width: number; height: number }) => {
  const channels = [1, 2, 3].map((at) => `0 0 0 0 ${color[at] === 'f' ? 1 : 0}`)
  return `<filter id="flat-${color.slice(1)}" filterUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}" color-interpolation-filters="sRGB"><feColorMatrix values="${channels.join(' ')} 0 0 0 1 0" /></filter>`
}

/**
 * The page ready to be drawn at any moment of its timeline: elements are placed and written once, and a frame
 * only moves them, with the drawings of that moment (`frames`) in place of the pictures that change inside. Pure:
 * the same page, pictures and moment give the same bytes. Call `preparePage` first.
 */
export function pageDrawer(page: ResolvedPage, pictures: Record<string, Picture>, options: { guides?: boolean } = {}): (t?: number, frames?: Record<string, Frame>) => PageOutput {
  const size = RATIO_SIZES[page.canvas]
  const type = new TypeDrawer()
  const { layers, notices } = composePage(page, pictures)
  const drawn = (layer: Extract<Layer, { kind: 'graphic' }>, picture: Frame) => `<g transform="translate(${fmt(layer.x)} ${fmt(layer.y)}) scale(${Number(layer.scale.toFixed(5))})">${elementSvg(picture, layer.id, picture.background)}</g>`
  const bodies = layers.map((layer) =>
    layer.kind === 'graphic'
      ? drawn(layer, layer.picture)
      : layer.kind === 'shape'
        ? flatShape(layer, page.palette.roles)
        : layer.runs.map((run) => type.draw(run, layer.color)).join(''),
  )
  // Only a text whose letters move is taken apart.
  const apart = new Map(layers.flatMap((layer) => (layer.kind === 'text' && findTrack(page.timeline, lettersTarget(layer.id)) ? [[layer.id, new Letters(layer.runs, type, size, scrambles(page.timeline, layer.id))] as const] : [])))
  const lettered = (layer: Layer, color?: string, copy = '') => (layer.kind === 'text' && layer.letters ? apart.get(layer.id)?.draw(layer.letters, color ?? layer.color, `${layer.id}${copy}`, pageWithin(size, layer)) : undefined)
  // Written once for each colour a text can turn to.
  const colors = turnColors(layers, page.palette.roles)
  const copies = new Map(layers.flatMap((layer) => (layer.kind === 'text' ? colors.map((color) => [`${layer.id} ${color}`, layer.runs.map((run) => type.draw(run, color)).join('')] as const) : [])))
  const clips = layers.flatMap(({ id, frame, clipped }) => (clipped ? [`<clipPath id="${id}__frame"><rect x="${fmt(frame.x)}" y="${fmt(frame.y)}" width="${fmt(frame.w)}" height="${fmt(frame.h)}" /></clipPath>`] : []))
  const cuts = [...new Set(layers.flatMap(({ split }) => (split ? [split.at] : [])))].map((at) => splitClips(at, size).map(({ id, y, h }) => `<clipPath id="${id}"><rect x="${-size.width}" y="${fmt(y)}" width="${3 * size.width}" height="${fmt(h)}" /></clipPath>`).join(''))
  const defs = `${type.defsSvg()}${clips.join('')}${cuts.join('')}`
  const root = `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}" viewBox="0 0 ${size.width} ${size.height}">
<defs>${defs}</defs>`
  const head = `${root}
<rect width="100%" height="100%" fill="${page.palette.roles.background}" />`
  /** Where the pieces of acrylic are in the list: from the first on, nothing is printed on the page itself. */
  const pieces = layers.flatMap((layer, index) => (layer.kind === 'shape' && layer.acrylic ? [index] : []))
  const finished = layers.some(({ finish }) => finish)
  const blind = new Set(layers.flatMap(({ id, finish }) => (isBlind(finish) ? [id] : [])))
  const flats = finished ? ['#000', ...CHANNELS].map((color) => flatFilter(color, size)).join('') : ''
  return (t = page.t, frames = {}) => {
    const moved = moveLayers(layers, page.timeline, t)
    /** An element's drawing where it stands. */
    const stand = ({ id, opacity, clipped, split, ...layer }: Layer, body: string) => {
      const transform = layerTransform(layer)
      return cutAt(split, size, `<g data-element="${id}"${transform ? ` transform="${transform}"` : ''}${clipped ? ` clip-path="url(#${id}__frame)"` : ''}${opacity < 1 ? ` opacity="${fmt(opacity)}"` : ''}>${body}</g>`)
    }
    /** Every element as it is written where text turns colour so. */
    const writeAll = (turns: TextTurns) => moved.map((layer, index) => {
      const written = writeOne(turns, layer, index)
      // The mix is on the outermost group: inside a cut or a mask there would be nothing to mix with.
      return layer.over ? `<g style="mix-blend-mode:${layer.over}">${written}</g>` : written
    })
    const writeOne = ({ over }: TextTurns, layer: Layer, index: number) => {
      const { id, opacity, split } = layer
      const lines = constructSvg(layer, moved, page.canvas, frames[id])
      if (lines) return `<g data-element="${id}"${opacity < 1 ? ` opacity="${fmt(opacity)}"` : ''}>${lines}</g>`
      const transform = layerTransform(layer)
      const turned = over[id]
      const placed = (body: string) => cutAt(split, size, transform ? `<g transform="${transform}">${body}</g>` : body)
      // The copies are cut where the shapes are, so the masks stay outside what moves the text or cuts it at a fold.
      if (turned) {
        const through = (mask: string, body: string) => `<g mask="url(#${mask})">${placed(body)}</g>`
        return `<g data-element="${id}"${opacity < 1 ? ` opacity="${fmt(opacity)}"` : ''}>${through(turned.own, lettered(layer) ?? bodies[index])}${turned.turns.map(({ color, mask }, copy) => through(mask, lettered(layer, color, `__copy${copy}`) ?? copies.get(`${id} ${color}`)!)).join('')}</g>`
      }
      return stand(layer, layer.kind === 'graphic' && frames[id] ? drawn(layer, frames[id]) : layer.kind === 'shape' && layer.corners ? flatShape(layer, page.palette.roles) : (lettered(layer) ?? bodies[index]))
    }
    // Under a translucent sheet, all that lies there is one group, so it can be drawn once more through the sheet.
    const body = (written: string[], without?: Set<string>) => written.reduce((below, element, index) => {
      if (without?.has(moved[index].id)) return below
      const under = `${moved[index].id}__under`
      const through = backdropSvg(moved[index], moved, page, under, frames[moved[index].id])
      if (through) return `<g id="${under}">${below}</g>\n${cutAt(moved[index].split, size, through)}\n${element}`
      return below ? `${below}\n${element}` : element
    }, '')
    /** The page, but for the elements in `without`: they turn no text either. `on` is another ground. */
    const write = (without?: Set<string>, on = head) => {
      const turns = textTurns(without ? moved.filter(({ id }) => !without.has(id)) : moved, page, (id) => `${id}__frame`, (layer, color, copy) => lettered(layer, color, copy) ?? layer.runs.map((run) => type.draw(run, color)).join(''))
      return `${on}${turns.masks ? `\n<defs>${turns.masks}</defs>` : ''}
${body(writeAll(turns), without)}${options.guides ? `\n${guides(page)}` : ''}
</svg>`
    }
    const svg = write()
    const finishes = finished
      ? finishPlates(moved.slice(0, pieces[0]), page, defs + flats, (layer, index, color) => {
          if (layer.kind === 'text') return stand(layer, lettered(layer, color, `__plate${color.slice(1)}`) ?? layer.runs.map((run) => type.draw(run, color)).join(''))
          if (layer.kind === 'shape') return stand(layer, shapeSvg(layer, page.palette.roles, shapeBody(layer.shape, page.palette.roles, color)))
          // A sheet's drawing is a large PNG, and its outline is all a plate needs.
          if (layer.picture.plain) return stand(layer, `<rect x="${fmt(layer.box.x)}" y="${fmt(layer.box.y)}" width="${fmt(layer.box.w)}" height="${fmt(layer.box.h)}" fill="${color}" />`)
          const frame = frames[layer.id] ?? layer.picture
          const lines = constructSvg(layer, moved, page.canvas, frame)
          if (lines) return `<g filter="url(#flat-${color.slice(1)})"><g${layer.opacity < 1 ? ` opacity="${fmt(layer.opacity)}"` : ''}>${lines}</g></g>`
          const { backdrop } = frame
          // A translucent sheet draws what is under it anew, so nothing under it keeps its finish.
          const sheet = backdrop ? stand(layer, `<path d="${backdrop.d}" transform="translate(${fmt(layer.x)} ${fmt(layer.y)}) scale(${Number(layer.scale.toFixed(5))})" fill="${color}" />`) : ''
          return `${sheet}<g filter="url(#flat-${color.slice(1)})">${stand(layer, frames[layer.id] ? drawn(layer, frame) : bodies[index])}</g>`
        })
      : []
    const acrylics = pieces.flatMap((at, index): AcrylicPlate[] => {
      const layer = moved[at]
      if (layer.kind !== 'shape' || !layer.acrylic) return []
      const next = pieces[index + 1] ?? moved.length
      const outline = `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}" viewBox="0 0 ${size.width} ${size.height}"><defs>${clips.join('')}${cuts.join('')}</defs><rect width="100%" height="100%" fill="#000" />${stand(layer, shapeSvg(layer, page.palette.roles, shapeBody(layer.shape, page.palette.roles, '#f00')))}</svg>`
      const over = next > at + 1 ? write(new Set(moved.flatMap(({ id }, index) => (index > at && index < next ? [] : [id]))), root) : undefined
      const { box, frame, shift, zoom, rotate } = layer
      const turn = (rotate * Math.PI) / 180
      // It turns and grows about its frame's middle, wherever in the frame it stands.
      const [x, y] = [(box.x + box.w / 2 - frame.x - frame.w / 2) * zoom, (box.y + box.h / 2 - frame.y - frame.h / 2) * zoom]
      const middle = { x: frame.x + frame.w / 2 + shift.x + x * Math.cos(turn) - y * Math.sin(turn), y: frame.y + frame.h / 2 + shift.y + x * Math.sin(turn) + y * Math.cos(turn) }
      const [color] = shapeColors(layer.shape.parts)
      return [{ acrylic: layer.acrylic, colour: color[0] === '#' ? color : (page.palette.roles[color as TextColor] ?? page.palette.roles.ink), outline, ...(over ? { over } : {}), box: { x: middle.x - box.w / 2, y: middle.y - box.h / 2, w: box.w, h: box.h }, turn, zoom }]
    })
    const apartFromPage = new Set([...blind, ...moved.slice(pieces[0] ?? moved.length).map(({ id }) => id)])
    return { svg, print: apartFromPage.size ? write(apartFromPage) : svg, finishes, acrylics, ...size, placed: moved.map(({ id, frame, box, rotate }) => ({ id, frame, box, rotate })), notices }
  }
}

/** Draws the page as one SVG, at the moment its `t` names. */
export function renderPage(page: ResolvedPage, pictures: Record<string, Picture>, options: { guides?: boolean; frames?: Record<string, Frame> } = {}): PageOutput {
  return pageDrawer(page, pictures, options)(page.t, options.frames)
}
