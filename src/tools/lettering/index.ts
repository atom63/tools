import { parsePath } from '../../shape/path'
import { photoPalettes } from '../image/palettes'
import { getFace, loadFaces, type FaceName } from '../layout/face'
import { noteMissing } from '../missing'
import { moved } from '../pieces/bend'
import { contrast, fmt, pictureSvg } from '../pieces/draw'
import { PALETTE_PARAMETER } from '../request'
import type { ToolDefinition, ToolOutput, ToolRunRequest } from '../types'
import { loadBones } from './bones'
import { HANDS, type HandName } from './hands'
import { mapped, polygon, traced, unit, type Outline, type Point } from './pen'
import { drawWord, outlinesIn, outlinesOf, typedIn, type Letter } from './word'

/*
 * A title drawn as lettering: the characters are put together from bones made for this tool, set in equal squares on
 * one grid for the whole word, and drawn by one of seven hands.
 */

const STYLE = 'lettering.style'
const WEIGHT = 'lettering.weight'
const LEAN = 'lettering.lean'
const STEP = 'lettering.step'
const SURPRISE = 'lettering.surprise'
const AMOUNT = 'lettering.amount'

const SURPRISES = ['none', 'shutter', 'slice', 'waterline', 'inline'] as const
type Surprise = (typeof SURPRISES)[number]

/** The faces of the Latin line, wide to narrow: the widest one that comes out in the heights below is taken. */
const LATIN: FaceName[] = ['zalandoWideBold', 'hostBold', 'bebas']
/** How high the line's capitals are, as shares of the word's height. */
const LOW = 0.1
const HIGH = 0.52
/** The room between the word and the line under it, in the word's slits. */
const UNDER = 3
/** The same under a word whose characters stand one slit apart. */
const UNDER_TIGHT = 2
/** The small tag that ends the line: its text, the room round it and the room before it, as shares of the capitals' height; and how high it is by itself, as a share of the highest line. */
const TAG = { text: 0.62, side: 0.26, before: 0.32, alone: 0.5 }

interface Box { x0: number; y0: number; x1: number; y1: number }

const pointsOf = (outlines: Outline[]) => traced(outlines).flat()
const boxOf = (points: Point[]): Box => points.reduce((box, [x, y]) => ({ x0: Math.min(box.x0, x), y0: Math.min(box.y0, y), x1: Math.max(box.x1, x), y1: Math.max(box.y1, y) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity })

const pathOf = (outlines: Outline[], to: (point: Point) => Point, closed = true) => {
  const at = (point: Point) => to(point).map(fmt).join(' ')
  return outlines.map(({ start, sides }) => `M${at(start)}${sides.map((side) => `${side.to}${side.points.map(at).join(' ')}`).join('')}${closed ? 'Z' : ''}`).join('')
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
  const { x0, x1 } = boxOf(pointsOf(outlines))
  return { outlines: mapped(outlines, ([px, py]) => [px - x0, py]), wide: x1 - x0, cap: cap.y1 - cap.y0 }
}

/** The faces that have the most of a line's characters; what even they lack is named as missing. */
function facesFor(text: string): FaceName[] {
  const lacks = LATIN.map((name) => [...text].filter((char) => char.trim() && !getFace(name)?.glyph(char)?.bounds))
  const least = Math.min(...lacks.map(({ length }) => length))
  lacks.find(({ length }) => length === least)?.forEach(noteMissing)
  return LATIN.filter((_, i) => lacks[i].length === least)
}

/** A tag as high as the capitals, its text cut out of it. */
function tagOf(text: string, cap: number): { outlines: Outline[]; wide: number } | undefined {
  const line = text ? setLine(text, facesFor(text)[0]) : undefined
  if (!line) return undefined
  const [size, side] = [(TAG.text * cap) / line.cap, TAG.side * cap]
  const wide = line.wide * size + 2 * side
  const foot = -(cap * (1 - TAG.text)) / 2
  // The line is filled by the even-odd rule, so these letters are holes.
  const letters = mapped(line.outlines, ([x, y]) => [x * size + side, y * size + foot])
  return { outlines: [polygon([[0, -cap], [0, 0], [wide, 0], [wide, -cap]]), ...letters], wide }
}

/** The Latin line grown to a width, or as high as it may be where that is narrower, and a tag at its end; or the tag alone. */
function fitLine(text: string, tag: string, width: number, low: number, high: number): Outline[] {
  const one = tagOf(tag, 1)
  if (!text) return one ? tagOf(tag, Math.min(high * TAG.alone, width / one.wide))!.outlines : []
  const ends = one ? one.wide + TAG.before : 0
  const lines = facesFor(text).flatMap((name) => setLine(text, name) ?? [])
  const highOf = ({ wide, cap }: (typeof lines)[number]) => width / (wide / cap + ends)
  const line = lines.find((one) => highOf(one) >= low) ?? lines[lines.length - 1]
  if (!line) return []
  const cap = Math.min(highOf(line), high)
  const scale = cap / line.cap
  const last = tagOf(tag, cap)
  return [...mapped(line.outlines, ([x, y]) => [x * scale, y * scale]), ...(last ? mapped(last.outlines, ([x, y]) => [x + line.wide * scale + TAG.before * cap, y]) : [])]
}

/** Where the Latin line goes: under the word, or in the room the last row of a stepped word leaves at the lower left. */
function placeLine(text: string, tag: string, letters: Letter[], word: Box, step: number, under: number): Outline[] {
  const last = letters[letters.length - 1]
  const own = letters.filter(({ row }) => row === last.row).map((letter) => boxOf(pointsOf(outlinesIn([letter]))))
  const tall = Math.max(...own.map(({ y0, y1 }) => y1 - y0))
  const gap = under * last.slit
  if (step > 0.04 && own.length > 1) {
    const corners = own.slice(0, -1).map((_, i) => {
      // A character can reach lower than the next one, though that stands lower, and one can begin under another's arm.
      const over = own.slice(0, i + 1)
      const room = word.y1 - Math.max(...over.map(({ y1 }) => y1)) - gap
      const end = Math.min(Math.max(...over.map(({ x1 }) => x1)), ...own.slice(i + 1).map(({ x0 }) => x0 - gap / 2))
      return { line: room > 0.05 * tall && end > word.x0 ? fitLine(text, tag, end - word.x0, Math.min(LOW * tall, room), Math.min(HIGH * tall, room)) : [] }
    })
    const largest = corners.map(({ line }) => ({ line, box: boxOf(pointsOf(line)) })).filter(({ line }) => line.length).sort((a, b) => b.box.y1 - b.box.y0 - (a.box.y1 - a.box.y0))[0]
    if (largest && largest.box.y1 - largest.box.y0 > 0.06 * tall) return mapped(largest.line, ([x, y]) => [x + word.x0, y + word.y1])
  }
  const line = fitLine(text, tag, word.x1 - word.x0, LOW * tall, HIGH * tall)
  const top = boxOf(pointsOf(line)).y0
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
    return [[x0 - 1, top], [x1 + 1, top], [x1 + 1, top + open], [x0 - 1, top + open]] as Point[]
  })
}

