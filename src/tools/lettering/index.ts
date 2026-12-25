import { parsePath } from '../../shape/path'
import { photoPalettes } from '../image/palettes'
import { getFace, loadFaces, type FaceName } from '../layout/face'
import { noteMissing } from '../missing'
import { moved } from '../pieces/bend'
import { contrast, fmt, pictureSvg } from '../pieces/draw'
import { PALETTE_PARAMETER } from '../request'
import type { ToolDefinition, ToolOutput, ToolRunRequest } from '../types'
import { loadBones } from './bones'
import type { Style } from './character'
import { DRAWN_WORDS, drawnWord } from './drawn'
import { mapped, outlineOf, polygon, unit, type Outline, type Point } from './pen'
import { seams } from './seam'
import { drawWord, outlinesOf, STYLES, typedIn, type Letter, type StyleName } from './word'

/*
 * A title drawn as lettering: the characters are put together from bones made for this tool, all strokes of a word in
 * one weight. The words with a drawing of their own (drawn.ts) can show that instead.
 */

const STYLE = 'lettering.style'
const WEIGHT = 'lettering.weight'
const LEAN = 'lettering.lean'
const STEP = 'lettering.step'
const SURPRISE = 'lettering.surprise'
const AMOUNT = 'lettering.amount'

const OWN = 'drawn'
const SURPRISES = ['none', 'shutter', 'slice', 'waterline', 'inline'] as const
type Surprise = (typeof SURPRISES)[number]

/** The faces of the Latin line, wide to narrow: the widest one that comes out in the heights below is taken. */
const LATIN: FaceName[] = ['zalandoWideBold', 'hostBold', 'bebas']
/** How high the line's capitals are, as shares of the word's height. */
const LOW = 0.1
const HIGH = 0.28
/** The room between the word and the line under it, a share of the word's height. */
const UNDER = 0.09

interface Box { x0: number; y0: number; x1: number; y1: number }

/** The outlines' corners and points along their curves, for measuring. */
function trace(outlines: Outline[]): Point[] {
  return outlines.flatMap(({ start, sides }) => {
    let from = start
    return [start, ...sides.flatMap(({ to, points }): Point[] => {
      const [a, b] = [from, points[points.length - 1]]
      from = b
      if (to === 'L') return [b]
      const [c, d] = points
      return Array.from({ length: 12 }, (_, i): Point => {
        const [t, s] = [(i + 1) / 12, 1 - (i + 1) / 12]
        const at = (k: 0 | 1) => s ** 3 * a[k] + 3 * s * s * t * c[k] + 3 * s * t * t * d![k] + t ** 3 * b[k]
        return [at(0), at(1)]
      })
    })]
  })
}

