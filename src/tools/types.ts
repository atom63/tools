import type { AxisPage } from '../page/types'
import type { ParameterDefinition, ParameterValue } from '../engine/parameterSchema'
import type { PaletteAxis, PostAxis } from '../engine/types'
import type { Occupancy } from './occupancy'
import type { RatioId } from './ratios'
import type { ConstructSettings } from './pieces/construct'
import type { SeedBlend } from './seed'
import type { Ease } from './timeline'

/**
 * Tool tier: input-driven generators (glyph fill, pixel knit, image stretch, ...).
 *
 * A tool shares the visual system (palette, post) and export pipeline with poster
 * recipes, but owns its own input and algorithm engine. Tools do not go through the
 * poster resolve flow or its element overlap validation; they are verified by
 * `scripts/verify-tools.ts`.
 */

export interface ToolTextInputDefinition {
  id: string
  kind: 'text'
  label: string
  defaultValue: string
  minLength: number
  maxLength: number
  /** Several lines of text (a textarea), e.g. body copy. */
  multiline?: boolean
}

/**
 * Image input with the shared Subject Mask layer. The input value is an image key
 * (`sample:<id>` for bundled samples, `upload:<hash>` for user files, resolved through
 * `src/tools/image/store.ts`). The mask tolerance travels as a second input value
 * under `${id}.tolerance` ("0" = auto), so it lands in the export sidecar too.
 */
export interface ToolImageInputDefinition {
  id: string
  kind: 'image'
  label: string
  defaultValue: string
}

export type ToolInputDefinition = ToolTextInputDefinition | ToolImageInputDefinition

export type ToolInputValues = Record<string, string>
export type ToolParameterValues = Record<string, ParameterValue>

export interface ToolPalettePreset {
  id: string
  label: string
  roles: PaletteAxis['roles']
  /**
   * Outline face for tools that draw glyphs (Glyph Fill, Photo Glyph). The Atom63 presets
   * set `atom63`, so choosing one brings the DS type with the DS colours. Default `noto`.
   */
  face?: 'noto' | 'atom63' | 'song' | 'italic'
}

export interface ToolPreset {
  id: string
  label: string
  inputs: ToolInputValues
  parameters: ToolParameterValues
}

export interface ToolCanvas {
  width: number
  height: number
  /** Inner drawing area after margins. */
  content: { x: number; y: number; w: number; h: number }
  /**
   * Where a tool whose art fills its content box should set the body of it (the mountain of a contour map),
   * when the layout layer keeps part of the page for a lockup. Absent: the content box.
   */
  body?: { x: number; y: number; w: number; h: number }
  /** With `body`: the step the layer keeps between the lockup and the body, for a tool that sets two things in the band. */
  bodyGap?: number
}

export interface ToolRunRequest {
  seed: number
  /**
   * Point between `seed` and another seed on the continuous seed axis (see `src/tools/seed.ts`).
   * Tools that draw from `toolRng` follow it; absent means the integer seed itself.
   */
  seedBlend?: SeedBlend
  canvas: ToolCanvas
  palette: PaletteAxis['roles']
  post: Pick<PostAxis, 'strategy' | 'params'>
  inputs: ToolInputValues
  parameters: ToolParameterValues
  /**
   * Where a page sets a piece (`ToolDefinition.piece`): how far it is turned, degrees, so its light and its shadow stay
   * put, and for one cut to its frame the frame's size, page px.
   */
  place?: { turn: number; w?: number; h?: number }
  /** Spot separation is on: a picture that places a photo is gradient-mapped at full strength first. */
  premap?: true
  /** Shown for a moment while a loop plays: a tool with `drafts` draws it half as fine. */
  draft?: true
}

/**
 * A mark the layer sets in the margin row of the page grid: a scale bar (its length in canvas px, the
 * value it stands for and the unit) or a legend (a swatch paint, such as a pattern the art defines, and
 * a label per entry).
 */
export type PageMark = { kind: 'scale'; length: number; value: number; unit: string } | { kind: 'legend'; items: { fill: string; label: string }[] }