/** The letters are written this many times their size: `fmt` keeps two decimals. */
const FINE = 100
const fine = ([x, y]: Point): Point => [x * FINE, y * FINE]

/**
 * The strokes of the letters as a mask, painted from the lowest up: white where there is ink. A stroke that keeps clear
 * of what lies under it first takes away a slit's width round itself. The slit's corners reach no further than one and a
 * half slits, the least there is between two characters.
 */
function painted(letters: Letter[]): string {
  let ink: Outline[] = []
  let out = ''
  const flush = () => {
    if (ink.length) out += `<path d="${pathOf(ink, fine)}" />`
    ink = []
  }
  for (const { shapes, slit } of letters) {
    for (const { outlines, clear } of shapes) {
      if (clear) {
        flush()
        out += `<path d="${pathOf(outlines, fine)}" fill="#000" stroke="#000" stroke-width="${fmt(2 * slit * clear * FINE)}" stroke-miterlimit="1.5" />`
      }
      ink.push(...outlines)
    }
  }
  flush()
  return out
}

/** A lean from which on the Latin line does not go along. */
const UPRIGHT = 0.3

/** Under the line a word is cut along: how far below the middle of the cut a point is. */
const CUT = { rise: 0.11, at: 0.56, gap: 0.024, slide: 0.14 }

