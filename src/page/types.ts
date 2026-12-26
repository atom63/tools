import type { SeparationConfig } from '../separation/settings'
import type { ConfigIssue, ConfigOutput, ImageRef, ResolvedConfig } from '../config/types'
import type { EffectId, EffectValues } from '../effects/effects'
import type { FoldValues } from '../fold/fold'
import type { Acrylic } from '../acrylic/acrylic'
import type { Finish, SheetFinish } from '../finish/finish'
import type { PaperValues } from '../paper/paper'
import type { FilmValues, WearValues } from '../surface/surface'
import type { ParameterValue } from '../engine/parameterSchema'
import type { FaceName } from '../tools/layout/face'
import type { RatioId } from '../tools/ratios'
import type { LetterStyle } from '../motion/letters'
import type { Ease, Timeline } from '../tools/timeline'
import type { ToolPalettePreset } from '../tools/types'
import type { PageGrid, Rect } from './grid'

/**
 * A page file (`*.axis.json` with `format: "axis/2"`): elements placed on one canvas in one palette.
 * An element is a picture a tool draws, a flat shape, or a piece of text. The list runs from back to front.
 */
export interface AxisPage {
  format: 'axis/2'
  /** Default 4:5. */
  canvas?: RatioId
  /** A palette id of any tool; every element is drawn in it. Default `studio-white`. */
  palette?: string
  /** The columns and rows the frames are measured in. */
  grid?: PageGridSettings
  elements: (GraphicElement | ShapeElement | TextElement | SheetElement)[]
  /** Sheets of paper that lie on the page, by name; a `sheet` element puts one down, and one sheet can lie there twice. */
  sheets?: Record<string, SheetPage>
  /**
   * What was set by hand, by element id. Kept apart from the elements, so that a generated layout can be
   * run again without losing it.
   */
  overrides?: Record<string, Override>
  /** What the layout was generated from. The elements hold the result, so a page is drawn without it. */
  layout?: PageLayout
  /** What moves, as a loop. The layout is where everything rests. */
  timeline?: PageTimeline
  /**
   * Effects over the finished page. One that is named is on; numbers it leaves out have their defaults, and the
   * order is always ripple, chromatic, halftone, grain. They are pixels: an SVG is written without them.
   */
  effects?: Partial<Record<EffectId, Record<string, number>>>
  /** The sheet the page is printed on, over the effects. */
  paper?: Pick<PaperValues, 'kind'> & Partial<PaperValues>
  /** A finish of the whole sheet: a metallic or holographic board the page is printed on, or a holographic film over the print. */
  finish?: Pick<SheetFinish, 'kind'> & Partial<SheetFinish>
  /** Where the light on the finishes stands, -1 to 1 across the sheet. Default 0. */
  light?: number
  /** What handling did to the sheet: grime, rubbed ink, scratches. `{}` is on; it comes after the paper. */
  wear?: Partial<WearValues>
  /**
   * The page as a thin sheet, pleated: the page is the sheet lying open, and what a pleat hides shows through it.
   * It comes after the paper and its wear, and like the effects it is pixels.
   */
  fold?: Pick<FoldValues, 'lines'> & Partial<FoldValues>
  /** A clear plastic film over the whole page, drawn last. The page under it keeps its size. */
  film?: Pick<FilmValues, 'kind'> & Partial<FilmValues>
  /** Folded, it is black on white: the colours of its paper, its dirt and its ink are left out. */
  mono?: boolean
  /** The loop position a still shows, 0 to below 1. Default 0. */
  t?: number
  output?: { png?: { scale: 1 | 2 | 4 } | false; svg?: boolean; video?: { format: 'mp4' } | null; separation?: SeparationConfig | null }
  /** Photos the file carries, as data URLs by the name a `{ "file" }` gives them. One that is not here is a file beside the page. */
  photos?: Record<string, string>
}

/**
 * A sheet of its own: a page with its own words, paper, wear and folds. Elements with `"side": "back"` are printed on
 * its other side, placed on that side as it reads once the sheet is turned over top to bottom.
 */
export type SheetPage = Pick<AxisPage, (typeof SHEET_FIELDS)[number]>
export const SHEET_FIELDS = ['canvas', 'palette', 'grid', 'elements', 'overrides', 'paper', 'finish', 'light', 'wear', 'fold', 'mono'] as const

/** One loop. Everything on it moves along one curve. */
export interface PageTimeline {
  seconds: number
  fps: number
  ease?: Ease
  tracks: PageTrack[]
}