export interface ToolOutput {
  svg: string
  width: number
  height: number
  /** The box the picture stands by, own px, where its pixels would not tell: a shadow is outside it, clear film is in it. */
  ink?: { x: number; y: number; w: number; h: number }
  /** What lies under the picture on a page shows softened inside this path (own px): a translucent sheet. `blur` is in own px; `off` is a picture that is white where the sheet stands off the page and blurs it more. With `bend`, ribbed glass: `href` is a picture of how far each point of the box is thrown, red across and green down, a whole channel being `by` px. With `through`, a card in the colour `ground` shows whatever is not the page's ground as one colour, `ink`. */
  backdrop?: { d: string; blur: number; off?: { href: string; x: number; y: number; w: number; h: number }; bend?: { href: string; x: number; y: number; w: number; h: number; by: number }; through?: { ground: string; ink: string } }
  /** Lines drawn on a page from where its other elements stand (`src/tools/pieces/construct.ts`), in place of this picture. */
  construct?: ConstructSettings
  /** Characters of the person's words that no face of the tool has, so they are not in the picture. */
  missing?: string[]
  /** Numeric diagnostics for harness checks and quality reports (e.g. glyphCount). */
  stats: Record<string, number>
  /**
   * Where the artwork has ink, for the Type Layout layer (text keeps off it or wraps around it).
   * Only the layer reads it; the layer drops it from what it returns.
   */
  occupancy?: Occupancy
  /**
   * The picture's caption line (subject · what the tool did · edition), for the Type Layout layer to set
   * on the page grid. Tools never draw it; only the layer reads it and drops it from what it returns.
   */
  caption?: string
  /**
   * For art that fills the page with thin lines on the ground (contour lines): how much of each cell the lines
   * take, up to 0.9, and 1 on what type must never cover (the summit mark). The layer sets a lockup on such a picture where it covers the least, with a halo of paper;
   * only the layer reads it and drops it from what it returns.
   */
  lineField?: Occupancy
  /**
   * True when the art was given `canvas.body` and kept to its band: the body's rows of the page, out to the
   * three page edges away from the lockup, with paper everywhere else (a wall of signs). The layer then sets
   * the lockup on that paper, with no halo. Only the layer reads it.
   */
  inBand?: boolean
  /** The picture's page marks (a scale bar, a legend), for the layer to set in the top row of the page grid. */
  marks?: PageMark[]
  /**
   * The same picture as a draw list, for tools whose SVG is too heavy for the browser to paint
   * quickly (thousands of glyph paths). The stage draws it on a canvas; export still uses `svg`.
   */
  scene?: ToolScene
}

/**
 * A flat draw list: a background, then filled paths. Each glyph is five numbers in `glyphs`:
 * path index, fill index, uniform scale, translate x, translate y (canvas px).
 */
export interface ToolScene {
  width: number
  height: number
  background: string
  paths: string[]
  fills: string[]
  glyphs: number[]
}

/** Loads a static asset by path relative to `public/` (browser: fetch, Node: fs). */
export type ToolAssetLoader = (path: string) => Promise<ArrayBuffer>

export interface ToolDefinition {
  id: string
  name: string
  /** One line shown under the tool name. */
  description: string
  engineVersion: string
  /** Loads assets (fonts, images) before `run` can be called. Safe to call repeatedly. */
  prepare?: (loadAsset: ToolAssetLoader) => Promise<void>
  /**
   * Loads assets that only some settings or some text need (a typeface picked in a select, the glyphs of a
   * Traditional title), after prepare().
   * Returns undefined when they are loaded already; until the promise resolves, run() draws
   * with a fallback, and the studio renders again once it does.
   */
  prepareFor?: (parameters: ToolParameterValues, loadAsset: ToolAssetLoader, inputs?: ToolInputValues) => Promise<void> | undefined
  inputs: ToolInputDefinition[]
  parameters: ParameterDefinition[]
  /** Draws photos in the palette's own colours already, so they need no mapping before separation. */
  inkOnly?: true
  /** Takes long to draw and can draw a frame half as fine, looking the same but for its finest detail. */
  drafts?: true
  palettes: ToolPalettePreset[]
  presets: ToolPreset[]
  /** Default output size (its ratio is the default ratio); defaults to a 1600 square. */
  canvas?: { width: number; height: number; marginRatio?: number }
  /**
   * True when this run will report a caption line: the layer then keeps a row of the page grid free
   * under the art for it, before the tool draws. Tools without one carry no caption.
   */
  captionFor?: (request: ToolRunRequest) => boolean
  /** True when this run will report page marks: the layer keeps the top row of the page grid free for them. */
  marksFor?: (request: ToolRunRequest) => boolean
  /** Every ratio whose compositions passed docs/ARTWORK_QA.md, the default included; absent = the default only. */
  ratios?: RatioId[]
  run: (request: ToolRunRequest) => ToolOutput
  /** Default for the loop video export: which range parameter to animate and where to swing to. */
  loopDefault?: {
    parameterId: string
    to: number
    /** For a number that closes its loop at the far value: the way there as [loop position, how far on], in place of a swing out and back. A page that does not move yet takes the curve too. */
    keys?: [t: number, by: number][]
    ease?: Ease
  }
  /**
   * A thing that lies on the finished page (tape, a sticker, a sheet), and how it comes onto one: its size in page px,
   * and its turn; `margin` is the page's own. `cut` = the parameter its frame stands in for: how long it is cut. `sheet` = it is a
   * paper of its own, so the marks of the page's paper stop at its edge. `fills` = it covers its frame, as a tape does and a clip does not. `words` = its empty texts take the page's own; `alone` = what it says on a page that starts with it, where there is nothing to take;
   * `under` = what such a page has under it, for a thing that shows nothing by itself.
   * `printed` = it is no thing of its own: it is printed on the page like its type, and set to the size of its frame.
   */
  piece?: { size: (parameters: ToolParameterValues, page: { width: number; height: number; margin: number }) => { w: number; h: number; turn: number }; cut?: string; printed?: true; sheet?: true; fills?: (parameters: ToolParameterValues) => boolean; words?: (inputs: ToolInputValues, parameters: ToolParameterValues, page: { text: string; size: number }[]) => ToolInputValues; alone?: ToolInputValues; under?: (page: { width: number; height: number }) => Pick<AxisPage, 'elements' | 'overrides'> }
  /** Every seed draws the same picture, so nobody is offered another one. */
  seedless?: true
  /** Up to four stat tiles for the UI. */
  summarize?: (stats: ToolOutput['stats']) => { label: string; value: string }[]
}
