import { renderPost } from '../../engine/post'
import { CAPTION_INPUT, captionLine, captionShown, captionTitle } from '../annotation'
import { getGlyphFont, loadGlyphFaces, loadGlyphFont, type GlyphFace, type GlyphFont } from '../glyph-fill/font'
import { photoPalettes } from '../image/palettes'
import { getToolImage, loadSampleImages, SAMPLE_IMAGES } from '../image/store'
import { placeSubject, type Placement, type Rect } from '../image-stretch/engine'
import { resolveSubject, type ResolvedSubject } from '../mask'
import { subjectFrame } from '../photo-slice/engine'
import { PALETTE_PARAMETER } from '../request'
import type { ToolDefinition, ToolInputValues, ToolOutput, ToolRunRequest } from '../types'
import { signColours, textColour, type ColourSource } from './colours'
import { nodeDraws, splitArea, type SplitSettings, type SignCell } from './layout'
import { buildNameBook, parseWords, pickName, subLineText, type NameBook, type SubLine } from './names'
import { fitLine, renderPlaced, type PlacedGlyph, type PlacedRun } from './text'

const LAYOUTS = ['split', 'front', 'fill'] as const
const SUBS: SubLine[] = ['none', 'hours', 'address', 'phone']
const SOURCES: ColourSource[] = ['photo', 'street', 'palette']
const TYPES = ['mix', 'sans', 'song'] as const
type SignType = (typeof TYPES)[number]
/** Share of the boards painted in 宋体 when the wall mixes faces, as the reference walls do. */
const SONG_SHARE = 0.38

/** Window on the seed axis (between two seeds) where the next wall pushes the current one out. */
const PUSH: [number, number] = [0.12, 0.88]
type Side = 'left' | 'right' | 'top' | 'bottom'
const SIDES: Side[] = ['right', 'bottom', 'left', 'top']

/**
 * Splits the wall between the outgoing and the incoming wall during a seed transition: the
 * incoming wall enters from `side` and takes share `t` of the wall, squeezing the outgoing one.
 */
function pushAreas(wall: Rect, side: Side, t: number): { out: Rect; in: Rect } {
  if (side === 'left' || side === 'right') {
    const w = wall.w * t
    const incoming = side === 'left' ? { x: wall.x, y: wall.y, w, h: wall.h } : { x: wall.x + wall.w - w, y: wall.y, w, h: wall.h }
    const outgoing = side === 'left' ? { x: wall.x + w, y: wall.y, w: wall.w - w, h: wall.h } : { x: wall.x, y: wall.y, w: wall.w - w, h: wall.h }
    return { out: outgoing, in: incoming }
  }
  const h = wall.h * t
  const incoming = side === 'top' ? { x: wall.x, y: wall.y, w: wall.w, h } : { x: wall.x, y: wall.y + wall.h - h, w: wall.w, h }
  const outgoing = side === 'top' ? { x: wall.x, y: wall.y + h, w: wall.w, h: wall.h - h } : { x: wall.x, y: wall.y, w: wall.w, h: wall.h - h }
  return { out: outgoing, in: incoming }
}

function smoothstep(edge0: number, edge1: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/** Share of the canvas height the photo takes in the split layout. */
const SPLIT_PHOTO_SHARE = 0.42

function num(value: unknown, fallback: number) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function pick<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return (options as readonly string[]).includes(String(value)) ? (value as T) : fallback
}

function fmt(value: number, digits = 2) {
  return Number(value.toFixed(digits)).toString()
}

/** The subject word: the first typed word, else the Chinese part of the sample label, else 杂货. */
function subjectWords(inputs: ToolInputValues) {
  const typed = parseWords(inputs.words ?? '')
  if (typed.length > 0) return { subject: typed[0], extra: typed.slice(1) }
  const image = getToolImage(inputs.subject)
  const label = image ? (image.key.startsWith('sample:') ? image.label.split(' ')[0] : image.label.replace(/\.[a-z0-9]+$/i, '')) : ''
  const cjk = Array.from(label)
    .filter((char) => /[㐀-鿿]/.test(char))
    .join('')
  return { subject: cjk || '杂货', extra: [] }
}

