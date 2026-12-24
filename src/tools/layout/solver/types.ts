export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** `head` is the title and subtitle as one group. */
export type Role = 'photo' | 'head' | 'body' | 'meta'

export interface TextMeasure {
  /** Advance width of one line at this size; bold = the title face. */
  width(text: string, size: number, bold: boolean): number
  /** Body lines at this size within this width (CJK and Latin breaking). */
  wrap(text: string, size: number, width: number): string[]
}

/**
 * Art the solver does not move: a tool's picture drawn centred, with its ink known cell by cell. The
 * text is solved around it; `box` stands in for the photo box (alignment, balance, structure).
 */
export interface FixedArt {
  box: Box
  /** True when a text box is clear of the art's ink by these gaps; absent = text may sit over the art (overprint). */
  clear?: (box: Box, gap: number, gapX: number) => boolean
  /** Changes whenever the art's ink does: the solve cache keys on it. */
  key: string
}

export interface LayoutProblem {
  width: number
  height: number
  /** px, round(marginRatio · s) */
  margin: number
  columns: number
  rows: number
  /** fraction of the short side */
  textSize: number
  /** target photo area / content area */
  imageShare: number
  /** w / h of the photo */
  photoAspect: number
  /** 0..1 in the photo */
  subjectCentre: { x: number; y: number }
  /** Subject width and height as fractions of the photo; absent = any crop keeps it. */
  subjectSize?: { w: number; h: number }
  text: { title: string; subtitle: string; body: string; meta: string }
  measure: TextMeasure
  /** Set when the art stays where it is and only the text is solved. */
  art?: FixedArt
}

/**
 * How the head sets its title: `line` on one or two lines; `stagger` in two pieces, the second smaller and
 * hung off the first's end, the subtitle threaded under the first; `vertical` top to bottom, the subtitle
 * turned to run down beside it (CJK titles only).
 */
export type HeadShape = 'line' | 'stagger' | 'vertical'

export interface ScoreTerms {
  imageShare: number
  alignment: number
  readingOrder: number
  balance: number
  metaEdge: number
  /** Title size ÷ titleMax: the hero as large as its box allows. */
  titleScale: number
}

export interface Layout {
  /** absent = the element has no content */
  boxes: Partial<Record<Role, Box>>
  /** 0 when there is no title */
  titleSize: number
  /** absent = 'line' */
  head?: HeadShape
  solver: 'grid' | 'split' | 'free' | 'fallback'
  /** Sizes the fallback shrank so text fits the content width; absent = the role sizes. */
  sizes?: { subtitle?: number; meta?: number; body?: number }
  score?: { total: number; terms: ScoreTerms }
  /** Text that could not clear fixed art (the fallback): drawn with a halo in the ground colour. */
  over?: boolean
}
