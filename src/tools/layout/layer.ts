import type { ParameterDefinition } from '../../engine/parameterSchema'
import { CAPTION_INPUT } from '../annotation'
import { TextKit, type QaRecord } from '../micrographics/text'
import { createOccupancy, stampRect, type Occupancy } from '../occupancy'
import type { PageMark, ToolDefinition, ToolInputDefinition, ToolOutput, ToolPreset, ToolRunRequest } from '../types'
import { drawLayoutText } from './draw'
import { getFace, loadFaces, type FaceName } from './face'
import { loadPhrases } from './phrases'
import { POSTER_STRUCTURES, choosePoster, drawPosterType, posterMissing, type PosterPlan, type PosterStructure } from './poster'
import { faceMeasure, facesFor as engineFaces, layoutFaces } from './measure'
import { PAGE, STEP } from './type/common'
import { LADDERS, type LadderName } from './type/ladder'
import { PAIRINGS, type PairingName } from './type/vertical'
import { INTERLOCK_MARKS, INTERLOCK_STYLES, interlockFaces, type InterlockMarks, type InterlockStyle } from './type/interlock'
import { TITLE_FRAMES, TURNS, TURN_TEXTS, TYPE_FACES, TYPE_POSTERS, cutPoster, overPoster, picturePoster, typePoster, type TitleFrame, type TurnSide, type ArtInk, type ArtMask, type CutKind, type CutType, type OverBody, type OverType, type PictureType, type TypePoster, type TypePosterKind } from './type'
import { contentBox, metaHeight, overlaps, pageGrid, roleSizes } from './solver/geometry'
import { SET_SIZE, layoutForSeed, solveLayouts, type SolverKind } from './solver/solve'
import type { Box, LayoutProblem } from './solver/types'

/**
 * Type Layout (版式): the one layout engine, as a layer on every tool. The tool draws its art centred
 * on a smaller canvas of the same shape and reports where its ink is (`ToolOutput.occupancy`); the
 * engine (src/tools/layout/solver) solves the title, subtitle, body and meta around that ink on a grid,
 * by division or freely, and `layout.pick` chooses one layout from the ranked set. The art never moves;
 * the type is set by script (src/tools/layout/measure.ts). Everything is plain SVG paths, so PNG, SVG and
 * loop video export work unchanged.
 */

export const LAYOUT_PREFIX = 'layout.'
/** Tools whose art fills their canvas edge to edge, margins included (the wall of signs, contour lines). */
const FULL_BLEED = new Set(['sign-wall', 'contour'])
export const TYPE_LAYOUT_VERSION = 2

const FLOWS = ['off', 'avoid', 'overprint'] as const
const ART_PLACES = ['centre', 'solve'] as const
const LADDER_NAMES = Object.keys(LADDERS) as LadderName[]
const PAIRING_NAMES = Object.keys(PAIRINGS) as PairingName[]
const STYLE_NAMES = Object.keys(INTERLOCK_STYLES) as InterlockStyle[]
const FRAME_NAMES = ['off', ...Object.keys(TITLE_FRAMES)] as ('off' | TitleFrame)[]
const TURN_NAMES = ['off', ...TURNS] as ('off' | TurnSide)[]
const MARK_NAMES = Object.keys(INTERLOCK_MARKS) as InterlockMarks[]
const SOLVERS: SolverKind[] = ['grid', 'split', 'free']
/** The layer's ways to lay out a page: a poster structure (layout tree, src/tools/layout/poster.ts) or one of the solvers. */
const LAYOUTS = ['poster', 'picture', 'behind', 'crop', ...TYPE_POSTERS, ...SOLVERS] as const
/** Picks run through every structure, then every structure mirrored. */
const POSTER_PICKS = 2 * POSTER_STRUCTURES.length
/** Problems are solved at this short side and scaled to the canvas, so a thumbnail is the same composition. */
const REF = 1600
/** Han at or above this many body sizes is set in the display face. */
const DISPLAY_FROM = 2.4
const HEAD_CODES = { line: 1, stagger: 2, vertical: 3 } as const
const SOLVER_CODES = { grid: 1, split: 2, free: 3, fallback: 4, poster: 5, interlock: 6, stepped: 7, justified: 8, column: 9, columns: 10, vertical: 11, foot: 12, picture: 13, behind: 14, crop: 15, over: 16 } as const

export const LAYOUT_INPUTS: ToolInputDefinition[] = [
  { id: 'layout.title', kind: 'text', label: '标题 Title', defaultValue: '光与物', minLength: 0, maxLength: 24 },
  { id: 'layout.subtitle', kind: 'text', label: '副标题 Subtitle', defaultValue: 'Light & Matter', minLength: 0, maxLength: 60 },
  {
    id: 'layout.body',
    kind: 'text',
    label: '正文 Body',
    defaultValue: '一件东西被看见之前，先被光找到。我们把轮廓拆成字，把字排进网格，让图像和文字共用同一套尺度。',
    minLength: 0,
    maxLength: 280,
    multiline: true,
  },
  { id: 'layout.meta', kind: 'text', label: '信息 Meta', defaultValue: 'ATOM63 · 2026', minLength: 0, maxLength: 60 },
]