function touches(a: Rect, b: Rect) {
  const eps = 0.5
  const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > eps
  const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > eps
  return (overlapY && (Math.abs(a.x + a.w - b.x) < eps || Math.abs(b.x + b.w - a.x) < eps)) || (overlapX && (Math.abs(a.y + a.h - b.y) < eps || Math.abs(b.y + b.h - a.y) < eps))
}

interface SignPlan {
  cell: SignCell
  ground: string
  name: string
  vertical: boolean
  rows: number
  nameRect: Rect
  sub?: { text: string; rect: Rect; band?: string }
  ink: string
  subInk: string
  /** 宋体 boards set the name in Noto Serif SC Black and the small line in the serif italic. */
  song: boolean
}

interface NameOption {
  vertical: boolean
  rows: number
  length: number
}

const OPTIONS: NameOption[] = [
  ...[2, 3, 4, 5, 6, 7, 8].map((length) => ({ vertical: false, rows: 1, length })),
  ...[4, 6, 8].map((length) => ({ vertical: false, rows: 2, length })),
  ...[2, 3, 4, 5, 6, 7].map((length) => ({ vertical: true, rows: 1, length })),
]

/**
 * Picks how a name sits in its board: one line, two lines or a vertical column, and how many
 * characters, so each character's box comes closest to this board's taste for condensed or
 * extended letters (`bias`, width / height). The stretch then makes it fit exactly.
 */
function chooseName(book: NameBook, inner: Rect, nameRect: Rect, bias: number) {
  let best: { option: NameOption; score: number } | undefined
  for (const option of OPTIONS) {
    if (!book.byLength.get(option.length)?.length) continue
    const rect = option.vertical ? inner : nameRect
    const perLine = option.vertical ? 1 : Math.ceil(option.length / option.rows)
    const charW = option.vertical ? rect.w : rect.w / perLine
    const charH = option.vertical ? rect.h / option.length : rect.h / option.rows
    const score = Math.abs(Math.log(charW / charH) - Math.log(bias)) + (option.vertical ? 0.2 : 0) + (option.rows > 1 ? 0.7 : 0)
    if (!best || score < best.score) best = { option, score }
  }
  return best?.option
}

function planSigns(cells: SignCell[], book: NameBook, request: ToolRunRequest, structureSeed: number, colours: ReturnType<typeof signColours>, sub: SubLine, type: SignType) {
  const used = new Set<string>()
  const plans: SignPlan[] = []
  const minSub = request.canvas.width * 0.045
  for (const cell of cells) {
    // Every choice here is discrete (colour, name, layout of the name, small line), so it reads
    // the structure seed's draws and the board's reference rect; only the drawn rect and the
    // small-line height move with the seed axis. A choice made from the moving rect would
    // flicker as it crossed its thresholds.
    const d = nodeDraws(structureSeed, undefined, cell.node, 1, 8)
    const [subDraw] = nodeDraws(request.seed, request.seedBlend, cell.node, 2, 1)
    const inset = (rect: Rect) => {
      const pad = Math.max(2, Math.min(rect.w, rect.h) * 0.04)
      return { x: rect.x + pad, y: rect.y + pad, w: rect.w - pad * 2, h: rect.h - pad * 2 }
    }
    const refInner = inset(cell.ref)
    const inner = inset(cell)
    if (refInner.w < 4 || refInner.h < 4 || inner.w < 2 || inner.h < 2) continue

    // Ground: the drawn colour, stepped on until it differs from every board it touches.
    const neighbours = new Set(plans.filter((plan) => touches(plan.cell.ref, cell.ref)).map((plan) => plan.ground))
    let index = Math.floor(d[0] * colours.grounds.length)
    for (let step = 0; step < colours.grounds.length && neighbours.has(colours.grounds[index % colours.grounds.length]); step += 1) index += 1
    const ground = colours.grounds[index % colours.grounds.length]

    const refShare = 0.24
    const hasSub = sub !== 'none' && refInner.h * refShare > minSub * 0.6 && refInner.w > refInner.h * 0.8
    const nameArea = (rect: Rect, share: number) => (hasSub ? { x: rect.x, y: rect.y, w: rect.w, h: rect.h * (1 - share) - rect.h * 0.035 } : rect)
    // Most boards squeeze their letters tall; some stretch them wide.
    const bias = Math.exp(Math.log(0.28) + d[2] ** 1.3 * (Math.log(2.4) - Math.log(0.28)))
    const option = chooseName(book, refInner, nameArea(refInner, refShare), bias)
    if (!option) continue
    const name = pickName(book, option.length, d[3], used)
    if (!name) continue
    used.add(name)
    const subShare = 0.2 + subDraw * 0.08
    const nameRect = nameArea(inner, subShare)

    const ink = textColour(ground, colours, d[1])
    let subPlan: SignPlan['sub']
    let subInk = ink
    if (hasSub && !option.vertical) {
      const rect = { x: inner.x, y: inner.y + inner.h * (1 - subShare), w: inner.w, h: inner.h * subShare }
      // A third of the boards carry the small line on its own band, like a painted strip.
      if (d[7] > 0.66) {
        const bandGround = colours.grounds.find((colour, i) => i >= Math.floor(d[7] * colours.grounds.length) && colour !== ground) ?? colours.light
        subInk = textColour(bandGround, colours, 0)
        subPlan = { text: subLineText(sub, d[4], d[5]), rect, band: bandGround }
      } else {
        subPlan = { text: subLineText(sub, d[4], d[5]), rect }
      }
    }
    const song = type === 'song' || (type === 'mix' && d[6] < SONG_SHARE)
    plans.push({ cell, ground, name, vertical: option.vertical, rows: option.rows, nameRect: option.vertical ? inner : nameRect, sub: subPlan, ink, subInk, song })
  }
  return plans
}

