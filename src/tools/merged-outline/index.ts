import type { Rng } from '../../engine/rng'
import { parsePath, writePath, type PathPoint, type Segment } from '../../shape/path'
import { photoPalettes } from '../image/palettes'
import { FACES, FACE_LABELS, faceOf, letterOf, loadTypeFace, moved, plainer, type TypeFace } from '../pieces/bend'
import { fourColors } from '../pieces/colors'
import { contrast, fmt, type Box } from '../pieces/draw'
import { PALETTE_PARAMETER } from '../request'
import { toolRng } from '../seed'
import type { ToolDefinition, ToolOutput, ToolRunRequest } from '../types'

/*
 * Letters and small shapes with bands of colour round them. Every band is one wide round stroke of the whole drawing,
 * so the bands of neighbours run into one island, and the island takes the form of the word.
 */

const BANDS = 'merge.bands'
const WIDTH = 'merge.width'
const LOOSE = 'merge.loose'
const SHAPES = 'merge.shapes'
const PUSH = 'merge.push'
const FACE = 'merge.face'

const HAN = /\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}/u

/** A small shape in a circle of radius 1. */
const SHAPE_PATHS = {
  dots: () => '',
  sparks: () => 'M0 -1Q.16 -.16 1 0Q.16 .16 0 1Q-.16 .16 -1 0Q-.16 -.16 0 -1Z',
  flowers: () => {
    const petals = 6
    const at = (i: number, r: number) => `${fmt(Math.sin((Math.PI * i) / petals) * r)} ${fmt(-Math.cos((Math.PI * i) / petals) * r)}`
    return `M${at(-1, 0.62)}${Array.from({ length: petals }, (_, i) => `C${at(2 * i - 0.75, 1.24)} ${at(2 * i + 0.75, 1.24)} ${at(2 * i + 1, 0.62)}`).join('')}Z`
  },
  drops: () => 'M0 -1C.24 -.5 .66 -.08 .66 .34A.66 .66 0 0 1 -.66 .34C-.66 -.08 -.24 -.5 0 -1Z',
}
type ShapeKind = keyof typeof SHAPE_PATHS
const SHAPE_KINDS = Object.keys(SHAPE_PATHS) as ShapeKind[]

interface Letter { segments: Segment[]; box: Box }