export interface PageTrack {
  /**
   * `<element id>.position`, `.scale`, `.rotate` or `.opacity`; inside a picture `<element id>.seed` or
   * `<element id>.parameters.<parameter id>`, a number of its tool; `<text id>.letters`, how much of a text has come
   * in, piece by piece, 0 none to 1 all; `<shape id>.corners` pulls a shape by the corners of its box; `fold.amount`
   * opens and closes the page and `light.sweep` moves the light over its finishes.
   */
  target: string
  /**
   * `t` is the place in the loop, 0 to below 1; a position is `[x, y]` canvas px from where the layout puts the element.
   * Corners are four such pairs, clockwise from the top left, in widths and heights of the shape's box.
   */
  keys: { t: number; value: number | [number, number] | [number, number][] }[]
  /** Keeps its keys and moves nothing. */
  muted?: boolean
  /** On a `.letters` track: how the text comes, where the value goes up, and how it leaves, where it goes down. */
  in?: Partial<LetterStyle>
  out?: Partial<LetterStyle>
}

export const LAYOUT_TEXTS = ['title', 'subtitle', 'meta', 'body'] as const
export type LayoutText = (typeof LAYOUT_TEXTS)[number]
export const LAYOUT_STYLES = ['plain', 'dense'] as const
export type LayoutStyle = (typeof LAYOUT_STYLES)[number]
export const LAYOUT_LOOKS = ['glass', 'tiles', 'lines'] as const
export type LayoutLook = (typeof LAYOUT_LOOKS)[number]

/** The words and the picture the layout engine sets, which arrangement it is at, and the elements it made. */
export interface PageLayout extends Partial<Record<LayoutText, string>> {
  /** The picture element that is placed with the words; absent = the words alone. */
  picture?: string
  /** `dense` sets the words in many groups round one structure; absent = dense where the page has a Data Chart. */
  style?: LayoutStyle
  /** What is laid over the arrangement: a pane of ribbed glass, the picture as tiles, or construction lines. */
  look?: LayoutLook
  /** For a dense page without a Data Chart: the rows of the one it gets, as they are typed there. */
  rows?: string
  /** Counted from 1, over the arrangements that fit. */
  pick?: number
  /** Which of the words each generated text element carries, by element id, or that it is a generated shape. The next run replaces these. */
  made?: Record<string, MadePart>
}

/** What a generated element carries; `rows` is a Data Chart that a dense page gave its colours, and that stays; `look` is what `look` laid over the page. */
export type MadePart = LayoutText | 'shape' | 'rows' | 'look'

/** Lengths in canvas px. The margin is one number for all four sides. */
export interface PageGridSettings {
  columns?: number
  /** Absent = as many as make a row about as tall as a column is wide. */
  rows?: number
  margin?: number
  /** Between two columns, and between two rows. */
  gutter?: number
  /** How far what runs off the page should pass its edges, for the cut; a guide, which places nothing. */
  bleed?: number
}

/**
 * The box an element stands in: the grid columns and rows it takes, first and last, counted from 1; or, to
 * leave the grid (a bleed, an overlap), a box in canvas px.
 */
export type Frame = { columns: [number, number]; rows: [number, number] } | { x: number; y: number; w: number; h: number }

/** Where an element that does not fill its frame stands in it. */
interface InFrame {
  frame?: Frame
  /** Along the line: left, centre, right (top to bottom, for vertical text). */
  align?: Align
  /** Across the lines: top, middle, bottom (right to left, for vertical text). */
  anchor?: Align
  /** What the printer does to it after the ink: foil, varnish, embossing. Pixels: an SVG shows its ink. */
  finish?: Pick<Finish, 'kind'> & Partial<Finish>
  /** Cut along the fold that crosses it, its lower part printed below the pleat: its halves meet when the page closes. */
  split?: boolean
  /** Printed over what is there with ink that lets it through, so two colours make a third. On a dark ground the two add as light. */
  overprint?: boolean
  /** Printed on the back of the sheet, which shows through the paper. */
  side?: 'back'
}

/** A tool's picture on a clear ground: the fields of an `axis/1` file, without its timeline and output. */
export interface GraphicElement extends InFrame {
  id: string
  tool: string
  preset?: string
  seed?: number
  inputs?: Record<string, string | ImageRef>
  /** A `palette.preset` written here keeps the element in its own palette. */
  parameters?: Record<string, ParameterValue>
  /**
   * How the picture's ink meets its frame: whole inside it, or filling it with the rest cut off. Without a
   * frame the picture's canvas lies on the page, margins included, as a ground does.
   */
  fit?: Fit
  /** The element's own ratio; absent = the page's when the tool offers it, else the tool's default. */
  canvas?: RatioId
}