export const LAYOUT_PARAMETERS: ParameterDefinition[] = [
  {
    id: 'layout.mode',
    kind: 'select',
    label: '版式 Type layout',
    options: [...FLOWS],
    optionLabels: { off: '关 Off', avoid: '避让 Avoid', overprint: '叠印 Overprint' },
    defaultValue: 'off',
    hint: '避让：文字绕开图像的墨迹；叠印：文字可以压在图上，带底色描边。',
  },
  {
    id: 'layout.solver',
    kind: 'select',
    label: '解法 Solver',
    options: [...LAYOUTS],
    optionLabels: { poster: '海报结构 Poster', picture: '图 + 字组 Picture + lockup', behind: '图压字 Picture over type', crop: '裁图出血 Cropped bleed', interlock: '纯文字 · 咬合 Type · Interlocked', stepped: '纯文字 · 阶梯 Type · Stepped', justified: '页面网格 · 满版 Grid · Justified', column: '页面网格 · 竖排标题栏 Grid · Column', columns: '页面网格 · 6 栏 Grid · Columns', vertical: '竖排 · 英文竖转 Vertical · Turned Latin', foot: '标题 + 压脚 Head and foot', grid: '网格 Grid', split: '分割 Split', free: '自由 Free' },
    formerOptions: { akong: 'interlock' },
    defaultValue: 'poster',
    hint: '图压字：三个字以内的标题放大到版心宽，图压在字前；裁图出血：字组挂在版心左上角，图出血到右边和下边；海报结构：字在图后（短标题）和裁图出血（竖版、方版）两种，图可以放大裁切、压在字前；网格对齐栏线，分割用图像四周的留白，自由摆放后吸附对齐。',
  },
  { id: 'layout.pick', kind: 'range', label: '排法 Layout', min: 1, max: Math.max(SET_SIZE, POSTER_PICKS), step: 1, defaultValue: 1, hint: '海报结构：第几种结构，后一半是左右镜像；纯文字：第几种字组；求解：一组版式里选第几个，1 是得分最高的。' },
  {
    id: 'layout.art',
    kind: 'select',
    label: '画面位置 Art',
    options: [...ART_PLACES],
    optionLabels: { centre: '居中 Centred', solve: '求解 Solved' },
    defaultValue: 'centre',
    hint: '居中：图不动，只排文字；求解：图的位置和大小也一起求，和文字对齐同一套网格。',
  },
  {
    id: 'layout.ladder',
    kind: 'select',
    label: '字号阶梯 Type ladder',
    options: [...LADDER_NAMES],
    optionLabels: { fifth: '平缓 1 : .67 : .44 Gentle', golden: '黄金 1 : .38 : .15 Golden', two: '两级 1 : .12 Two sizes', dense: '密集小端 1 : .26 : .1 : .065 Dense' },
    defaultValue: 'golden',
    hint: '页面网格 · 6 栏的字号层级，按墨迹高度算：标题为 1，往下每一级是它的几分之几。放不下时自动换成更陡的阶梯。',
  },
  {
    id: 'layout.pairing',
    kind: 'select',
    label: '字体搭配 Face pairing',
    options: [...PAIRING_NAMES],
    optionLabels: { songItalic: '宋体 + 衬线斜体 Song + serif italic', heiGrotesk: '黑体 + 无衬线大写 Hei + grotesk caps', heiMono: '黑体 + 等宽大写 Hei + mono caps', songGrotesk: '宋体 + 无衬线大写 Song + grotesk caps' },
    defaultValue: 'songItalic',
    hint: '竖排的标题和英文各用哪一种字体：标题宋体或黑体，英文衬线斜体、无衬线大写或等宽大写。',
  },
  {
    id: 'layout.face',
    kind: 'select',
    label: '字组字体 Lockup faces',
    options: [...STYLE_NAMES],
    optionLabels: { auto: '自动（宋体 / 黑体 + 衬线斜体） Auto (Song / Hei + serif italic)', songLightItalic: '细宋 + 衬线斜体 Light Song + serif italic', songLightGrotesk: '细宋 + 细无衬线大写 Light Song + light grotesk caps', narrowSong: '长宋 + Poppins Condensed Song + Poppins', narrowSongLight: '细长宋 + Poppins 细体 Light condensed Song + Poppins Light', heiLightGrotesk: '细黑 + 细无衬线大写 Light Hei + light grotesk caps', heiPoppins: '粗黑 + Poppins 大写 Black Hei + Poppins caps', heiMontserrat: '黑体 + Montserrat 大写 Bold Hei + Montserrat caps', heiOutfit: '粗黑 + Outfit Black Hei + Outfit', heiRedHat: '粗黑 + Red Hat Display 大写 Black Hei + Red Hat Display caps' },
    defaultValue: 'auto',
    hint: '咬合字组和「图 + 字组」用哪一组字体：标题的字体和粗细，配哪一种英文。长宋是宋体横向压窄到 72%。简体字库没有的繁体字自动换到繁体字库。',
  },
  {
    id: 'layout.marks',
    kind: 'select',
    label: '符号 Marks',
    options: [...MARK_NAMES],
    optionLabels: { none: '无 None', date: '日期前 ↘ Arrow before the date', info: '小字前 ○ Ring before the small text', small: '日期前 ↘ + 小字前 ○ Arrow and ring', disc: '标题后 ● Disc after the title', ring: '标题后 ○ Ring after the title', arrow: '标题后 ↗ Arrow after the title' },
    defaultValue: 'none',
    hint: '咬合字组里的符号是画出来的，不取自字体：高度等于旁边字的墨迹高度，粗细等于旁边字的笔画，离字一个小间距。',
  },
  {
    id: 'layout.titleFrame',
    kind: 'select',
    label: '标题框 Title frame',
    options: [...FRAME_NAMES],
    optionLabels: { off: '无 Off', margin: '上沿在页边距 On the margin', edge: '上沿贴纸边 On the paper edge', bleed: '出血一个页边距 Bleed by one margin' },
    defaultValue: 'off',
    hint: '纯文字 · 咬合：标题单独一个框，铺满版心宽度。页边距是一个固定的数，标题框的上沿只对齐三个位置：页边距线、纸边、纸外一个页边距（出血）。其余的字守页边距，小字压在下边距上；两三个字的标题一字一行。',
  },
  {
    id: 'layout.turn',
    kind: 'select',
    label: '转 90° 的小字 Turned line',
    options: [...TURN_NAMES],
    optionLabels: { off: '无 Off', right: '右边距 Right margin', left: '左边距 Left margin' },
    defaultValue: 'off',
    hint: '纯文字 · 咬合：日期和西文、数字的小字排成一行，顺时针转 90°，挂在左上或右上角（外沿落在页边距线，上端落在上边距）；对角的下角压一行同样大小的横排小字来平衡。字组不动。标题框打开时不生效。',
  },
  {
    id: 'layout.turnText',
    kind: 'select',
    label: '转 90° 的内容 Turned text',
    options: [...TURN_TEXTS],
    optionLabels: { name: '西文名 Name', date: '日期 Date' },
    defaultValue: 'name',
    hint: '转 90° 的那一行读什么：西文名（大写，和字组里的西文重复一次），日期横排压在对角；或日期和西文、数字的小字。',
  },
  {
    id: 'layout.corners',
    kind: 'select',
    label: '标题四角 Four corners',
    options: ['off', 'on'],
    optionLabels: { off: '无 Off', on: '四角 Corners' },
    defaultValue: 'off',
    hint: '图 + 字组：四个字的标题，一字一角，外沿都落在页边距线上；图在上下两排字之间的中轴上，离字 48。副标题在上边两字之间，小字和日期在下边两字之间。标题不是四个汉字时不生效。',
  },
  {
    id: 'layout.surround',
    kind: 'select',
    label: '包围 Surround',
    options: ['off', 'on', 'half', 'edge', 'diagonal', 'curve'],
    optionLabels: { off: '无 Off', on: '包围 Surround', half: '半包围 Half', edge: '贴边 Edge', diagonal: '对角 Diagonal', curve: '曲线 Curve' },
    defaultValue: 'off',
    hint: '图 + 字组：图在纸面中间，四边各一个文本框，都贴着页边距线。标题在左上，西文名转 90° 立在右边并和图等高，其余小字竖排在左边，类别和日期在右下角压脚。图离四边的字 48。没有西文名或小字不足两段时不生效。半包围：图靠版心右上角，标题在左下，西文名在标题上面，小字和正文短句在左上，类别和日期在右下角压脚。贴边：图是画面的主体，贴在右下角的页边距上；标题和西文名在左上，类别和日期在右上，其余小字和正文短句在左下。对角：图在左上作主体，贴上边距和左边距；标题在右下，西文名在它上面；类别和日期在右上，其余小字和正文短句在左下。曲线：四块从上到下左右交替：标题和西文名在左上，图在右边作主体，其余小字和正文短句在左，类别和日期在右下。',
  },
  { id: 'layout.artScale', kind: 'range', label: '图像大小 Art size', min: 0.4, max: 1, step: 0.02, defaultValue: 0.72, hint: '居中时是图的缩放；求解时是图想占版心的面积（大小的平方）。' },
  { id: 'layout.columns', kind: 'range', label: '栏 Columns', min: 2, max: 12, step: 1, defaultValue: 6 },
  { id: 'layout.rows', kind: 'range', label: '行 Rows', min: 3, max: 16, step: 1, defaultValue: 8 },
  { id: 'layout.margin', kind: 'range', label: '边距 Margin', min: 0.02, max: 0.14, step: 0.01, defaultValue: 0.06 },
  { id: 'layout.textSize', kind: 'range', label: '字号 Text size', min: 0.01, max: 0.026, step: 0.001, defaultValue: 0.015 },
  { id: 'layout.showGrid', kind: 'toggle', label: '显示网格 Show grid', defaultValue: false },
]

/** What a poster render placed, for the layout benchmark (scripts/bench-layout.ts). Canvas px unless noted. */
export interface PosterQa {
  structure: PosterStructure
  mirror: boolean
  /** Reference px per canvas px: the plan's boxes divided by k are canvas px. */
  k: number
  plan: PosterPlan
  /** The art's ink box in the tool's own render, and where it was placed. */
  ink: Box
  placed: Box
  scale: number
  occupancy?: Occupancy
  block: boolean
  front: boolean
  halo: boolean
  missing: string[]
}

/** Set by the artwork checks (scripts/verify-layout-solver.ts, scripts/bench-layout.ts) to collect what the layer sets. */
export const layoutQa: { records?: QaRecord[]; poster?: (qa: PosterQa) => void; type?: (qa: { kind: TypePosterKind; k: number; poster: TypePoster }) => void; over?: (qa: { k: number; over: OverType; artSvg: string; field?: Occupancy }) => void; picture?: (qa: { k: number; picture: PictureType; ink: ArtInk; fine: boolean; artSvg: string }) => void; cut?: (qa: { k: number; cut: CutType; ink: ArtInk; mask: ArtMask; fine: boolean; artSvg: string }) => void } = {}