function render(request: ToolRunRequest): ToolOutput {
  const { canvas: { width, height, content }, palette, parameters, inputs } = request
  const number = (id: string, fallback: number) => Number(parameters[id] ?? fallback)
  const words = (inputs.words ?? '').trim()
  const style = (parameters[STYLE] as string) in HANDS ? (parameters[STYLE] as HandName) : 'full'
  const step = number(STEP, 0)
  const set = drawWord(words, style, number(WEIGHT, 1), step)
  const surprise = SURPRISES.find((item) => item === parameters[SURPRISE]) ?? 'none'
  const amount = number(AMOUNT, 0.5)
  const stats = { glyphCount: set.letters.length, typed: set.typed.length }
  if (!set.letters.length) {
    const svg = pictureSvg(request, 'Lettering', '', '')
    return { svg, width, height, stats: { ...stats, svgBytes: svg.length } }
  }

  const letters = set.letters
  const corners = pointsOf(outlinesIn(letters))
  const word = boxOf(corners)
  // The whole lockup leans as one, but the line under a hand that leans far stands upright, as wide as the word is then.
  const own = Math.tan((HANDS[style].lean * Math.PI) / 180)
  const lean = number(LEAN, 0) + own
  const sheared = ([x, y]: Point): Point => [x - lean * y, y]
  const upright = own > UPRIGHT && step <= 0.04
  const stood = upright ? boxOf(corners.map(([x, y]): Point => [x - own * y, y])) : word
  const under = HANDS[style].gap < 2 ? UNDER_TIGHT : UNDER
  const line = inputs.latin?.trim() || inputs.tag?.trim() ? placeLine((inputs.latin ?? '').trim(), (inputs.tag ?? '').trim(), letters, stood, step, under) : []
  const latin = upright ? mapped(line, ([x, y]): Point => [x + own * y, y]) : line
  const [wide, tall] = [word.x1 - word.x0, word.y1 - word.y0]
  const middle = word.y0 + tall * CUT.at
  const below = ([x, y]: Point) => y - middle + CUT.rise * (x - (word.x0 + word.x1) / 2)
  const along = unit([1, -CUT.rise])
  const slide = surprise === 'slice' ? CUT.slide * tall * amount : 0
  const slid = (point: Point): Point => {
    const way = below(point) < 0 ? 1 : -1
    return [point[0] + way * slide * along[0], point[1] + way * slide * along[1]]
  }
  const seen = boxOf([...corners.map((point) => sheared(slid(point))), ...pointsOf(latin).map(sheared)])
  const scale = Math.min(content.w / (seen.x1 - seen.x0), content.h / (seen.y1 - seen.y0))
  const ink = { w: (seen.x1 - seen.x0) * scale, h: (seen.y1 - seen.y0) * scale }
  const at = { x: content.x + (content.w - ink.w) / 2, y: content.y + (content.h - ink.h) / 2 }
  const to = (point: Point): Point => {
    const [x, y] = sheared(point)
    return [at.x + (x - seen.x0) * scale, at.y + (y - seen.y0) * scale]
  }

  const accent = contrast(palette.accent, palette.background) >= 2 ? palette.accent : palette.ink
  // Everything on the letters is drawn in their own units: `lay` is `to` as a transform.
  const lay = `transform="matrix(${[scale / FINE, 0, (-lean * scale) / FINE, scale / FINE, at.x - seen.x0 * scale, at.y - seen.y0 * scale].map((value) => Number(value.toFixed(6))).join(' ')})"`
  // Half a canvas more on every side: the halves of a sliced word start off beside where they end up.
  const room = `x="${-width / 2}" y="${-height / 2}" width="${2 * width}" height="${2 * height}"`
  let defs = `<mask id="strokes" maskUnits="userSpaceOnUse" ${room}><g ${lay} fill="#fff">${painted(letters)}</g></mask>`
  let body = `<rect ${room} fill="${palette.ink}" mask="url(#strokes)" />`
  const masked = (holes: string) => {
    defs += `<mask id="open" maskUnits="userSpaceOnUse" ${room}><rect ${room} fill="#fff" />${holes}</mask>`
    body = `<g mask="url(#open)">${body}</g>`
  }
  if (surprise === 'shutter' && amount) masked(`<path d="${pathOf(shutter(word, amount).map(polygon), to)}" fill="#000" />`)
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
    const lines = letters.map(({ bones, thin }) => `<path d="${pathOf(bones, fine, false)}" stroke-width="${fmt(thin * 0.24 * amount * FINE)}" />`)
    masked(`<g ${lay} fill="none" stroke="#000" stroke-linejoin="round">${lines.join('')}</g>`)
  }
  if (slide) {
    const [far, middleX] = [3 * (wide + tall), (word.x0 + word.x1) / 2]
    const half = (way: 1 | -1) => {
      const edge = (x: number): Point => [x, middle - CUT.rise * (x - middleX) - (way * CUT.gap * tall) / 2]
      return pathOf([polygon([edge(middleX - far), edge(middleX + far), [middleX + far, middle - way * far], [middleX - far, middle - way * far]])], to)
    }
    const [dx, dy] = sheared([slide * along[0], slide * along[1]]).map((value) => value * scale)
    defs += `<clipPath id="over"><path d="${half(1)}" /></clipPath><clipPath id="under"><path d="${half(-1)}" /></clipPath>`
    body = ([['over', 1], ['under', -1]] as const).map(([id, way]) => `<g transform="translate(${fmt(way * dx)} ${fmt(way * dy)})"><g clip-path="url(#${id})">${body}</g></g>`).join('')
  }
  const svg = pictureSvg(request, 'Lettering', defs, `${body}${latin.length ? `<path d="${pathOf(latin, to)}" fill="${accent}" fill-rule="evenodd" />` : ''}`)
  return { svg, width, height, ink: { ...at, ...ink }, stats: { ...stats, svgBytes: svg.length } }
}