/** A sheet of paper lying on the page, as folded as it is; the page's own paper stops at its edge. */
export interface SheetElement extends InFrame {
  id: string
  /** Its name in the page's `sheets`. */
  sheet: string
  /** Turned over, top to bottom: its back lies up. */
  flip?: boolean
}

/**
 * Text set in a frame, as in layout software: its lines wrap at the frame's width (its columns at the height,
 * for vertical text), and a line break in `text` starts a new line. Without a frame it has the type area.
 */
export interface TextElement extends InFrame {
  id: string
  text: string
  face?: FaceName
  /** Em size, canvas px. */
  size?: number
  color?: TextColor
  /** The colour that text in front of this text takes where the two overlap, as on a shape. Absent = it keeps its own. */
  textOver?: TextColor
  /** Line step as a multiple of the size. */
  leading?: number
  /** Extra space between characters, thousandths of an em. */
  tracking?: number
  vertical?: boolean
  /** The letters' outlines alone. */
  outline?: boolean
}

/** A flat shape: paths in the palette's colours. Without a frame it stands where its paths are, in canvas px. */
export interface ShapeElement extends InFrame {
  id: string
  /** Back to front. */
  shape: ShapePart[]
  /**
   * The colour that text in front of the shape takes where it lies on it, cut at the shape's edge. A shape between
   * the two hides it there. Absent = the text keeps its own.
   */
  textOver?: TextColor
  /** How the box of its paths meets its frame: whole inside it, filling it with the rest cut off, or drawn out to it. */
  fit?: ShapeFit
  /**
   * The shape is a piece of acrylic over the finished page: what is behind it shows through, what is in front of it is
   * printed on it. Its first colour is the acrylic's. Pixels: an SVG shows the shape translucent.
   */
  acrylic?: Pick<Acrylic, 'kind'> & Partial<Acrylic>
}

/** A colour of the palette, or `#rrggbb` where the shape has its own. */
export type ShapeColor = TextColor | `#${string}`

export interface ShapePart {
  /** SVG path data, canvas px. */
  d: string
  /** Default `ink`, or none when there is a stroke. */
  fill?: ShapeColor
  stroke?: ShapeColor
  /** Of the stroke, canvas px. Default 12. */
  width?: number
  /** Round ends and corners of the stroke. */
  round?: boolean
  /** Where the path crosses itself, every other area is a hole. */
  evenodd?: boolean
}

export const TEXT_COLORS = ['ink', 'accent', 'secondary', 'background'] as const
export type TextColor = (typeof TEXT_COLORS)[number]
export const ALIGNS = ['start', 'center', 'end'] as const
export type Align = (typeof ALIGNS)[number]
export const FITS = ['contain', 'cover'] as const
export type Fit = (typeof FITS)[number]
export const SHAPE_FITS = ['contain', 'cover', 'stretch'] as const
export type ShapeFit = (typeof SHAPE_FITS)[number]

export interface Override {
  /** Stands in for the element's own frame. */
  frame?: Frame
  /** Degrees, clockwise, about the frame's centre. */
  rotate?: number
  /** 0..1 */
  opacity?: number
  hidden?: boolean
  /** Set by hand and to be left alone when the layout is generated again. */
  locked?: boolean
}

export type ResolvedText = Required<Omit<TextElement, 'id' | 'textOver' | keyof InFrame>> & Pick<TextElement, 'textOver'>

/** Paths as they are drawn, and the box they take. */
export interface ResolvedShape {
  parts: (ShapePart & { width: number; round: boolean; evenodd: boolean })[]
  box: Rect
  textOver?: TextColor
}

export type ResolvedElement = { id: string; frame?: Frame; align: Align; anchor: Align; split?: true; overprint?: true; side?: 'back'; finish?: Finish } & (
  | { kind: 'graphic'; config: ResolvedConfig; ownPalette: boolean; fit: Fit }
  | { kind: 'shape'; shape: ResolvedShape; fit: ShapeFit; acrylic?: Acrylic }
  | { kind: 'text'; text: ResolvedText }
  | { kind: 'sheet'; sheet: ResolvedPage; flip: boolean }
)

export interface ResolvedPage {
  canvas: RatioId
  palette: ToolPalettePreset
  grid: PageGrid
  elements: ResolvedElement[]
  overrides: Record<string, Override>
  layout?: PageLayout
  timeline: Timeline
  effects: EffectValues
  paper?: PaperValues
  finish?: SheetFinish
  light: number
  wear?: WearValues
  fold?: FoldValues
  film?: FilmValues
  mono?: boolean
  t: number
  output: ConfigOutput
  photos: Record<string, string>
  issues: ConfigIssue[]
}

export const PAGE_FORMAT = 'axis/2'