function rgb(value: string) {
  const m = /^#([0-9a-f]{6})$/i.exec(value.trim())
  if (!m) return undefined
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** WCAG 2.2 contrast ratio of two #rrggbb colours (undefined for any other notation). */
export function contrastRatio(a: string, b: string) {
  const [ca, cb] = [rgb(a), rgb(b)]
  if (!ca || !cb) return undefined
  const lum = (c: number[]) => {
    const [r, g, b] = c.map((v) => {
      const s = v / 255
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const [x, y] = [lum(ca), lum(cb)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

/**
 * The accent as type may use it: titles in the accent need 3:1 on the ground (WCAG 2.2, large text), so an
 * accent under that is mixed toward the ink, a tenth at a time, until it reaches it.
 */
export function readableAccent(accent: string, ink: string, background: string) {
  const [ca, ci] = [rgb(accent), rgb(ink)]
  if (!ca || !ci || (contrastRatio(accent, background) ?? 3) >= 3) return accent
  for (let t = 0.1; t < 1; t += 0.1) {
    const mixed = `#${ca.map((v, i) => Math.round(v + (ci[i] - v) * t).toString(16).padStart(2, '0')).join('')}`
    if ((contrastRatio(mixed, background) ?? 0) >= 3) return mixed
  }
  return ink
}

/**
 * The ink as small type may use it. A display scheme's ink reads at 3:1 on its ground, enough for large type
 * (WCAG 2.2); under LARGE_TYPE px the same colour is mixed toward black or white, whichever the ground is
 * further from, a tenth at a time, until it reaches 4.5:1.
 */
export function readableInk(ink: string, background: string) {
  const ci = rgb(ink)
  if (!ci || (contrastRatio(ink, background) ?? 4.5) >= 4.5) return ink
  const pole = (contrastRatio('#000000', background) ?? 0) >= (contrastRatio('#ffffff', background) ?? 0) ? 0 : 255
  for (let t = 0.1; t < 1; t += 0.1) {
    const mixed = `#${ci.map((v) => Math.round(v + (pole - v) * t).toString(16).padStart(2, '0')).join('')}`
    if ((contrastRatio(mixed, background) ?? 0) >= 4.5) return mixed
  }
  return pole ? '#ffffff' : '#000000'
}

function num(value: unknown, fallback: number) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function pick<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return (options as readonly string[]).includes(String(value)) ? (value as T) : fallback
}

function escapeXml(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

function fmt(value: number) {
  return Number(value.toFixed(2)).toString()
}

/** The flow; a saved `wrap` (the retired flow that wrapped body lines round the art) reads as avoid. */
export function layoutMode(parameters: ToolRunRequest['parameters']) {
  if (parameters['layout.mode'] === 'wrap') return 'avoid'
  return pick(parameters['layout.mode'], FLOWS, 'off')
}

/** The faces a setting needs: none while the layout is off. */
function isTypePoster(kind: string): kind is TypePosterKind {
  return (TYPE_POSTERS as readonly string[]).includes(kind)
}

function facesFor(tool: ToolDefinition, parameters: ToolRunRequest['parameters']): FaceName[] {
  // A tool with a caption line needs the faces with the layout off too: the layer sets the caption.
  if (layoutMode(parameters) === 'off') return tool.captionFor || tool.marksFor ? engineFaces('hei') : []
  const kind = pick(parameters['layout.solver'], LAYOUTS, 'poster')
  // The picture poster sets an interlocked lockup; where it has no room (a wide page) the poster structures set the page.
  const style = pick(parameters['layout.face'], STYLE_NAMES, 'auto')
  if (kind === 'picture' || kind === 'behind' || kind === 'crop') return [...new Set([...TYPE_FACES.interlock, ...interlockFaces(style), ...engineFaces('hei')])]
  if (kind === 'interlock') return [...new Set([...TYPE_FACES.interlock, ...interlockFaces(style)])]
  return isTypePoster(kind) ? TYPE_FACES[kind] : engineFaces('hei')
}

/** The art without its occupancy grid and caption: only the layer reads them, so they never leave the renderer. */
function withoutOccupancy(output: ToolOutput): ToolOutput {
  if (!output.occupancy && !output.lineField && output.caption === undefined && output.marks === undefined) return output
  const rest = { ...output }
  delete rest.occupancy
  delete rest.lineField
  delete rest.caption
  delete rest.marks
  return rest
}

/**
 * The layout off, on a tool with a caption line or page marks: the art keeps its own margins, the bottom
 * row of the page grid is kept free under it for the caption and the top row above it for the marks.
 * The engine sets the caption as the page's meta, on the bottom margin line at the art's left edge, and
 * the marks on the top margin line: a legend from the left edge, a scale bar to the right edge. The same
 * grid, faces and sizes as a full layout.
 */
function runWithCaption(tool: ToolDefinition, request: ToolRunRequest): ToolOutput {
  const { canvas, parameters, palette } = request
  const k = REF / Math.min(canvas.width, canvas.height)
  const textSize = num(parameters['layout.textSize'], 0.015)
  const displayFrom = DISPLAY_FROM * textSize * REF
  const measure = faceMeasure('hei', displayFrom)
  const faces = layoutFaces('hei', displayFrom / k)
  // Until the faces arrive (the studio renders again when they do) the art shows alone.
  if (!measure || !faces) return withoutOccupancy(tool.run(request))
  const problem: LayoutProblem = {
    width: Math.round(canvas.width * k),
    height: Math.round(canvas.height * k),
    // The page margin is the art's own, so the caption hangs from the art's left edge.
    margin: canvas.content.x * k,
    columns: num(parameters['layout.columns'], 6),
    rows: num(parameters['layout.rows'], 8),
    textSize,
    imageShare: 0.5,
    photoAspect: 1,
    subjectCentre: { x: 0.5, y: 0.5 },
    text: { title: '', subtitle: '', body: '', meta: '-' },
    measure,
  }
  const sizes = roleSizes(problem)
  const mh = metaHeight(problem)
  const markH = 2 * mh
  const bottom = tool.captionFor?.(request) ? (mh + sizes.space) / k : 0
  const top = tool.marksFor?.(request) ? (markH + sizes.space) / k : 0
  const page = contentBox(problem)
  const content = { ...canvas.content, y: canvas.content.y + top, h: Math.max(1, page.y / k + page.h / k - bottom - top - canvas.content.y) }
  const inner = tool.run({ ...request, canvas: { ...canvas, content } })
  if (!inner.caption && !inner.marks?.length) return withoutOccupancy(inner)
  const kit = new TextKit(faces)
  kit.qa = layoutQa.records
  const marks = drawPageMarks(kit, inner.marks ?? [], { x: page.x / k, y: page.y / k, w: page.w / k, h: markH / k }, { size: sizes.meta / k, space: sizes.space / k, gutter: sizes.gutter / k }, palette)
  if (!inner.caption) return withMarks(inner, kit, marks, '', canvas)
  problem.text.meta = inner.caption
  const art = { x: content.x * k, y: content.y * k, w: content.w * k, h: content.h * k }
  problem.photoAspect = art.w / art.h
  problem.art = { box: art, clear: (b, gap, gapX) => !overlaps(b, art, gap, gapX), key: `caption|${fmt(art.x)},${fmt(art.y)},${fmt(art.w)},${fmt(art.h)}` }
  const set = solveLayouts(problem, 'grid')
  // The caption reads from the art's left edge, as a figure caption does.
  const layout = set.find((item) => item.boxes.meta && Math.abs(item.boxes.meta.x - page.x) < 0.5 && item.boxes.meta.y > art.y) ?? set[0]
  const type = drawLayoutText(kit, problem, layout, k, { ink: readableInk(palette.ink, palette.background), accent: palette.accent ?? palette.ink, ground: palette.background }, Boolean(layout.over))
  const output = withMarks(inner, kit, marks, type, canvas)
  return { ...output, stats: { ...output.stats, captionBlocks: layout.boxes.meta ? 1 : 0 } }
}

/** The art with the page's type over it: the caption and the marks. */
function withMarks(inner: ToolOutput, kit: TextKit, marks: string, type: string, canvas: ToolRunRequest['canvas']): ToolOutput {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}" role="img" aria-label="${escapeXml(inner.caption ?? '')}">
<defs>${kit.defs()}</defs>
${inner.svg.replace(/^\s*<svg /, '<svg x="0" y="0" ')}
${marks}
${type}
</svg>`
  return { ...withoutOccupancy(inner), svg, stats: { ...inner.stats, svgBytes: svg.length, markBlocks: inner.marks?.length ?? 0 } }
}

/**
 * The page marks in the top row of the grid (`band`, canvas px): a legend from the left edge (a swatch
 * the row's height, its label in the meta face beside it, one gutter between entries; entries that do not
 * fit are left out) and a scale bar to the right edge (0, half and the value with its unit over a
 * half-filled bar).
 */
function drawPageMarks(kit: TextKit, marks: PageMark[], band: Box, type: { size: number; space: number; gutter: number }, palette: ToolRunRequest['palette']) {
  const parts: string[] = []
  const ink = palette.ink
  const stroke = Math.max(1, type.size * 0.06)
  for (const mark of marks) {
    if (mark.kind === 'legend') {
      // A label belongs to its swatch: half a text size apart (the tight step), one gutter to the next entry.
      const tight = type.size * 0.5
      let x = band.x
      for (const item of mark.items) {
        const labelW = kit.width(item.label, type.size)
        if (x + band.h + tight + labelW > band.x + band.w) break
        parts.push(`<rect x="${fmt(x)}" y="${fmt(band.y)}" width="${fmt(band.h)}" height="${fmt(band.h)}" fill="${item.fill}" stroke="${ink}" stroke-width="${fmt(stroke)}" />`)
        parts.push(kit.fit(item.label, { x: x + band.h + tight, y: band.y, w: labelW + type.size, h: band.h }, type.size, { fill: ink, what: 'mark', align: 'start' }))
        x += band.h + tight + labelW + type.gutter
      }
    } else {
      const x1 = band.x + band.w
      const x0 = x1 - mark.length
      const half = mark.length / 2
      const barH = Math.max(3, type.size * 0.32)
      const y = band.y + band.h - barH
      const row = { y: band.y, h: band.h - barH - type.space / 2 }
      const label = (text: string, at: number, align: 'center' | 'end') => {
        const w = kit.width(text, type.size) + type.size
        return kit.fit(text, { x: align === 'end' ? at - w : at - w / 2, y: row.y, w, h: row.h }, type.size, { fill: ink, what: 'mark', align })
      }
      parts.push(`<rect x="${fmt(x0)}" y="${fmt(y)}" width="${fmt(half)}" height="${fmt(barH)}" fill="${ink}" /><rect x="${fmt(x0 + half)}" y="${fmt(y)}" width="${fmt(half)}" height="${fmt(barH)}" fill="none" stroke="${ink}" stroke-width="${fmt(stroke)}" />`)
      parts.push(label('0', x0, 'center'), label(String(mark.value / 2), x0 + half, 'center'), label(`${mark.value} ${mark.unit}`, x1, 'end'))
    }
  }
  return parts.join('')
}

/** Inked cells counted over any rectangle in constant time (a summed-area table), and a key that changes with the ink. */
function inkIndex(occupancy: Occupancy) {
  const { cols, rows, cell, data } = occupancy
  const w = cols + 1
  const sum = new Uint32Array(w * (rows + 1))
  let hash = 2166136261
  for (let r = 0; r < rows; r += 1) {
    let run = 0
    for (let c = 0; c < cols; c += 1) {
      const inked = data[r * cols + c] > 0 ? 1 : 0
      if (inked) hash = Math.imul(hash ^ (r * cols + c), 16777619)
      run += inked
      sum[(r + 1) * w + c + 1] = sum[r * w + c + 1] + run
    }
  }
  const count = (x: number, y: number, bw: number, bh: number) => {
    const c0 = Math.max(0, Math.min(cols, Math.floor(x / cell)))
    const r0 = Math.max(0, Math.min(rows, Math.floor(y / cell)))
    const c1 = Math.max(0, Math.min(cols, Math.ceil((x + bw) / cell)))
    const r1 = Math.max(0, Math.min(rows, Math.ceil((y + bh) / cell)))
    if (c1 <= c0 || r1 <= r0) return 0
    return sum[r1 * w + c1] - sum[r0 * w + c1] - sum[r1 * w + c0] + sum[r0 * w + c0]
  }
  const area = (x: number, y: number, bw: number, bh: number) => {
    const c0 = Math.max(0, Math.floor(x / cell))
    const r0 = Math.max(0, Math.floor(y / cell))
    const c1 = Math.min(cols, Math.ceil((x + bw) / cell))
    const r1 = Math.min(rows, Math.ceil((y + bh) / cell))
    return Math.max(0, c1 - c0) * Math.max(0, r1 - r0)
  }
  return { count, area, key: `${cols}x${rows}@${cell}:${(hash >>> 0).toString(36)}` }
}

function runWithLayout(tool: ToolDefinition, request: ToolRunRequest): ToolOutput {
  const mode = layoutMode(request.parameters)
  const { canvas, parameters, inputs, palette } = request
  const s = Math.min(canvas.width, canvas.height)
  const k = REF / s
  const textSize = num(parameters['layout.textSize'], 0.015)
  const displayFrom = DISPLAY_FROM * textSize * REF
  const measure = faceMeasure('hei', displayFrom)
  const faces = layoutFaces('hei', displayFrom / k)
  // Until the faces arrive (the studio renders again when they do) the art shows alone.
  if (mode === 'off') return tool.captionFor?.(request) || tool.marksFor?.(request) ? runWithCaption(tool, request) : withoutOccupancy(tool.run(request))
  const layoutKind = pick(parameters['layout.solver'], LAYOUTS, 'poster')
  if (isTypePoster(layoutKind)) return runTypePoster(tool, request, layoutKind)
  if (!measure || !faces) return withoutOccupancy(tool.run(request))

  // A cut the rules leave no poster for (a long title behind the picture, a flat picture to crop) is set as the pair.
  if (layoutKind === 'behind' || layoutKind === 'crop') return runCut(tool, request, layoutKind) ?? runPicture(tool, request) ?? runOver(tool, request) ?? runPoster(tool, request, textSize, displayFrom)
  if (layoutKind === 'picture') return runPicture(tool, request) ?? runOver(tool, request) ?? runPoster(tool, request, textSize, displayFrom)
  if (layoutKind === 'poster') return runPoster(tool, request, textSize, displayFrom)
  const artScale = Math.min(1, Math.max(0.3, num(parameters['layout.artScale'], 0.72)))
  const solveArt = pick(parameters['layout.art'], ART_PLACES, 'centre') === 'solve'
  const solver = layoutKind
  const text = {
    title: String(inputs['layout.title'] ?? ''),
    subtitle: String(inputs['layout.subtitle'] ?? ''),
    body: String(inputs['layout.body'] ?? ''),
    meta: String(inputs['layout.meta'] ?? ''),
  }
  const scaled = (b: Box): Box => ({ x: b.x * k, y: b.y * k, w: b.w * k, h: b.h * k })
  const base: LayoutProblem = {
    width: Math.round(canvas.width * k),
    height: Math.round(canvas.height * k),
    margin: Math.round(num(parameters['layout.margin'], 0.06) * REF),
    columns: num(parameters['layout.columns'], 6),
    rows: num(parameters['layout.rows'], 8),
    textSize,
    // Solved art: the art size is a share of the type area (its square, as a scale is a length).
    imageShare: Math.min(0.8, Math.max(0.3, artScale * artScale)),
    // Rounded, so a thumbnail (whose content box rounds differently) solves the same problem.
    photoAspect: Math.round((canvas.content.w / canvas.content.h) * 100) / 100,
    subjectCentre: { x: 0.5, y: 0.5 },
    text,
    measure,
  }

  // Centred art: the tool draws on a smaller canvas of the same shape (its own margins included), set
  // in the middle of the page, and the engine sets only the type around it. Solved art: the engine
  // places the art's box with the type, on one grid, and the tool draws edge to edge in that box.
  // Either way the tool's own caption is turned off: the layout's text replaces it.
  let problem = base
  let set: ReturnType<typeof solveLayouts> = []
  let frame: Box
  let innerCanvas: ToolRunRequest['canvas']
  if (solveArt) {
    set = solveLayouts(base, solver)
    const box = layoutForSeed(set, num(parameters['layout.pick'], 1)).boxes.photo ?? contentBox(base)
    frame = { x: Math.round(box.x / k), y: Math.round(box.y / k), w: Math.round(box.w / k), h: Math.round(box.h / k) }
    innerCanvas = { width: frame.w, height: frame.h, content: { x: 0, y: 0, w: frame.w, h: frame.h } }
  } else {
    // Edge-to-edge art is drawn a little smaller, so it takes the room other tools' content boxes do.
    const frameScale = FULL_BLEED.has(tool.id) ? artScale * (canvas.content.w / canvas.width) : artScale
    const w = Math.round(canvas.width * frameScale)
    const h = Math.round(canvas.height * frameScale)
    frame = { x: Math.round((canvas.width - w) / 2), y: Math.round((canvas.height - h) / 2), w, h }
    const fk = frame.w / canvas.width
    innerCanvas = {
      width: frame.w,
      height: frame.h,
      content: { x: canvas.content.x * fk, y: canvas.content.y * fk, w: canvas.content.w * fk, h: canvas.content.h * fk },
    }
  }
  const inner = tool.run({ ...request, canvas: innerCanvas, inputs: { ...inputs, [CAPTION_INPUT.id]: '-' } })

  // The tool's occupancy is in frame coordinates. A tool that reports none covers its content box,
  // or its whole frame when it paints edge to edge.
  const occupancy = createOccupancy(canvas.width, canvas.height)
  const artBox: Box = FULL_BLEED.has(tool.id) || solveArt
    ? { ...frame }
    : { x: frame.x + innerCanvas.content.x, y: frame.y + innerCanvas.content.y, w: innerCanvas.content.w, h: innerCanvas.content.h }
  if (inner.occupancy) {
    const { cols, rows, cell, data } = inner.occupancy
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const value = data[r * cols + c]
        if (value > 0) stampRect(occupancy, frame.x + c * cell, frame.y + r * cell, cell, cell, value)
      }
    }
  } else {
    stampRect(occupancy, artBox.x, artBox.y, artBox.w, artBox.h)
  }
  const ink = inkIndex(occupancy)

  if (!solveArt) {
    problem = {
      ...base,
      photoAspect: artBox.w / artBox.h,
      art: {
        box: scaled(artBox),
        // Overprint lets the text over the art; avoid keeps it clear of every inked cell by the gaps.
        clear: mode === 'overprint' ? undefined : (b, gap, gapX) => ink.count((b.x - gapX) / k, (b.y - gap) / k, (b.w + 2 * gapX) / k, (b.h + 2 * gap) / k) === 0,
        key: `${ink.key}|${fmt(artBox.x)},${fmt(artBox.y)},${fmt(artBox.w)},${fmt(artBox.h)}`,
      },
    }
    set = solveLayouts(problem, solver)
  }
  const layout = layoutForSeed(set, num(parameters['layout.pick'], 1))

  // Text over the art (overprint, or a fallback with no room left) gets a halo in the ground colour.
  const textBoxes = (['head', 'body', 'meta'] as const).map((role) => layout.boxes[role]).filter((b): b is Box => !!b)
  let inked = 0
  let cells = 0
  for (const b of textBoxes) {
    inked += ink.count(b.x / k, b.y / k, b.w / k, b.h / k)
    cells += ink.area(b.x / k, b.y / k, b.w / k, b.h / k)
  }
  const overlap = cells ? inked / cells : 0
  const kit = new TextKit(faces)
  kit.qa = layoutQa.records
  const halo = mode === 'overprint' ? overlap > 0 : Boolean(layout.over)
  const type = drawLayoutText(kit, problem, layout, k, { ink: readableInk(palette.ink, palette.background), accent: palette.accent ?? palette.ink, ground: palette.background }, halo)

  let gridSvg = ''
  if (parameters['layout.showGrid'] === true) {
    // The modules of the chosen column count, and the baseline grid as fainter hairlines.
    const c = contentBox(problem)
    const grid = pageGrid(problem)
    const modules: string[] = []
    for (let i = 0; i + 1 < grid.columnLines.length; i += 1) {
      const x = grid.colX(grid.columnLines[i]) / k
      const w = grid.spanW(grid.columnLines[i], grid.columnLines[i + 1]) / k
      for (let row = 0; row < problem.rows; row += 1) {
        const y = grid.rowY(row) / k
        modules.push(`M${fmt(x)} ${fmt(y)}h${fmt(w)}v${fmt(grid.rowH / k)}h${fmt(-w)}Z`)
      }
    }
    const baselines: string[] = []
    for (let y = c.y; y <= c.y + c.h + 0.5; y += grid.lead) baselines.push(`M${fmt(c.x / k)} ${fmt(y / k)}h${fmt(c.w / k)}`)
    const stroke = `stroke="${palette.secondary ?? palette.ink}" stroke-width="${fmt(Math.max(1, s / 1200))}"`
    gridSvg = `<path d="${baselines.join('')}" fill="none" ${stroke} stroke-opacity="0.15" />\n<path d="${modules.join('')}" fill="none" ${stroke} stroke-opacity="0.45" />`
  }

  const label = [text.title, text.subtitle].filter((part) => part.trim()).join(' — ')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}" role="img" aria-label="${escapeXml(label || tool.name)}">
<defs>${kit.defs()}</defs>
<rect width="100%" height="100%" fill="${palette.background}" />
${inner.svg.replace(/^\s*<svg /, `<svg x="${frame.x}" y="${frame.y}" `)}
${gridSvg}
${type}
</svg>`

  // The typeset poster is one SVG: the art's canvas draw list (Photo Glyph) would show it without
  // its text, so it is dropped and the stage shows the SVG.
  const art = { ...withoutOccupancy(inner) }
  delete art.scene
  return {
    ...art,
    svg,
    width: canvas.width,
    height: canvas.height,
    stats: {
      ...inner.stats,
      svgBytes: svg.length,
      layoutVersion: TYPE_LAYOUT_VERSION,
      layoutBlocks: textBoxes.length,
      layoutOverlap: Number(overlap.toFixed(3)),
      layoutOverflow: 0,
      layoutCols: problem.columns,
      layoutRows: problem.rows,
      layoutIndex: set.indexOf(layout) + 1,
      layoutCount: set.length,
      layoutHead: HEAD_CODES[layout.head ?? 'line'],
      layoutSolver: SOLVER_CODES[layout.solver],
    },
  }
}

/**
 * A poster structure: the tool draws at the full canvas, its ink box is fitted into the structure's art box
 * (it may grow past the page, cropped by its edge, or sit in front of the title), and the type is set from
 * the plan. Art that fills its box (a photo, a wall of signs) stays behind the type, which gets a halo.
 */
function runPoster(tool: ToolDefinition, request: ToolRunRequest, textSize: number, displayFrom: number): ToolOutput {
  const { canvas, parameters, inputs, palette } = request
  const k = REF / Math.min(canvas.width, canvas.height)
  const faces = layoutFaces('hei', displayFrom)
  const measure = faceMeasure('hei', displayFrom)
  if (!faces || !measure) return withoutOccupancy(tool.run(request))
  const inner = tool.run({ ...request, inputs: { ...inputs, [CAPTION_INPUT.id]: '-' } })

  // The art's ink box (canvas px) and how much of it is inked.
  let ink: Box = FULL_BLEED.has(tool.id) ? { x: 0, y: 0, w: canvas.width, h: canvas.height } : { ...canvas.content }
  let density = 1
  if (inner.occupancy) {
    const { cols, rows, cell, data } = inner.occupancy
    let [c0, r0, c1, r1, inked] = [cols, rows, -1, -1, 0]
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        if (data[r * cols + c] <= 0) continue
        inked += 1
        c0 = Math.min(c0, c)
        c1 = Math.max(c1, c)
        r0 = Math.min(r0, r)
        r1 = Math.max(r1, r)
      }
    }
    if (c1 >= c0 && r1 >= r0) {
      ink = { x: c0 * cell, y: r0 * cell, w: Math.min(canvas.width, (c1 + 1) * cell) - c0 * cell, h: Math.min(canvas.height, (r1 + 1) * cell) - r0 * cell }
      density = inked / ((c1 - c0 + 1) * (r1 - r0 + 1))
    }
  }
  const block = density > 0.62

  const text = {
    title: String(inputs['layout.title'] ?? ''),
    subtitle: String(inputs['layout.subtitle'] ?? ''),
    body: String(inputs['layout.body'] ?? ''),
    meta: String(inputs['layout.meta'] ?? ''),
  }
  const kit = new TextKit(faces)
  kit.qa = layoutQa.records
  const index = (Math.max(1, Math.round(num(parameters['layout.pick'], 1))) - 1) % POSTER_PICKS
  // The picked structure, or the next one that meets the hard rules for this text and page.
  const { plan, structure, mirror } = choosePoster(index, {
    width: canvas.width * k,
    height: canvas.height * k,
    margin: Math.round(num(parameters['layout.margin'], 0.06) * REF),
    body: textSize * REF,
    text,
    kit,
    measure,
  })

  // Fit the ink box into the plan's art box (contain), at its anchors.
  const target = { x: plan.art.box.x / k, y: plan.art.box.y / k, w: Math.max(1, plan.art.box.w / k), h: Math.max(1, plan.art.box.h / k) }
  let scale = Math.min(target.w / Math.max(1, ink.w), target.h / Math.max(1, ink.h))
  const place = (s: number) => ({ x: target.x + plan.art.ax * (target.w - ink.w * s), y: target.y + plan.art.ay * (target.h - ink.h * s) })
  // The inked cells (canvas px of the tool's render), or the ink box when the tool reports none.
  const inked: Box[] = []
  if (inner.occupancy) {
    const { cols, rows, cell, data } = inner.occupancy
    for (let r = 0; r < rows; r += 1) for (let c = 0; c < cols; c += 1) if (data[r * cols + c] > 0) inked.push({ x: c * cell, y: r * cell, w: cell, h: cell })
  }
  if (!inked.length) inked.push(ink)
  const onPage = (s: number) => {
    const { x: ox, y: oy } = place(s)
    let shown = 0
    let total = 0
    for (const b of inked) {
      const x0 = ox + (b.x - ink.x) * s
      const y0 = oy + (b.y - ink.y) * s
      const w = Math.max(0, Math.min(canvas.width, x0 + b.w * s) - Math.max(0, x0))
      const h = Math.max(0, Math.min(canvas.height, y0 + b.h * s) - Math.max(0, y0))
      shown += w * h
      total += b.w * b.h * s * s
    }
    return total > 0 ? shown / total : 1
  }
  // A crop shows the object, not a corner of it: at least two thirds of its ink stays on the page.
  for (let step = 0; step < 30 && onPage(scale) < 2 / 3; step += 1) scale *= 0.95
  const { x: placedX, y: placedY } = place(scale)
  const ground = `<rect width="100%" height="100%" fill="${palette.background}" />`
  const artSvg = `<g transform="translate(${fmt(placedX - ink.x * scale)} ${fmt(placedY - ink.y * scale)}) scale(${scale.toFixed(5)})">${inner.svg.replace(ground, '').replace(/^\s*<svg /, '<svg x="0" y="0" ')}</g>`
  const front = plan.front && !block
  const colours = { ink: palette.ink, accent: readableAccent(palette.accent ?? palette.ink, palette.ink, palette.background), text: readableInk(palette.ink, palette.background) }
  let type = drawPosterType(kit, plan, colours)
  const artBox = { x: placedX, y: placedY, w: ink.w * scale, h: ink.h * scale }
  const textRuns = plan.runs.filter((run) => run.kind !== 'rule')
  const overlapping = textRuns.some((run) => overlaps({ x: run.x / k, y: run.y / k, w: run.w / k, h: run.h / k }, artBox, 0))
  const halo = !front && block && overlapping
  const missing = posterMissing(kit, plan)
  layoutQa.poster?.({ structure, mirror, k, plan, ink, placed: artBox, scale, occupancy: inner.occupancy, block, front, halo, missing })
  if (halo) {
    // Type over a filled picture: a halo in the ground colour under the glyphs (em/1000 units, 0.16 em).
    const glyphs = drawPosterType(kit, { ...plan, runs: textRuns }, colours)
    type = `<g stroke="${palette.background}" stroke-width="160" stroke-linejoin="round" aria-hidden="true">${glyphs}</g>\n${type}`
  }
  const typeSvg = `<g transform="scale(${(1 / k).toFixed(6)})">${type}</g>`
  const label = [text.title, text.subtitle].filter((part) => part.trim()).join(' — ')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}" role="img" aria-label="${escapeXml(label || tool.name)}">
<defs>${kit.defs()}</defs>
${ground}
${front ? `${typeSvg}\n${artSvg}` : `${artSvg}\n${typeSvg}`}
</svg>`
  const art = { ...withoutOccupancy(inner) }
  delete art.scene
  return {
    ...art,
    svg,
    width: canvas.width,
    height: canvas.height,
    stats: {
      ...inner.stats,
      svgBytes: svg.length,
      layoutVersion: TYPE_LAYOUT_VERSION,
      layoutBlocks: textRuns.length,
      layoutOverlap: 0,
      layoutOverflow: 0,
      layoutIndex: index + 1,
      layoutCount: POSTER_PICKS,
      layoutStructure: POSTER_STRUCTURES.indexOf(structure) + 1,
      // Characters no face has: they would be drawn as nothing, so the studio can warn.
      layoutMissingGlyphs: missing.length,
      layoutSolver: SOLVER_CODES.poster,
    },
  }
}

/**
 * The art's silhouette on the page (poster px, PAGE on the short side): each column's first and last inked
 * row. From the tool's fine coverage where it has one (within a pixel), otherwise from the grid's cells.
 */
export function artInk(occupancy: Occupancy, canvas: { width: number; height: number }): ArtInk | undefined {
  const c = Math.min(canvas.width, canvas.height) / PAGE
  const [W, H] = [Math.round(canvas.width / c), Math.round(canvas.height / c)]
  const { cols, rows, cell, data, fine } = occupancy
  const top = new Float32Array(W).fill(-1)
  const bottom = new Float32Array(W).fill(-1)
  let [l, r, t, b, n, mx, my] = [Infinity, -Infinity, Infinity, -Infinity, 0, 0, 0]
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const v = data[row * cols + col]
      if (v <= 0) continue
      n += v
      mx += v * (col + 0.5)
      my += v * (row + 0.5)
    }
  }
  if (n <= 0) return undefined
  const inked = (x: number, y: number) => (fine ? fine(x * c, y * c, (x + 1) * c, (y + 1) * c) >= 0.5 : false)
  for (let x = 0; x < W; x += 1) {
    const c0 = Math.max(0, Math.floor((x * c) / cell))
    const c1 = Math.min(cols - 1, Math.floor(((x + 1) * c - 1e-6) / cell))
    let [r0, r1] = [-1, -1]
    for (let row = 0; row < rows; row += 1) {
      let any = false
      for (let col = c0; col <= c1; col += 1) if (data[row * cols + col] > 0) any = true
      if (!any) continue
      if (r0 < 0) r0 = row
      r1 = row
    }
    if (r0 < 0) continue
    let [y0, y1] = [(r0 * cell) / c, Math.min(H, ((r1 + 1) * cell) / c)]
    if (fine) {
      // Inside the grid's first and last inked cells, the first and last inked page row of this column.
      let [first, last] = [-1, -1]
      for (let y = Math.floor(y0); y < Math.ceil(y1); y += 1) {
        if (!inked(x, y)) continue
        if (first < 0) first = y
        last = y
      }
      if (first < 0) continue
      ;[y0, y1] = [first, last + 1]
    }
    top[x] = y0
    bottom[x] = y1
    l = Math.min(l, x)
    r = Math.max(r, x + 1)
    t = Math.min(t, y0)
    b = Math.max(b, y1)
  }
  if (!Number.isFinite(l)) return undefined
  const inks = ({ l: x0, r: x1, t: y0, b: y1 }: { l: number; r: number; t: number; b: number }) => {
    if (x1 <= l || x0 >= r || y1 <= t || y0 >= b) return false
    if (fine) return fine(x0 * c, y0 * c, x1 * c, y1 * c) > 0
    for (let row = Math.max(0, Math.floor((y0 * c) / cell)); row < Math.min(rows, Math.ceil((y1 * c) / cell)); row += 1) {
      for (let col = Math.max(0, Math.floor((x0 * c) / cell)); col < Math.min(cols, Math.ceil((x1 * c) / cell)); col += 1) if (data[row * cols + col] > 0) return true
    }
    return false
  }
  return { l, r, t, b, top, bottom, n: (n * cell * cell) / (c * c), mx: ((mx / n) * cell) / c, my: ((my / n) * cell) / c, inks }
}

/**
 * A picture poster (type/picture.ts, docs/LAYOUT_OPTICAL.md): the tool's art and an interlocked lockup set against
 * the paper. The lockup is solved at the type area's width and the art grows until the pair fills the type
 * area, a section step between their nearest facing ink. Nothing when the page leaves the pair no room.
 */
function runPicture(tool: ToolDefinition, request: ToolRunRequest): ToolOutput | undefined {
  const { canvas, parameters, inputs, palette } = request
  if (TYPE_FACES.interlock.some((name) => !getFace(name))) return undefined
  const inner = tool.run({ ...request, inputs: { ...inputs, [CAPTION_INPUT.id]: '-' } })
  // Art that fills its canvas has no silhouette to set type against.
  if (!inner.occupancy || FULL_BLEED.has(tool.id)) return undefined
  const ink = artInk(inner.occupancy, canvas)
  if (!ink) return undefined
  const c = Math.min(canvas.width, canvas.height) / PAGE
  const page = { width: Math.round(canvas.width / c), height: Math.round(canvas.height / c) }
  const fields = {
    title: String(inputs['layout.title'] ?? ''),
    subtitle: String(inputs['layout.subtitle'] ?? ''),
    body: String(inputs['layout.body'] ?? ''),
    meta: String(inputs['layout.meta'] ?? ''),
  }
  const colours = { ink: palette.ink, accent: readableAccent(palette.accent ?? palette.ink, palette.ink, palette.background), text: readableInk(palette.ink, palette.background) }
  const margin = Math.round(num(parameters['layout.margin'], 0.06) * PAGE)
  const picture = picturePoster(fields, page, margin, num(parameters['layout.pick'], 1), ink, colours, pick(parameters['layout.face'], STYLE_NAMES, 'auto'), pick(parameters['layout.marks'], MARK_NAMES, 'none'), parameters['layout.corners'] === 'on', parameters['layout.surround'] === 'curve' ? 'curve' : parameters['layout.surround'] === 'diagonal' ? 'diagonal' : parameters['layout.surround'] === 'edge' ? 'edge' : parameters['layout.surround'] === 'half' ? 'half' : parameters['layout.surround'] === 'on')
  if (!picture) return undefined
  const { art } = picture.poster
  const ground = `<rect width="100%" height="100%" fill="${palette.background}" />`
  const artSvg = `<g transform="translate(${fmt((art.x - ink.l * art.q) * c)} ${fmt((art.y - ink.t * art.q) * c)}) scale(${art.q.toFixed(5)})">${inner.svg.replace(ground, '').replace(/^\s*<svg /, '<svg x="0" y="0" ')}</g>`
  const label = [fields.title, fields.subtitle].filter((part) => part.trim()).join(' — ')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}" role="img" aria-label="${escapeXml(label || tool.name)}">
<defs>${picture.defs}</defs>
${ground}
${artSvg}
<g transform="scale(${c.toFixed(6)})">${picture.svg}</g>
</svg>`
  layoutQa.picture?.({ k: c, picture, ink, fine: Boolean(inner.occupancy.fine), artSvg })
  const rest = { ...withoutOccupancy(inner) }
  delete rest.scene
  delete rest.inBand
  return {
    ...rest,
    svg,
    width: canvas.width,
    height: canvas.height,
    stats: {
      ...inner.stats,
      svgBytes: svg.length,
      layoutVersion: TYPE_LAYOUT_VERSION,
      layoutBlocks: picture.poster.runs.length,
      layoutOverlap: 0,
      layoutOverflow: 0,
      layoutIndex: ((Math.max(1, Math.round(num(parameters['layout.pick'], 1))) - 1) % picture.count) + 1,
      layoutCount: picture.count,
      layoutMissingGlyphs: picture.missing.length,
      layoutSolver: SOLVER_CODES.picture,
    },
  }
}

/**
 * A lockup on a picture that fills the page with lines (type/over.ts): the picture keeps the whole page, the
 * lockup hangs on the type area where it covers the least of the lines, with a tight step of paper around
 * every glyph. Nothing for a picture that says nothing of its lines (a wall of signs, filled bands).
 */
function runOver(tool: ToolDefinition, request: ToolRunRequest): ToolOutput | undefined {
  const { canvas, parameters, inputs, palette } = request
  if (!FULL_BLEED.has(tool.id) || TYPE_FACES.interlock.some((name) => !getFace(name))) return undefined
  const c = Math.min(canvas.width, canvas.height) / PAGE
  const page = { width: Math.round(canvas.width / c), height: Math.round(canvas.height / c) }
  const fields = {
    title: String(inputs['layout.title'] ?? ''),
    subtitle: String(inputs['layout.subtitle'] ?? ''),
    body: String(inputs['layout.body'] ?? ''),
    meta: String(inputs['layout.meta'] ?? ''),
  }
  const colours = { ink: palette.ink, accent: readableAccent(palette.accent ?? palette.ink, palette.ink, palette.background), text: readableInk(palette.ink, palette.background), ground: palette.background }
  const margin = Math.round(num(parameters['layout.margin'], 0.06) * PAGE)
  // The picture, drawn with its body in a band of the page: the lines still run to every edge.
  const drawn = new Map<string, ToolOutput>()
  const draw = (body: OverBody) => {
    const key = `${Math.round(body.t)}-${Math.round(body.b)}`
    let output = drawn.get(key)
    if (!output) {
      output = tool.run({ ...request, canvas: { ...canvas, body: { x: margin * c, y: body.t * c, w: (page.width - 2 * margin) * c, h: (body.b - body.t) * c }, bodyGap: STEP.section * c }, inputs: { ...inputs, [CAPTION_INPUT.id]: '-' } })
      drawn.set(key, output)
    }
    return output
  }
  const over = overPoster(fields, page, margin, num(parameters['layout.pick'], 1), (body) => draw(body).lineField, c, colours, pick(parameters['layout.face'], STYLE_NAMES, 'auto'), pick(parameters['layout.marks'], MARK_NAMES, 'none'))
  if (!over) return undefined
  const inner = draw(over.poster.body)
  if (!inner.lineField && !inner.inBand) return undefined
  const artSvg = inner.svg.replace(/^\s*<svg /, '<svg x="0" y="0" ')
  const label = [fields.title, fields.subtitle].filter((part) => part.trim()).join(' — ')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}" role="img" aria-label="${escapeXml(label || tool.name)}">
<defs>${over.defs}</defs>
${artSvg}
<g transform="scale(${c.toFixed(6)})">${inner.lineField ? over.halo : ''}
${over.svg}</g>
</svg>`
  layoutQa.over?.({ k: c, over, artSvg, field: inner.lineField })
  const rest = { ...withoutOccupancy(inner) }
  delete rest.scene
  delete rest.inBand
  return {
    ...rest,
    svg,
    width: canvas.width,
    height: canvas.height,
    stats: {
      ...inner.stats,
      svgBytes: svg.length,
      layoutVersion: TYPE_LAYOUT_VERSION,
      layoutBlocks: over.poster.runs.length,
      layoutOverlap: Number(over.poster.covered.toFixed(3)),
      layoutOverflow: 0,
      layoutIndex: ((Math.max(1, Math.round(num(parameters['layout.pick'], 1))) - 1) % over.count) + 1,
      layoutCount: over.count,
      layoutMissingGlyphs: over.missing.length,
      layoutSolver: SOLVER_CODES.over,
    },
  }
}

/** The picture's coverage in 2 px cells of the page at scale 1 (cut.ts): from the tool's fine coverage, else its grid. */
export function artMask(occupancy: Occupancy, canvas: { width: number; height: number }, ink: ArtInk): ArtMask {
  const c = Math.min(canvas.width, canvas.height) / PAGE
  const cell = 2
  const [cols, rows] = [Math.ceil(canvas.width / c / cell), Math.ceil(canvas.height / c / cell)]
  const data = new Uint8Array(cols * rows)
  const { fine } = occupancy
  for (let row = Math.max(0, Math.floor(ink.t / cell)); row < Math.min(rows, Math.ceil(ink.b / cell)); row += 1) {
    for (let col = Math.max(0, Math.floor(ink.l / cell)); col < Math.min(cols, Math.ceil(ink.r / cell)); col += 1) {
      const [x0, y0] = [col * cell * c, row * cell * c]
      const value = fine
        ? fine(x0, y0, x0 + cell * c, y0 + cell * c)
        : occupancy.data[Math.min(occupancy.rows - 1, Math.floor((y0 + (cell * c) / 2) / occupancy.cell)) * occupancy.cols + Math.min(occupancy.cols - 1, Math.floor((x0 + (cell * c) / 2) / occupancy.cell))]
      data[row * cols + col] = Math.round(255 * Math.min(1, Math.max(0, value)))
    }
  }
  return { cell, cols, rows, data }
}

/**
 * A poster whose picture cuts into the type or the page (type/cut.ts, docs/LAYOUT_OPTICAL.md): `behind` sets
 * a short title behind the art, `crop` hangs a lockup top left and bleeds the art off the right and bottom
 * edges. Nothing when the rules leave no poster.
 */
function runCut(tool: ToolDefinition, request: ToolRunRequest, kind: CutKind): ToolOutput | undefined {
  const { canvas, parameters, inputs, palette } = request
  const style = pick(parameters['layout.face'], STYLE_NAMES, 'auto')
  if ([...TYPE_FACES.interlock, ...interlockFaces(style)].some((name) => !getFace(name))) return undefined
  const inner = tool.run({ ...request, inputs: { ...inputs, [CAPTION_INPUT.id]: '-' } })
  if (!inner.occupancy || FULL_BLEED.has(tool.id)) return undefined
  const ink = artInk(inner.occupancy, canvas)
  if (!ink) return undefined
  const c = Math.min(canvas.width, canvas.height) / PAGE
  const page = { width: Math.round(canvas.width / c), height: Math.round(canvas.height / c) }
  const fields = {
    title: String(inputs['layout.title'] ?? ''),
    subtitle: String(inputs['layout.subtitle'] ?? ''),
    body: String(inputs['layout.body'] ?? ''),
    meta: String(inputs['layout.meta'] ?? ''),
  }
  const colours = { ink: palette.ink, accent: readableAccent(palette.accent ?? palette.ink, palette.ink, palette.background), text: readableInk(palette.ink, palette.background) }
  const margin = Math.round(num(parameters['layout.margin'], 0.06) * PAGE)
  const mask = artMask(inner.occupancy, canvas, ink)
  const cut = cutPoster(kind, fields, page, margin, num(parameters['layout.pick'], 1), ink, mask, colours, style, pick(parameters['layout.marks'], MARK_NAMES, 'none'))
  if (!cut) return undefined
  const { art, front } = cut.poster
  const ground = `<rect width="100%" height="100%" fill="${palette.background}" />`
  const artSvg = `<g transform="translate(${fmt((art.x - ink.l * art.q) * c)} ${fmt((art.y - ink.t * art.q) * c)}) scale(${art.q.toFixed(5)})">${inner.svg.replace(ground, '').replace(/^\s*<svg /, '<svg x="0" y="0" ')}</g>`
  const typeSvg = `<g transform="scale(${c.toFixed(6)})">${cut.svg}</g>`
  const label = [fields.title, fields.subtitle].filter((part) => part.trim()).join(' — ')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}" role="img" aria-label="${escapeXml(label || tool.name)}">
<defs>${cut.defs}</defs>
${ground}
${front ? `${typeSvg}\n${artSvg}` : `${artSvg}\n${typeSvg}`}
</svg>`
  layoutQa.cut?.({ k: c, cut, ink, mask, fine: Boolean(inner.occupancy.fine), artSvg })
  const rest = { ...withoutOccupancy(inner) }
  delete rest.scene
  delete rest.inBand
  return {
    ...rest,
    svg,
    width: canvas.width,
    height: canvas.height,
    stats: {
      ...inner.stats,
      svgBytes: svg.length,
      layoutVersion: TYPE_LAYOUT_VERSION,
      layoutBlocks: cut.poster.runs.length,
      layoutOverlap: 0,
      layoutOverflow: 0,
      layoutIndex: ((Math.max(1, Math.round(num(parameters['layout.pick'], 1))) - 1) % cut.count) + 1,
      layoutCount: cut.count,
      layoutMissingGlyphs: cut.missing.length,
      layoutSolver: SOLVER_CODES[kind],
    },
  }
}

/**
 * A type-only poster (docs/LAYOUT_OPTICAL.md): no art, the text set as one lockup solved on its glyphs'
 * ink. The tool runs only for its stats; the page is the palette's ground and the type.
 */
function runTypePoster(tool: ToolDefinition, request: ToolRunRequest, kind: TypePosterKind): ToolOutput {
  const { canvas, parameters, inputs, palette } = request
  if (TYPE_FACES[kind].some((name) => !getFace(name))) return withoutOccupancy(tool.run(request))
  const fields = {
    title: String(inputs['layout.title'] ?? ''),
    subtitle: String(inputs['layout.subtitle'] ?? ''),
    body: String(inputs['layout.body'] ?? ''),
    meta: String(inputs['layout.meta'] ?? ''),
  }
  const colours = { ink: palette.ink, accent: readableAccent(palette.accent ?? palette.ink, palette.ink, palette.background), text: readableInk(palette.ink, palette.background) }
  const poster = typePoster(kind, fields, canvas.width / canvas.height, num(parameters['layout.pick'], 1), colours, pick(parameters['layout.ladder'], LADDER_NAMES, 'golden'), pick(parameters['layout.pairing'], PAIRING_NAMES, 'songItalic'), pick(parameters['layout.face'], STYLE_NAMES, 'auto'), pick(parameters['layout.marks'], MARK_NAMES, 'none'), pick(parameters['layout.titleFrame'], FRAME_NAMES, 'off'), Math.round(num(parameters['layout.margin'], 0.06) * PAGE), pick(parameters['layout.turn'], TURN_NAMES, 'off'), pick(parameters['layout.turnText'], [...TURN_TEXTS], 'name'))
  const inner = tool.run({ ...request, inputs: { ...inputs, [CAPTION_INPUT.id]: '-' } })
  if (!poster) return withoutOccupancy(inner)
  const k = Math.min(canvas.width, canvas.height) / PAGE
  const label = [fields.title, fields.subtitle].filter((part) => part.trim()).join(' — ')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}" role="img" aria-label="${escapeXml(label || tool.name)}">
<defs>${poster.defs}</defs>
<rect width="100%" height="100%" fill="${palette.background}" />
<g transform="scale(${k.toFixed(6)})">${poster.svg}</g>
</svg>`
  layoutQa.type?.({ kind, k, poster })
  const art = { ...withoutOccupancy(inner) }
  delete art.scene
  return {
    ...art,
    svg,
    width: canvas.width,
    height: canvas.height,
    stats: {
      ...inner.stats,
      svgBytes: svg.length,
      layoutVersion: TYPE_LAYOUT_VERSION,
      layoutBlocks: poster.layout.runs.length,
      layoutOverlap: 0,
      layoutOverflow: 0,
      layoutIndex: ((Math.max(1, Math.round(num(parameters['layout.pick'], 1))) - 1) % poster.count) + 1,
      layoutCount: poster.count,
      layoutMissingGlyphs: poster.missing.length,
      layoutSolver: SOLVER_CODES[kind],
    },
  }
}

/** Ready-made layout presets per tool, so each tool shows a typeset poster in one click. */
const LAYOUT_PRESETS: Record<string, ToolPreset[]> = {
  'glyph-fill': [
    {
      id: 'layout-forest',
      label: '版式 · 森林笔记',
      inputs: {
        container: '森',
        fill: '木',
        'layout.title': '森林笔记',
        'layout.subtitle': 'Notes from a forest of characters',
        'layout.body': '三个木叠成一片林。我们把字的轮廓当作容器，再用更小的字把它填满：字里有字，林中有木。',
        'layout.meta': 'ATOM63 · 字符变图案',
      },
      parameters: { 'glyph.detail': 40, 'glyph.fillScale': 0.95, 'glyph.mode': 'coverage', 'palette.preset': 'paper-moss', 'layout.mode': 'avoid', 'layout.pick': 1 },
    },
  ],
  'photo-glyph': [
    {
      id: 'layout-lamp-wrap',
      label: '版式 · 台灯',
      inputs: {
        subject: 'sample:table-lamp',
        fill: '光',
        'layout.title': '灯下',
        'layout.subtitle': 'Under the lamp',
        'layout.body': '夜里只留一盏台灯。光落在桌面上，形成一个温暖的圆，字就从这个圆里长出来。正文沿着灯的轮廓一行一行绕开，像光绕过物体留下的影子。',
        'layout.meta': 'ATOM63 · 照片字形',
      },
      parameters: { 'photo.detail': 30, 'photo.fillScale': 1.05, 'photo.mode': 'tone', 'photo.region': 'subject', 'photo.colour': 'photo', 'palette.preset': 'studio-white', 'layout.mode': 'avoid', 'layout.pick': 2 },
    },
  ],
  'image-stretch': [
    {
      id: 'layout-chair',
      label: '版式 · 椅子竖排（网格）',
      inputs: {
        subject: 'sample:chair',
        'layout.title': '一把椅子的时间',
        'layout.subtitle': 'A chair, pulled through time',
        'layout.body': '把椅子切成格子，挑一些格子沿一条像素缝拉长。拉长的部分像时间的残影，椅子本身还站在原地。',
        'layout.meta': 'ATOM63 · 图像拉伸',
      },
      parameters: { 'stretch.depth': 5, 'stretch.share': 0.55, 'stretch.reach': 0.8, 'stretch.direction': 0.85, 'stretch.overlay': 'marks', 'palette.preset': 'paper-moss', 'layout.mode': 'avoid', 'layout.pick': 2, 'layout.columns': 6 },
    },
  ],
  'sign-wall': [
    {
      id: 'layout-sign-street',
      label: '版式 · 街招拼字',
      inputs: {
        'layout.title': '一条街的招牌',
        'layout.subtitle': 'Signs of an ordinary street',
        'layout.body': '每块招牌都是一家人的名字。把它们挂满一面墙，字和字挤在一起，像夜里走过的那条街。',
        'layout.meta': 'ATOM63 · 店招墙',
      },
      parameters: { 'layout.mode': 'avoid', 'layout.pick': 2, 'layout.artScale': 0.66 },
    },
  ],
  contour: [
    {
      id: 'layout-contour-song',
      label: '版式 · 等高宋体',
      inputs: {
        'layout.title': '山在纸上',
        'layout.subtitle': 'Mountains drawn as lines',
        'layout.body': '把一张照片的明暗当作海拔，每隔一段画一条线。线越密的地方越陡，空白的地方是平地。',
        'layout.meta': 'ATOM63 · 等高线',
      },
      parameters: { 'layout.mode': 'avoid', 'layout.pick': 1 },
    },
  ],
  'region-pattern': [
    {
      id: 'layout-region-wrap',
      label: '版式 · 图案分区',
      inputs: {
        'layout.title': '分区 Pattern',
        'layout.subtitle': 'One picture, many patterns',
        'layout.body': '按颜色把画面切成几块，每块填进不同的图案。正文沿着轮廓绕开，留出呼吸的空白。',
        'layout.meta': 'ATOM63 · 图案分区',
      },
      parameters: { 'layout.mode': 'avoid', 'layout.pick': 3 },
    },
  ],
  'subject-mask': [
    {
      id: 'layout-pendant-overprint',
      label: '版式 · 吊灯叠印',
      inputs: {
        subject: 'sample:pendant',
        'layout.title': 'PENDANT 吊灯',
        'layout.subtitle': 'A study of one lamp',
        'layout.body': '一盏吊灯，从白底照片里抠出来，放回网格。标题压在主体上，用底色描一圈细边，保证在任何图上都读得清。',
        'layout.meta': 'ATOM63 · 主体抠图',
      },
      parameters: { 'mask.view': 'cutout', 'palette.preset': 'signal-blue', 'layout.mode': 'overprint', 'layout.pick': 1 },
    },
    {
      // What the retired Layout Solver procedure did: the photo's box is solved with the type.
      id: 'layout-solve',
      label: '版式 · 求解图文',
      inputs: { subject: 'sample:chair' },
      parameters: { 'mask.view': 'cutout', 'layout.mode': 'avoid', 'layout.solver': 'grid', 'layout.art': 'solve', 'layout.artScale': 0.7 },
    },
  ],
}

/** Adds the Type Layout layer (inputs, parameters, presets) to a tool. Off by default. */
export function withTypeLayout(tool: ToolDefinition): ToolDefinition {
  return {
    ...tool,
    prepareFor(parameters, loadAsset, inputs) {
      const faces = facesFor(tool, parameters)
      // The page's text says which characters the faces must have: a Traditional title loads the Traditional glyphs.
      const text = LAYOUT_INPUTS.map((input) => inputs?.[input.id] ?? '').join('')
      const pending = [tool.prepareFor?.(parameters, loadAsset, inputs), loadFaces(faces, loadAsset, text), faces.length ? loadPhrases() : undefined].filter((item) => item !== undefined)
      return pending.length ? Promise.all(pending).then(() => undefined) : undefined
    },
    inputs: [...tool.inputs, ...LAYOUT_INPUTS],
    parameters: [...tool.parameters, ...LAYOUT_PARAMETERS],
    presets: [...tool.presets, ...(LAYOUT_PRESETS[tool.id] ?? [])],
    run: (request) => runWithLayout(tool, request),
    summarize: (stats) => {
      const tiles = tool.summarize?.(stats) ?? []
      if (!stats.layoutVersion) return tiles
      return [...tiles.slice(0, 3), { label: 'layout', value: `${stats.layoutIndex ?? 0} / ${stats.layoutCount ?? 0}` }]
    },
  }
}