function renderSigns(plans: SignPlan[], idPrefix: string) {
  const sans = getGlyphFont('noto')
  if (!sans) return { grounds: '', defs: '', body: '', glyphCount: 0, maxStretch: 1 }
  // The serif faces load on demand; until they arrive their boards draw in the sans.
  const faces: Record<Extract<GlyphFace, 'noto' | 'song' | 'italic'>, GlyphFont> = {
    noto: sans,
    song: getGlyphFont('song', true) ?? sans,
    italic: getGlyphFont('italic', true) ?? sans,
  }
  const grounds: string[] = []
  const runs: PlacedRun[] = []
  let maxStretch = 1
  const track = (glyphs: PlacedGlyph[]) => {
    for (const glyph of glyphs) maxStretch = Math.max(maxStretch, glyph.sx / glyph.sy, glyph.sy / glyph.sx)
    return glyphs
  }
  const bleed = 0.6
  for (const plan of plans) {
    const { cell } = plan
    grounds.push(`<rect x="${fmt(cell.x - bleed / 2)}" y="${fmt(cell.y - bleed / 2)}" width="${fmt(cell.w + bleed)}" height="${fmt(cell.h + bleed)}" fill="${plan.ground}" />`)
    const chars = Array.from(plan.name)
    const face = plan.song ? 'song' : 'noto'
    const font = faces[face]
    const subFace = plan.song ? 'italic' : 'noto'
    if (plan.vertical) {
      runs.push({ fill: plan.ink, face, font, glyphs: track(fitLine(font, plan.name, plan.nameRect, true)) })
    } else if (plan.rows === 1) {
      runs.push({ fill: plan.ink, face, font, glyphs: track(fitLine(font, plan.name, plan.nameRect)) })
    } else {
      const per = Math.ceil(chars.length / plan.rows)
      const gap = plan.nameRect.h * 0.04
      const h = (plan.nameRect.h - gap * (plan.rows - 1)) / plan.rows
      for (let row = 0; row < plan.rows; row += 1) {
        const text = chars.slice(row * per, row * per + per).join('')
        const rect = { x: plan.nameRect.x, y: plan.nameRect.y + row * (h + gap), w: plan.nameRect.w, h }
        runs.push({ fill: plan.ink, face, font, glyphs: track(fitLine(font, text, rect)) })
      }
    }
    if (plan.sub) {
      const { rect } = plan.sub
      if (plan.sub.band) {
        const pad = (cell.w - rect.w) / 2
        grounds.push(`<rect x="${fmt(cell.x)}" y="${fmt(rect.y - pad * 0.5)}" width="${fmt(cell.w)}" height="${fmt(cell.y + cell.h - rect.y + pad * 0.5)}" fill="${plan.sub.band}" />`)
      }
      runs.push({ fill: plan.subInk, face: subFace, font: faces[subFace], glyphs: track(fitLine(faces[subFace], plan.sub.text, rect)) })
    }
  }
  const text = renderPlaced(runs, idPrefix)
  return { grounds: grounds.join(''), defs: text.defs, body: text.body, glyphCount: text.glyphCount, maxStretch }
}