/** The words in rows, as large as the box takes them. `loose` turns, lifts and resizes each letter by its own chance. */
function setLetters(text: string, face: TypeFace, box: Box, loose: number, wanted: number, rng: Rng): Letter[] {
  const words = text.trim().split(/\s+/).filter(Boolean)
  const ways = [words]
  if (words.length === 1 && [...words[0]].length > 1 && [...words[0]].every((char) => HAN.test(char))) {
    ways.push([...words[0]])
    if ([...words[0]].length === 4) ways.push([words[0].slice(0, 2), words[0].slice(2)])
  }
  const set = ways.map((rows) => {
    const lines = rows.map((row) => [...row].flatMap((char) => letterOf(char, face) ?? [])).filter((line) => line.length)
    // The room between letters never takes more than a quarter of the box, however long the word is.
    const between = Math.min(wanted, box.w / 4 / Math.max(1, ...lines.map((line) => line.length - 1)), box.h / 4 / Math.max(1, lines.length - 1))
    const heights = lines.map((line) => (box.w - between * (line.length - 1)) / line.reduce((sum, { wide }) => sum + wide, 0))
    const room = box.h - between * (lines.length - 1)
    // One height for every row, unless the rows are so different that a short word would stay small beside a long one.
    const least = Math.min(...heights, room / Math.max(1, lines.length))
    const grown = heights.map((height) => Math.min(height, least * 1.6))
    const scale = Math.min(1, room / grown.reduce((sum, height) => sum + height, 0))
    return { lines, between, heights: grown.map((height) => height * scale) }
  }).filter(({ lines }) => lines.length)
  if (!set.length) return []
  const size = ({ lines, heights }: (typeof set)[number]) => lines.reduce((sum, line, i) => sum + line.reduce((wide, letter) => wide + letter.wide, 0) * heights[i] ** 2, 0)
  const { lines, between, heights } = set.reduce((a, b) => (size(b) > size(a) ? b : a))
  let y = box.y + (box.h - heights.reduce((sum, height) => sum + height, 0) - between * (lines.length - 1)) / 2
  return lines.flatMap((line, row) => {
    const height = heights[row]
    let x = box.x + (box.w - line.reduce((sum, { wide }) => sum + wide * height, 0) - between * (line.length - 1)) / 2
    const top = y
    y += height + between
    return line.map(({ outline, wide }) => {
      const [turn, lift, grow] = [rng.next() - 0.5, rng.next() - 0.5, rng.next()]
      const [w, h] = [wide * height, height]
      const [cx, cy, shift] = [x + w / 2, top + h / 2, lift * loose * h * 0.16]
      x += w + between
      const [cos, sin] = [Math.cos(turn * loose * 0.6), Math.sin(turn * loose * 0.6)]
      const turned = moved(outline, (point) => {
        const [px, py] = [(point.x - 0.5) * w, (point.y - 0.5) * h]
        return { x: px * cos - py * sin, y: px * sin + py * cos }
      })
      const points = turned.flatMap(({ points }) => points as PathPoint[])
      const [far, high] = [Math.max(...points.map((point) => Math.abs(point.x))), Math.max(...points.map((point) => Math.abs(point.y)))]
      // Turned and lifted, a letter still keeps to its own place, so that it never runs into the next one.
      const scale = Math.min(1 - loose * 0.2 * grow, (w / 2 + between * 0.35) / far, (h / 2 + between * 0.35 - Math.abs(shift)) / high)
      const segments = moved(turned, (point) => ({ x: cx + point.x * scale, y: cy + shift + point.y * scale }))
      const [xs, ys] = [points.map((point) => cx + point.x * scale), points.map((point) => cy + shift + point.y * scale)]
      const [left, up] = [Math.min(...xs), Math.min(...ys)]
      return { segments, box: { x: left, y: up, w: Math.max(...xs) - left, h: Math.max(...ys) - up } }
    })
  })
}

const awayFrom = ({ x, y, w, h }: Box, px: number, py: number) => Math.hypot(Math.max(x - px, 0, px - x - w), Math.max(y - py, 0, py - y - h))

/** Small shapes near the letters: clear of them and of each other, close enough for their bands to run together. */
function setShapes(letters: Letter[], page: Box, reach: number, kind: string, rng: Rng) {
  if (kind === 'none' || !letters.length) return []
  const small = Math.sqrt(letters.reduce((sum, { box }) => sum + box.w * box.h, 0) / letters.length) * 0.13
  const placed: { x: number; y: number; r: number; turn: number; kind: ShapeKind }[] = []
  const wanted = Math.min(18, 6 + letters.length * 2)
  for (let tries = 0; tries < 4000 && placed.length < wanted; tries += 1) {
    const [x, y] = [page.x + rng.next() * page.w, page.y + rng.next() * page.h]
    const [size, turn, which] = [rng.next(), rng.next(), rng.next()]
    const r = small * (0.6 + 0.9 * size)
    const near = Math.min(...letters.map(({ box }) => awayFrom(box, x, y))) - r
    if (near < reach * 0.2 || near > reach * 1.7) continue
    if (x - r < page.x || y - r < page.y || x + r > page.x + page.w || y + r > page.y + page.h) continue
    if (placed.some((other) => Math.hypot(other.x - x, other.y - y) < other.r + r + reach * 0.7)) continue
    placed.push({ x, y, r, turn: (turn - 0.5) * 70, kind: kind === 'mixed' ? SHAPE_KINDS[Math.floor(which * SHAPE_KINDS.length)] : (kind as ShapeKind) })
  }
  return placed
}