const preset = (id: string, words: string, [latin, tag]: [latin: string, tag?: string], style: HandName, palette: string, parameters: Record<string, number | Surprise> = {}) => ({ id, label: words, inputs: { words, latin, tag: tag ?? '' }, parameters: { [STYLE]: style, [PALETTE_PARAMETER]: palette, ...parameters } })

export const letteringTool: ToolDefinition = {
  id: 'lettering',
  name: '标题字 Lettering',
  description: '输入几个字，按笔画搭成一组标题字：每个字一样大的方格，笔画缝和字距都用同一把尺子，有七套笔形，前五套会把笔画长满，只留一条细缝。',
  engineVersion: 'lettering@1',
  canvas: { width: 1600, height: 1600 },
  prepare: loadBones,
  prepareFor(_parameters, loadAsset, inputs = {}) {
    const typed = typedIn(inputs.words ?? '')
    const waiting = [typed ? loadFaces(['hanSans'], loadAsset, typed) : undefined, inputs.latin?.trim() || inputs.tag?.trim() ? loadFaces(LATIN, loadAsset) : undefined]
    return waiting.some(Boolean) ? Promise.all(waiting).then(() => undefined) : undefined
  },
  inputs: [
    { id: 'words', kind: 'text', label: '字，空格换行 Words, a space for a new row', defaultValue: '大排档', minLength: 0, maxLength: 16 },
    { id: 'latin', kind: 'text', label: '下面的英文 Latin line', defaultValue: 'OPEN UNTIL FOUR', minLength: 0, maxLength: 40 },
    { id: 'tag', kind: 'text', label: '英文后面的小标签 Tag', defaultValue: '', minLength: 0, maxLength: 8 },
  ],
  parameters: [
    { id: STYLE, kind: 'select', label: '风格 Style', hint: '只换笔画的画法，骨架不动。', options: Object.keys(HANDS), optionLabels: { full: '满黑 Full', rake: '大斜 Raked', boot: '折脚 Stepped', octa: '八角 Octagon', dash: '斜黑 Dash', block: '厚方 Block', soft: '圆角 Soft' }, defaultValue: 'full' },
    { id: WEIGHT, kind: 'range', label: '粗细 Weight', hint: '笔画多的词放不下的时候，会自己变细。', min: 0.5, max: 1.2, step: 0.05, defaultValue: 1 },
    { id: LEAN, kind: 'range', label: '倾斜 Lean', min: 0, max: 0.4, step: 0.02, defaultValue: 0 },
    { id: STEP, kind: 'range', label: '错落 Step', hint: '每个字比前一个低多少。', min: 0, max: 0.3, step: 0.01, defaultValue: 0 },
    { id: SURPRISE, kind: 'select', label: '一个意外 Surprise', options: [...SURPRISES], optionLabels: { none: '没有 None', shutter: '百叶 Shutter', slice: '切开 Slice', waterline: '水线 Waterline', inline: '内线 Inline' }, defaultValue: 'none' },
    { id: AMOUNT, kind: 'range', label: '意外的程度 Amount', min: 0, max: 1, step: 0.05, defaultValue: 0.5 },
    { id: PALETTE_PARAMETER, kind: 'select', label: '配色 Palette', options: photoPalettes.map((item) => item.id), optionLabels: Object.fromEntries(photoPalettes.map((item) => [item.id, item.label])), defaultValue: 'signal-green' },
  ],
  palettes: photoPalettes,
  presets: [
    preset('stall', '夜班 面馆', ['NIGHT SHIFT NOODLES', 'OPEN'], 'full', 'signal-green'),
    preset('rush', '大步向前', ['STRIDE AHEAD'], 'rake', 'plain-black'),
    preset('continued', '未完待续', ['TO BE CONTINUED', '2026'], 'boot', 'signal-green'),
    preset('signal', '满格信号', ['FULL SIGNAL', '5/5'], 'octa', 'black-signal'),
    preset('lucky', '好运连连', ['LUCK KEEPS COMING'], 'dash', 'plain-black'),
    preset('fall', '自由落体', ['FREE FALL'], 'soft', 'ref-black-yellow-orange', { [STEP]: 0.18 }),
    preset('tomorrow', '明天见', ['SEE YOU TOMORROW'], 'full', 'ref-rose-cream', { [SURPRISE]: 'shutter' }),
    preset('sunrise', '日出', ['SUNRISE'], 'block', 'ref-white-red', { [SURPRISE]: 'inline' }),
  ],
  seedless: true,
  ratios: ['1:1', '4:5', '3:4', '16:9', '9:16'],
  loopDefault: { parameterId: LEAN, to: 0.3 },
  run: render,
  summarize: (stats) => [{ label: 'glyphs', value: String(stats.glyphCount ?? 0) }],
}