function coverageIn(subject: ResolvedSubject, placement: Placement) {
  const k = placement.s * subject.scale
  return (rect: Rect) => subject.coverage((rect.x - placement.x) / k, (rect.y - placement.y) / k, (rect.x + rect.w - placement.x) / k, (rect.y + rect.h - placement.y) / k)
}

function render(request: ToolRunRequest): ToolOutput {
  const { canvas, palette, parameters, inputs, seed } = request
  const subject = resolveSubject(inputs, 'subject')
  const font = getGlyphFont('noto')
  let layout = pick(parameters['sign.layout'], LAYOUTS, 'split')
  if (!subject) layout = 'split'
  const count = Math.round(num(parameters['sign.count'], 16))
  const skew = num(parameters['sign.skew'], 0.6)
  const sub = pick(parameters['sign.sub'], SUBS, 'phone')
  const source = pick(parameters['sign.colour'], SOURCES, 'photo')
  const type = pick(parameters['sign.type'], TYPES, 'mix')
  const colours = signColours(source, palette, subject)
  const words = subjectWords(inputs)
  const book = font ? buildNameBook(font, words.subject, words.extra) : { subject: words.subject, byLength: new Map<number, string[]>() }
  const minSide = canvas.width * 0.035

  const W = canvas.width
  const H = canvas.height
  let wall: Rect = { x: 0, y: 0, w: W, h: H }
  let placement: Placement | undefined
  let split: Omit<SplitSettings, 'structureSeed' | 'seed' | 'seedBlend'> = { count, skew, minSide }
  let visible: (cell: SignCell) => boolean = () => true

  // With a lockup on the page (canvas.body), the wall is a band: from the body's near edge out to the three
  // page edges away from the lockup. Everything else stays paper.
  const room = canvas.body
  const under = room ? room.y + room.h / 2 > H / 2 : true
  const band: Rect | undefined = room ? (under ? { x: 0, y: room.y, w: W, h: H - room.y } : { x: 0, y: 0, w: W, h: room.y + room.h }) : undefined
  // The subject fitted in a box with its ink on the box's edge nearest the lockup.
  const hung = (box: Rect) => {
    const fit = placeSubject(subject!, box, 0)
    const k = subject!.scale * fit.s
    const { bbox } = subject!.mask
    return { ...fit, y: under ? box.y - bbox.y * k : box.y + box.h - (bbox.y + bbox.h) * k }
  }
  const inkOf = (at: Placement) => {
    const k = subject!.scale * at.s
    const { bbox } = subject!.mask
    return { t: at.y + bbox.y * k, b: at.y + (bbox.y + bbox.h) * k }
  }

  if (band && room) {
    const gap = canvas.bodyGap ?? 0
    if (layout === 'split') {
      wall = band
      if (subject) {
        // Lockup, photo, wall: the photo a step from the lockup, the wall a step from the photo's ink.
        const high = Math.round(band.h * SPLIT_PHOTO_SHARE) - gap
        placement = hung({ x: room.x, y: under ? room.y : room.y + room.h - high, w: room.w, h: high })
        const ink = inkOf(placement)
        wall = under ? { x: 0, y: Math.round(ink.b + gap), w: W, h: H - Math.round(ink.b + gap) } : { x: 0, y: 0, w: W, h: Math.round(ink.t - gap) }
      }
    } else if (layout === 'front') {
      wall = band
      placement = placeSubject(subject!, room, 0.1)
      split = { ...split, coverage: coverageIn(subject!, placement), visible: (c) => c < 0.55, weight: (c) => (c > 0.92 ? 0.12 : c > 0.04 ? 2.2 : 1) }
      visible = (cell) => cell.coverage < 0.55
    } else {
      placement = hung(room)
      wall = subjectFrame(subject!, placement).bbox
      split = { ...split, minSide: minSide * 0.7, coverage: coverageIn(subject!, placement), visible: (c) => c > 0.3, weight: (c) => (c < 0.03 ? 0.05 : c < 0.9 ? 1.5 : 1) }
      visible = (cell) => cell.coverage > 0.3
    }
  } else if (layout === 'split') {
    const top = subject ? Math.round(H * SPLIT_PHOTO_SHARE) : 0
    wall = { x: 0, y: top, w: W, h: H - top }
    if (subject) {
      const photoBox = { x: canvas.content.x, y: canvas.content.y * 0.7, w: canvas.content.w, h: top - canvas.content.y * 1.3 }
      placement = placeSubject(subject, photoBox, 0.04)
    }
  } else if (layout === 'front') {
    // The object stands in front of a wall of signs; cuts gather along its outline.
    placement = placeSubject(subject!, canvas.content, 0.1)
    split = { ...split, coverage: coverageIn(subject!, placement), visible: (c) => c < 0.55, weight: (c) => (c > 0.92 ? 0.12 : c > 0.04 ? 2.2 : 1) }
    visible = (cell) => cell.coverage < 0.55
  } else {
    // The silhouette is made of signs: cut the subject's box and clip the wall to the outline.
    placement = placeSubject(subject!, canvas.content, 0.02)
    wall = subjectFrame(subject!, placement).bbox
    split = { ...split, minSide: minSide * 0.7, coverage: coverageIn(subject!, placement), visible: (c) => c > 0.3, weight: (c) => (c < 0.03 ? 0.05 : c < 0.9 ? 1.5 : 1) }
    visible = (cell) => cell.coverage > 0.3
  }

  // Every board is drawn, even the ones hidden behind the object or outside the silhouette:
  // during a seed transition the boards slide, and a skipped board would open a hole.
  // One wall per structure seed: its tree, names and colours are fixed; its boards slide with the
  // seed axis. Between two seeds the next wall pushes in from one side and the current one is
  // squeezed out, letters and all, so the hand-over is continuous motion with no cut and no fade.
  const buildWall = (structureSeed: number, prefix: string, area: Rect) => {
    const cells = splitArea(wall, { ...split, structureSeed, seed, seedBlend: request.seedBlend }, area)
    // Plan boards in node order, so neighbour colour checks do not depend on the order of cuts.
    const plans = planSigns([...cells].sort((a, b) => a.node - b.node), book, request, structureSeed, colours, sub, type)
    return { cells, plans, signs: renderSigns(plans, prefix) }
  }
  const blend = request.seedBlend
  const push = blend ? smoothstep(PUSH[0], PUSH[1], blend.amount) : 0
  const walls: ReturnType<typeof buildWall>[] = []
  if (!blend || push <= 0) walls.push(buildWall(seed, 'sa', wall))
  else if (push >= 1) walls.push(buildWall(blend.to, 'sb', wall))
  else {
    // The side the next wall enters from belongs to the seed pair, so a glide turns as it goes.
    const side = SIDES[Math.floor(nodeDraws(blend.to, undefined, 0, 3, 1)[0] * SIDES.length)]
    const areas = pushAreas(wall, side, push)
    walls.push(buildWall(seed, 'sa', areas.out), buildWall(blend.to, 'sb', areas.in))
  }
  const { cells, plans, signs } = push >= 0.5 ? walls[walls.length - 1] : walls[0]
  const visibleSigns = plans.filter((plan) => visible(plan.cell)).length

  let defs = walls.map((item) => item.signs.defs).join('')
  let body = walls.map((item) => `${item.signs.grounds}${item.signs.body}`).join('')
  if (subject && placement) {
    const transform = `translate(${fmt(placement.x)} ${fmt(placement.y)}) scale(${fmt(placement.s, 5)})`
    const { image } = subject
    defs += `<image id="sw-img" width="${image.width}" height="${image.height}" preserveAspectRatio="none" href="${subject.href}" /><clipPath id="sw-subject" clipPathUnits="userSpaceOnUse"><path clip-rule="evenodd" d="${subject.path}" /></clipPath>`
    if (layout === 'split') {
      body += `<g transform="${transform}"><g clip-path="url(#sw-subject)"><use href="#sw-img" /></g></g>`
    } else if (layout === 'front') {
      // A sticker edge in the paper colour separates the photo from the busy wall behind it.
      const edge = (W * 0.011) / placement.s
      body += `<g transform="${transform}"><path d="${subject.path}" fill-rule="evenodd" fill="${palette.background}" stroke="${palette.background}" stroke-width="${fmt(edge * 2, 3)}" stroke-linejoin="round" /><g clip-path="url(#sw-subject)"><use href="#sw-img" /></g></g>`
    } else {
      defs += `<clipPath id="sw-fill" clipPathUnits="userSpaceOnUse"><path clip-rule="evenodd" transform="${transform}" d="${subject.path}" /></clipPath>`
      body = `<g clip-path="url(#sw-fill)">${body}</g>`
    }
  }

  // The caption line, set by the layout layer under the art: only the fill layout leaves the page's margins free.
  let caption: string | undefined
  const title = captionTitle(inputs, '店招')
  if (layout === 'fill' && title) caption = captionLine({ title, meta: `${visibleSigns} 块招牌 · ${book.subject}`, seed })

  const post = renderPost(request.post, `grain-sign-wall-${seed}`, seed)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Sign wall">
<defs>${defs}${post.defs}</defs>
<rect width="100%" height="100%" fill="${palette.background}" />
${body}
${post.overlay}
</svg>`

  return {
    svg,
    width: W,
    height: H,
    caption,
    inBand: band ? true : undefined,
    stats: {
      signs: visibleSigns,
      boards: plans.length,
      cells: cells.length,
      glyphCount: signs.glyphCount,
      maxStretch: Number(signs.maxStretch.toFixed(2)),
      colours: new Set(plans.map((plan) => plan.ground)).size,
      songSigns: plans.filter((plan) => plan.song && visible(plan.cell)).length,
      names: [...book.byLength.values()].reduce((sum, list) => sum + list.length, 0),
      missingImage: subject ? 0 : 1,
      svgBytes: svg.length,
    },
  }
}

export const signWallTool: ToolDefinition = {
  id: 'sign-wall',
  name: '店招墙 Sign Wall',
  description: '按图片里的东西编一面店招墙：店名拉伸撑满每块招牌，可以放在物体身后，或拼成物体的剪影。',
  engineVersion: 'sign-wall@1',
  canvas: { width: 1600, height: 2000, marginRatio: 0.07 },
  captionFor: ({ inputs, parameters }) => captionShown(inputs) && parameters['sign.layout'] === 'fill' && resolveSubject(inputs, 'subject') !== undefined,
  ratios: ['4:5', '3:4', '1:1', '16:9', '9:16'],
  async prepare(loadAsset) {
    await Promise.all([loadSampleImages(loadAsset), loadGlyphFont(loadAsset)])
  },
  prepareFor: (parameters, loadAsset) => (pick(parameters['sign.type'], TYPES, 'mix') === 'sans' ? undefined : loadGlyphFaces(['song', 'italic'], loadAsset)),
  inputs: [
    { id: 'subject', kind: 'image', label: '主体图片 Subject', defaultValue: SAMPLE_IMAGES[0].key },
    { id: 'words', kind: 'text', label: '店名词 Words（空 = 按图片；第一个词是主体，其余是品类）', defaultValue: '', minLength: 0, maxLength: 24 },
    CAPTION_INPUT,
  ],
  parameters: [
    {
      id: 'sign.layout',
      hint: '主体和招牌墙的关系：上下分开、站在墙前，或用招牌拼出剪影。',
      kind: 'select',
      label: '版式 Layout',
      options: [...LAYOUTS],
      optionLabels: { split: '上图下招牌 Split', front: '招牌墙前 In front', fill: '拼成剪影 Silhouette' },
      defaultValue: 'split',
    },
    {
      id: 'sign.type',
      hint: '招牌字体：黑宋混排更像真实街景。',
      kind: 'select',
      label: '字体 Type',
      options: [...TYPES],
      optionLabels: { mix: '黑宋混排 Mixed', sans: '黑体 Sans', song: '宋体 Song' },
      defaultValue: 'mix',
    },
    { id: 'sign.count', hint: '招牌块数。多 = 更挤更热闹。', kind: 'range', label: '招牌数 Signs', min: 4, max: 60, step: 1, defaultValue: 16 },
    { id: 'sign.skew', hint: '招牌大小差多少。0 是均匀网格，1 是大招牌压小招牌。', kind: 'range', label: '大小悬殊 Skew', min: 0, max: 1, step: 0.05, defaultValue: 0.6 },
    {
      id: 'sign.sub',
      hint: '招牌上的小字行：营业时间、门牌或打码电话。',
      kind: 'select',
      label: '小字 Sub line',
      options: SUBS,
      optionLabels: { none: '无 None', hours: '营业时间 Hours', address: '门牌 Address', phone: '电话（打码）Phone' },
      defaultValue: 'phone',
    },
    {
      id: 'sign.colour',
      hint: '招牌底色从哪来：照片里取色、街头油漆色，或跟着配色。',
      kind: 'select',
      label: '颜色 Colours',
      options: SOURCES,
      optionLabels: { photo: '取自照片 From photo', street: '街头油漆 Street paint', palette: '跟配色 Palette' },
      defaultValue: 'photo',
    },
    {
      id: PALETTE_PARAMETER,
      hint: '整体底色和字色。',
      kind: 'select',
      label: '配色 Palette',
      options: photoPalettes.map((preset) => preset.id),
      optionLabels: Object.fromEntries(photoPalettes.map((preset) => [preset.id, preset.label])),
      defaultValue: photoPalettes[0].id,
    },
  ],
  palettes: photoPalettes,
  presets: [
    {
      id: 'lamp-split',
      label: '台灯 · 上图下招牌',
      inputs: { subject: 'sample:table-lamp' },
      parameters: { 'sign.layout': 'split', 'sign.count': 16, 'sign.skew': 0.6, 'sign.sub': 'phone', 'sign.colour': 'photo', 'palette.preset': 'studio-white' },
    },
    {
      id: 'chair-front',
      label: '椅子 · 招牌墙前',
      inputs: { subject: 'sample:chair' },
      parameters: { 'sign.layout': 'front', 'sign.count': 30, 'sign.skew': 0.55, 'sign.sub': 'address', 'sign.colour': 'street', 'palette.preset': 'paper-moss' },
    },
    {
      id: 'lantern-fill',
      label: '灯笼 · 拼成剪影',
      inputs: { subject: 'sample:lantern' },
      parameters: { 'sign.layout': 'fill', 'sign.count': 26, 'sign.skew': 0.5, 'sign.sub': 'hours', 'sign.colour': 'photo', 'palette.preset': 'night-brass' },
    },
    {
      id: 'pendant-street',
      label: '吊灯 · 街头油漆',
      inputs: { subject: 'sample:pendant' },
      parameters: { 'sign.layout': 'split', 'sign.count': 20, 'sign.skew': 0.75, 'sign.sub': 'hours', 'sign.colour': 'street', 'palette.preset': 'studio-white' },
    },
  ],
  loopDefault: { parameterId: 'sign.skew', to: 0.1 },
  run: render,
  summarize: (stats) => [
    { label: 'signs', value: String(stats.signs ?? 0) },
    { label: 'max stretch', value: `${(stats.maxStretch ?? 1).toFixed(1)}×` },
    { label: 'colours', value: String(stats.colours ?? 0) },
    { label: 'svg', value: `${Math.round((stats.svgBytes ?? 0) / 1024)} KB` },
  ],
}