function render(request: ToolRunRequest): ToolOutput {
  const { canvas: { width, height }, parameters, inputs, palette } = request
  const number = (id: string, fallback: number) => Number(parameters[id] ?? fallback)
  const [shown, loose, push] = [Math.round(number(BANDS, 3)), number(LOOSE, 0.5), number(PUSH, 0)]
  // Every third band has the ground's colour: a gap, which is not counted, so one band more is always one more to see.
  const bands = shown + Math.floor((shown - 1) / 2)
  const thick = number(WIDTH, 40) * (Math.min(width, height) / 1600)
  const reach = bands * thick
  const rng = toolRng(request.seed, request.seedBlend, (seed) => seed * 4253 + 71)
  const edge = Math.min(width, height) * 0.05
  // The bands stay on the page as far as they leave the letters room.
  const kind = String(parameters[SHAPES] ?? 'mixed')
  const inset = edge + Math.min(reach, Math.min(width, height) * 0.2)
  // With small shapes the letters leave them a border to stand in.
  const border = kind === 'none' ? inset : Math.max(inset, Math.min(width, height) * 0.13)
  const letters = setLetters(inputs.word ?? '', faceOf(parameters[FACE]), { x: border, y: border, w: width - 2 * border, h: height - 2 * border }, loose, Math.max(thick * 0.6, Math.min(reach, 70) * 0.5), rng)
  const shapes = setShapes(letters, { x: edge * 0.7, y: edge * 0.7, w: width - 1.4 * edge, h: height - 1.4 * edge }, Math.min(reach, Math.min(width, height) * 0.12), kind, rng)
  const colors = fourColors(palette)
  // The letters keep the ink. At rest the band that touches them is the one of the other two that tells them apart better.
  const [ground, ink] = colors
  const [next, first] = [colors[2], colors[3]].sort((a, b) => contrast(a, ink) - contrast(b, ink))
  // One band alone has no gap to come after it, or the letters would stand bare on the way round.
  const cycle = shown === 1 ? [first, next] : [next, ground, first]
  const d = letters.map(({ segments }) => writePath(segments)).join('')
  const small = shapes.map(({ x, y, r, turn, kind }) => {
    if (kind === 'dots') return (out: number, color: string) => `<circle cx="${fmt(x)}" cy="${fmt(y)}" r="${fmt(r + out)}" fill="${color}" />`
    const [cos, sin] = [Math.cos((turn * Math.PI) / 180) * r, Math.sin((turn * Math.PI) / 180) * r]
    const at = (point: PathPoint) => ({ x: x + point.x * cos - point.y * sin, y: y + point.x * sin + point.y * cos })
    // Straight pieces, because a browser breaks a wide stroke round a tight curve.
    const loops = plainer(moved(parsePath(SHAPE_PATHS[kind]()) ?? [], at), 0.4)
    const outline = loops.map((loop) => `M${loop.slice(0, -1).map((point) => `${fmt(point.x)} ${fmt(point.y)}`).join('L')}Z`).join('')
    return (out: number, color: string) => `<path d="${outline}" fill="${color}"${out > 0 ? ` stroke="${color}" stroke-width="${fmt(2 * out)}"` : ''} />`
  })
  const along = ((push % 1) + 1) % 1
  let rings = ''
  // From the widest band in; the last of them is just coming out from under the letters.
  for (let band = bands + 2; band >= 0; band -= 1) {
    const out = Math.min(reach, (band - 2 + along * cycle.length) * thick)
    if (out <= 0 || (band - 3 + along * cycle.length) * thick >= reach) continue
    const color = cycle[(((band - 1) % cycle.length) + cycle.length) % cycle.length]
    rings += `<path d="${d}" stroke="${color}" stroke-width="${fmt(2 * out)}" fill="${color}" />${small.map((draw) => draw(out, color)).join('')}`
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Merged Outline">
<rect width="100%" height="100%" fill="${palette.background}" />
<g stroke-linejoin="round" stroke-linecap="round">${rings}</g>
<path d="${d}" fill="${ink}" />${small.map((draw) => draw(0, ink)).join('')}
</svg>`
  return { svg, width, height, stats: { glyphCount: letters.length, shapeCount: shapes.length, svgBytes: svg.length } }
}

export const mergedOutlineTool: ToolDefinition = {
  id: 'merged-outline',
  name: '融边字 Merged Outline',
  description: '字和小图形外面套一圈圈等宽的色带，挨得近的融成一块，最外圈就是这个词自己的形状。',
  engineVersion: 'merged-outline@1',
  canvas: { width: 1600, height: 2000 },
  prepareFor: (parameters, loadAsset, inputs = {}) => loadTypeFace(faceOf(parameters[FACE]), loadAsset, inputs.word ?? ''),
  inputs: [{ id: 'word', kind: 'text', label: '字 Word', defaultValue: '一起玩', minLength: 1, maxLength: 24 }],
  parameters: [
    { id: BANDS, kind: 'range', label: '圈数 Bands', min: 1, max: 9, step: 1, defaultValue: 3 },
    { id: WIDTH, kind: 'range', label: '带宽 Width', min: 10, max: 110, step: 2, defaultValue: 40 },
    { id: LOOSE, kind: 'range', label: '松散 Loose', hint: '0 是排整齐，越大每个字越歪、大小越不同。', min: 0, max: 1, step: 0.05, defaultValue: 0.5 },
    { id: SHAPES, kind: 'select', label: '小图形 Shapes', options: ['mixed', 'none', ...SHAPE_KINDS], optionLabels: { mixed: '混合 Mixed', none: '没有 None', dots: '圆点 Dots', sparks: '星光 Sparks', flowers: '花 Flowers', drops: '水滴 Drops' }, defaultValue: 'mixed' },
    { id: PUSH, kind: 'range', label: '外推 Push', hint: '色带从字里往外走。整数的时候画面和 0 一样，所以能无缝循环。', min: 0, max: 6, step: 0.01, defaultValue: 0 },
    { id: FACE, kind: 'select', label: '字体 Face', options: Object.keys(FACES), optionLabels: FACE_LABELS, defaultValue: 'heavy' },
    { id: PALETTE_PARAMETER, kind: 'select', label: '配色 Palette', options: photoPalettes.map((preset) => preset.id), optionLabels: Object.fromEntries(photoPalettes.map((preset) => [preset.id, preset.label])), defaultValue: 'studio-white' },
  ],
  palettes: photoPalettes,
  presets: [
    { id: 'play', label: '一起玩', inputs: { word: '一起玩' }, parameters: { [PALETTE_PARAMETER]: 'signal-blue' } },
    { id: 'hum', label: 'HUM 一圈圈', inputs: { word: 'HUM' }, parameters: { [BANDS]: 9, [WIDTH]: 72, [LOOSE]: 0, [SHAPES]: 'none', [FACE]: 'black', [PALETTE_PARAMETER]: 'ref-white-violet-pink' } },
    { id: 'rain', label: '下雨天', inputs: { word: '下雨天' }, parameters: { [BANDS]: 2, [WIDTH]: 56, [LOOSE]: 0.3, [SHAPES]: 'drops', [PALETTE_PARAMETER]: 'ref-grey-blue' } },
    { id: 'fruit', label: 'RIPE 贴纸', inputs: { word: 'RIPE FRUIT ONLY' }, parameters: { [BANDS]: 2, [WIDTH]: 70, [LOOSE]: 0.8, [SHAPES]: 'flowers', [PALETTE_PARAMETER]: 'ref-orange-black' } },
  ],
  ratios: ['4:5', '3:4', '1:1', '9:16', '16:9'],
  loopDefault: { parameterId: PUSH, to: 1, ease: 'linear', keys: [[0, 0], [1, 1]] },
  run: render,
  summarize: (stats) => [{ label: 'glyphs', value: String(stats.glyphCount ?? 0) }],
}