const boxOf = (points: Point[]): Box => points.reduce((box, [x, y]) => ({ x0: Math.min(box.x0, x), y0: Math.min(box.y0, y), x1: Math.max(box.x1, x), y1: Math.max(box.y1, y) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity })

const pathOf = (outlines: Outline[], to: (point: Point) => Point) => {
  const at = (point: Point) => to(point).map(fmt).join(' ')
  return outlines.map(({ start, sides }) => `M${at(start)}${sides.map((side) => `${side.to}${side.points.map(at).join(' ')}`).join('')}Z`).join('')
}

/** A line of Latin set in one face at 1000 units an em, from its ink's left edge, its capitals standing on 0. */
function setLine(text: string, name: FaceName): { outlines: Outline[]; wide: number; cap: number } | undefined {
  const face = getFace(name)
  const cap = face?.glyph('H')?.bounds
  if (!face || !cap) return undefined
  let x = 0
  const outlines = [...text].flatMap((char) => {
    const glyph = face.glyph(char)
    const segments = glyph?.d ? parsePath(glyph.d) : undefined
    const at = x
    x += glyph?.advance ?? 0
    return segments ? outlinesOf(moved(segments, (point) => ({ x: point.x + at, y: point.y }))) : []
  })
  if (!outlines.length) return undefined
  const { x0, x1 } = boxOf(trace(outlines))
  return { outlines: mapped(outlines, ([px, py]) => [px - x0, py]), wide: x1 - x0, cap: cap.y1 - cap.y0 }
}

/** The faces that have the most of a line's characters; what even they lack is named as missing. */
function facesFor(text: string): FaceName[] {
  const lacks = LATIN.map((name) => [...text].filter((char) => char.trim() && !getFace(name)?.glyph(char)?.bounds))
  const least = Math.min(...lacks.map(({ length }) => length))
  lacks.find(({ length }) => length === least)?.forEach(noteMissing)
  return LATIN.filter((_, i) => lacks[i].length === least)
}

/** The Latin line grown to a width, or as high as it may be where that is narrower. */
function fitLine(text: string, width: number, low: number, high: number): Outline[] {
  const lines = facesFor(text).flatMap((name) => setLine(text, name) ?? [])
  const highOf = ({ wide, cap }: (typeof lines)[number]) => (cap * width) / wide
  const line = lines.find((one) => highOf(one) >= low) ?? lines[lines.length - 1]
  if (!line) return []
  const scale = Math.min(width / line.wide, high / line.cap)
  return mapped(line.outlines, ([x, y]) => [x * scale, y * scale])
}

/** Where the Latin line goes: under the word, or in the room the last row of a stepped word leaves at the lower left. */
function placeLine(text: string, letters: Letter[], word: Box, step: number): Outline[] {
  const last = letters.filter(({ accent }) => !accent).at(-1)?.row
  const own = letters.filter(({ accent, row }) => !accent && row === last).map(({ drawn }) => boxOf(trace(drawn.flatMap(({ outlines }) => outlines))))
  const tall = Math.max(...own.map(({ y0, y1 }) => y1 - y0))
  const gap = UNDER * tall
  if (step > 0.04 && own.length > 1) {
    const corners = own.slice(0, -1).map((_, i) => {
      // A character can reach lower than the next one, though that stands lower, and one can begin under another's arm.
      const over = own.slice(0, i + 1)
      const room = word.y1 - Math.max(...over.map(({ y1 }) => y1)) - gap
      const end = Math.min(Math.max(...over.map(({ x1 }) => x1)), ...own.slice(i + 1).map(({ x0 }) => x0 - gap / 2))
      return { line: room > 0.05 * tall && end > word.x0 ? fitLine(text, end - word.x0, Math.min(LOW * tall, room), Math.min(HIGH * tall, room)) : [] }
    })
    const largest = corners.map(({ line }) => ({ line, box: boxOf(trace(line)) })).filter(({ line }) => line.length).sort((a, b) => b.box.y1 - b.box.y0 - (a.box.y1 - a.box.y0))[0]
    if (largest && largest.box.y1 - largest.box.y0 > 0.06 * tall) return mapped(largest.line, ([x, y]) => [x + word.x0, y + word.y1])
  }
  const line = fitLine(text, word.x1 - word.x0, LOW * tall, HIGH * tall)
  const top = boxOf(trace(line)).y0
  return mapped(line, ([x, y]) => [x + word.x0, y - top + word.y1 + gap])
}

/** Slits that open towards the foot. */
function shutter({ x0, y0, x1, y1 }: Box, amount: number): Point[][] {
  const count = 6
  const from = y0 + (y1 - y0) * 0.42
  const pitch = (y1 - from) / count
  return Array.from({ length: count }, (_, i) => {
    const open = pitch * (0.16 + (0.32 * i) / (count - 1)) * 2 * amount
    const top = from + i * pitch
    return [[x0 - 9, top], [x1 + 9, top], [x1 + 9, top + open], [x0 - 9, top + open]] as Point[]
  })
}

/** Under the line a word is cut along: how far below the middle of the cut a point is. */
const CUT = { rise: 0.11, at: 0.56, gap: 0.024, slide: 0.14 }

function render(request: ToolRunRequest): ToolOutput {
  const { canvas: { width, height, content }, palette, parameters, inputs } = request
  const number = (id: string, fallback: number) => Number(parameters[id] ?? fallback)
  const words = (inputs.words ?? '').trim()
  const drawn = parameters[STYLE] === OWN ? drawnWord(words) : undefined
  const style = (parameters[STYLE] as string) in STYLES ? (parameters[STYLE] as StyleName) : 'cut'
  const step = drawn ? 0 : number(STEP, 0)
  const set = drawn ? { letters: drawn.letters, typed: [] } : drawWord(words, style, number(WEIGHT, 1), step)
  const surprise = SURPRISES.find((item) => item === parameters[SURPRISE]) ?? 'none'
  const amount = number(AMOUNT, 0.5)
  const stats = { glyphCount: set.letters.length, typed: set.typed.length }
  if (!set.letters.length) {
    const svg = pictureSvg(request, 'Lettering', '', '')
    return { svg, width, height, stats: { ...stats, svgBytes: svg.length } }
  }

  const strokes = (accent: boolean) => set.letters.filter((letter) => !!letter.accent === accent).flatMap((letter) => letter.drawn)
  const main = strokes(false).flatMap(({ outlines }) => outlines)
  const second = strokes(true).flatMap(({ outlines }) => outlines)
  const word = boxOf(trace([...main, ...second]))
  const latin = inputs.latin?.trim() ? placeLine(inputs.latin.trim(), set.letters, word, step) : []

  // The whole lockup leans and climbs as one.
  const [lean, climb] = [number(LEAN, 0) + (drawn?.lean ?? 0), drawn?.climb ?? 0]
  const sheared = ([x, y]: Point): Point => [x - lean * y, y - climb * x]
  const [wide, tall] = [word.x1 - word.x0, word.y1 - word.y0]
  const middle = word.y0 + tall * CUT.at
  const below = ([x, y]: Point) => y - middle + CUT.rise * (x - (word.x0 + word.x1) / 2)
  const along = unit([1, -CUT.rise])
  const slide = surprise === 'slice' ? CUT.slide * tall * amount : 0
  const slid = (point: Point): Point => {
    const way = below(point) < 0 ? 1 : -1
    return [point[0] + way * slide * along[0], point[1] + way * slide * along[1]]
  }
  const seen = boxOf([...trace([...main, ...second]).map((point) => sheared(slid(point))), ...trace(latin).map(sheared)])
  const scale = Math.min(content.w / (seen.x1 - seen.x0), content.h / (seen.y1 - seen.y0))
  const ink = { w: (seen.x1 - seen.x0) * scale, h: (seen.y1 - seen.y0) * scale }
  const at = { x: content.x + (content.w - ink.w) / 2, y: content.y + (content.h - ink.h) / 2 }
  const to = (point: Point): Point => {
    const [x, y] = sheared(point)
    return [at.x + (x - seen.x0) * scale, at.y + (y - seen.y0) * scale]
  }

  const accent = contrast(palette.accent, palette.background) >= 2 ? palette.accent : palette.ink
  const parts = (color: string, outlines: Outline[]) => (outlines.length ? `<path d="${pathOf(outlines, to)}" fill="${color}" />` : '')
  let body = `${parts(palette.ink, main)}${parts(accent, second)}`
  let defs = ''
  const seam = drawn ? drawn.seam : (STYLES[style] as Style).seam
  if (seam) {
    const own = set.letters.filter((letter) => !letter.accent).map((letter) => letter.drawn)
    defs = `<mask id="seams" maskUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}">${seams(own, (outlines) => pathOf(outlines, to), fmt(2 * seam * scale))}</mask>`
    body = `<g mask="url(#seams)">${parts(palette.ink, main)}</g>${parts(accent, second)}`
  }
  const masked = (holes: string) => {
    defs += `<mask id="open" maskUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="#fff" />${holes}</mask>`
    body = `<g mask="url(#open)">${body}</g>`
  }
  if (surprise === 'shutter' && amount) masked(`<path d="${pathOf(shutter(word, amount).flatMap(polygon), to)}" fill="#000" />`)
  if (surprise === 'waterline' && amount) {
    const [level, high, half] = [word.y0 + tall * 0.8, tall * 0.045, wide / 8]
    let wave = `M${to([word.x0 - half, level]).map(fmt).join(' ')}`
    for (let i = -1; i < 9; i += 1) {
      const [x, up] = [word.x0 + i * half, i % 2 ? high : -high]
      wave += `C${([[x + half * 0.364, level + up], [x + half * 0.636, level + up], [x + half, level]] as Point[]).map((point) => to(point).map(fmt).join(' ')).join(' ')}`
    }
    masked(`<path d="${wave}" fill="none" stroke="#000" stroke-width="${fmt(tall * 0.06 * amount * scale)}" />`)
  }
  if (surprise === 'inline' && amount) {
    const lines = [...strokes(false), ...strokes(true)].flatMap(({ stroke, middle }) => {
      const whole = stroke ?? middle
      if (!whole) return []
      const thin = Math.min(whole.upright, whole.level) * 0.24 * amount
      const off = (whole.upright - thin) / 2
      const turns = new Map([...whole.turns].map(([i, turn]) => [i, turn.kind === 'round' ? { ...turn, radius: Math.max(turn.radius - off, 1) } : turn]))
      return outlineOf({ ...whole, upright: thin, level: thin, turns, reach: [false, false], ...(whole.cap ? { cap: thin / 2 } : {}) })
    })
    masked(`<path d="${pathOf(lines, to)}" fill="#000" />`)
  }
  if (slide) {
    const [far, middleX] = [3 * (wide + tall), (word.x0 + word.x1) / 2]
    const half = (way: 1 | -1) => {
      const edge = (x: number): Point => [x, middle - CUT.rise * (x - middleX) - (way * CUT.gap * tall) / 2]
      return pathOf(polygon([edge(middleX - far), edge(middleX + far), [middleX + far, middle - way * far], [middleX - far, middle - way * far]]), to)
    }
    const [dx, dy] = sheared([slide * along[0], slide * along[1]]).map((value) => value * scale)
    defs += `<clipPath id="over"><path d="${half(1)}" /></clipPath><clipPath id="under"><path d="${half(-1)}" /></clipPath>`
    body = ([['over', 1], ['under', -1]] as const).map(([id, way]) => `<g transform="translate(${fmt(way * dx)} ${fmt(way * dy)})"><g clip-path="url(#${id})">${body}</g></g>`).join('')
  }
  const svg = pictureSvg(request, 'Lettering', defs, `${body}${parts(accent, latin)}`)
  return { svg, width, height, ink: { ...at, ...ink }, stats: { ...stats, svgBytes: svg.length } }
}

const preset = (id: string, words: string, latin: string, style: StyleName | typeof OWN, palette: string, parameters: Record<string, number | Surprise> = {}) => ({ id, label: words, inputs: { words, latin }, parameters: { [STYLE]: style, [PALETTE_PARAMETER]: palette, ...parameters } })

export const letteringTool: ToolDefinition = {
  id: 'lettering',
  name: '标题字 Lettering',
  description: '输入几个字，按笔画搭成一组标题字：一个词一种粗细，八个词有逐笔画的版本。',
  engineVersion: 'lettering@1',
  canvas: { width: 1600, height: 1600 },
  prepare: loadBones,
  prepareFor(_parameters, loadAsset, inputs = {}) {
    const typed = typedIn(inputs.words ?? '')
    const waiting = [typed ? loadFaces(['hanSans'], loadAsset, typed) : undefined, inputs.latin?.trim() ? loadFaces(LATIN, loadAsset) : undefined]
    return waiting.some(Boolean) ? Promise.all(waiting).then(() => undefined) : undefined
  },
  inputs: [
    { id: 'words', kind: 'text', label: '字，空格换行 Words, a space for a new row', defaultValue: '大排档', minLength: 0, maxLength: 16 },
    { id: 'latin', kind: 'text', label: '下面的英文 Latin line', defaultValue: 'OPEN UNTIL FOUR', minLength: 0, maxLength: 40 },
  ],
  parameters: [
    { id: STYLE, kind: 'select', label: '风格 Style', hint: `逐笔画只有这几个词：${DRAWN_WORDS.join('、')}。别的词用斜切。`, options: [OWN, ...Object.keys(STYLES)], optionLabels: { drawn: '逐笔画 Hand-drawn', cut: '斜切 Cut', curved: '弧腿 Curved', round: '圆头 Round', heavy: '重黑 Heavy', tall: '高瘦 Tall', seamed: '细缝 Seamed' }, defaultValue: OWN },
    { id: WEIGHT, kind: 'range', label: '粗细 Weight', hint: '笔画多的词放不下的时候，会自己变细。', min: 0.5, max: 1.2, step: 0.05, defaultValue: 1 },
    { id: LEAN, kind: 'range', label: '倾斜 Lean', min: 0, max: 0.4, step: 0.02, defaultValue: 0 },
    { id: STEP, kind: 'range', label: '错落 Step', hint: '每个字比前一个低多少。', min: 0, max: 0.3, step: 0.01, defaultValue: 0 },
    { id: SURPRISE, kind: 'select', label: '一个意外 Surprise', options: [...SURPRISES], optionLabels: { none: '没有 None', shutter: '百叶 Shutter', slice: '切开 Slice', waterline: '水线 Waterline', inline: '内线 Inline' }, defaultValue: 'none' },
    { id: AMOUNT, kind: 'range', label: '意外的程度 Amount', min: 0, max: 1, step: 0.05, defaultValue: 0.5 },
    { id: PALETTE_PARAMETER, kind: 'select', label: '配色 Palette', options: photoPalettes.map((item) => item.id), optionLabels: Object.fromEntries(photoPalettes.map((item) => [item.id, item.label])), defaultValue: 'ref-white-red' },
  ],
  palettes: photoPalettes,
  presets: [
    preset('stall', '大排档', 'OPEN UNTIL FOUR', OWN, 'ref-white-red'),
    preset('later', '晚点再说', 'TELL ME LATER', OWN, 'ref-pink-black'),
    preset('stream', '逆流而上', 'AGAINST THE STREAM', OWN, 'ref-forest-lemon'),
    preset('summer', '夏日限定', 'SUMMER ONLY', OWN, 'ref-cream-blue'),
    preset('fall', '自由落体', 'FREE FALL', 'round', 'ref-royal-white', { [STEP]: 0.18 }),
    preset('boat', '夜航船', 'NIGHT BOAT', 'tall', 'ref-black-yellow-orange', { [SURPRISE]: 'waterline' }),
    preset('tomorrow', '明天见', 'SEE YOU TOMORROW', 'heavy', 'ref-rose-cream', { [SURPRISE]: 'shutter' }),
    preset('sunrise', '日出', 'SUNRISE', 'heavy', 'ref-green-black', { [SURPRISE]: 'inline' }),
  ],
  seedless: true,
  ratios: ['1:1', '4:5', '3:4', '16:9', '9:16'],
  loopDefault: { parameterId: LEAN, to: 0.3 },
  run: render,
  summarize: (stats) => [{ label: 'glyphs', value: String(stats.glyphCount ?? 0) }],
}
