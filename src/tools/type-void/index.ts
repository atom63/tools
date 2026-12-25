import { writePath, type PathPoint } from '../../shape/path'
import { photoPalettes } from '../image/palettes'
import { FACES, FACE_LABELS, faceOf, finer, letterOf, loadTypeFace, moved } from '../pieces/bend'
import { fourColors } from '../pieces/colors'
import { fmt, readable } from '../pieces/draw'
import { PALETTE_PARAMETER } from '../request'
import type { ToolDefinition, ToolOutput, ToolRunRequest } from '../types'

/*
 * A few letters round an empty shape. Each stands on the shape and reaches to the edge of the page, so where the shape
 * comes near an edge the letters are short and wide, and where it leaves room they are long.
 */

const SHAPE = 'void.shape'
const SIZE = 'void.size'
const AWAY = 'void.away'
const ORBIT = 'void.orbit'
const LOOK = 'void.look'
const FACE = 'void.face'

const TAU = Math.PI * 2
/** The fewest letters above the shape or below it: one or two spread over half the page can't be read. */
const FEWEST = 3
/** The least room for a letter, for its height. A narrower one, an I, stands in the middle of it. */
const NARROW = 0.45
/** The space between two words, in letters. */
const SPACE = 0.4
/** How square the corners of the page are for the letters. */
const ROUND = 18

/** How far the edge of a shape is from its middle, by the angle from the top, clockwise; 1 is its widest. */
export const SHAPES: Record<string, (angle: number) => number> = {
  circle: () => 1,
  square: (angle) => 0.8 / Math.max(Math.abs(Math.sin(angle)), Math.abs(Math.cos(angle))),
  flower: (angle) => 0.84 + 0.16 * Math.cos(angle * 6),
  star: (angle) => {
    const half = Math.PI / 5
    const from = Math.abs((((angle % (2 * half)) + 3 * half) % (2 * half)) - half)
    // The straight side between a point, 1 out, and a corner, 0.55 out.
    const [px, py, qx, qy] = [1, 0, 0.55 * Math.cos(half), 0.55 * Math.sin(half)]
    const [dx, dy] = [Math.cos(half - from), Math.sin(half - from)]
    return (px * (qy - py) - py * (qx - px)) / (dx * (qy - py) - dy * (qx - px))
  },
  diamond: (angle) => 1 / (Math.abs(Math.sin(angle)) + Math.abs(Math.cos(angle))),
}

function render(request: ToolRunRequest): ToolOutput {
  const { canvas: { width, height }, parameters, inputs, palette } = request
  const short = Math.min(width, height)
  const margin = short * 0.04
  const shape = SHAPES[String(parameters[SHAPE])] ?? SHAPES.circle
  const radius = (short / 2 - margin) * Number(parameters[SIZE] ?? 0.45)
  const orbit = (Number(parameters[ORBIT] ?? 0) % 1) * TAU
  const away = Number(parameters[AWAY] ?? 0.4)
  // As far as it can go and leave the letters a least height on the near side.
  const least = short * 0.09
  // On a long page it stays near the middle: from one end, the letters at the other are thin rays.
  const [roomX, roomY] = [width, height].map((side) => Math.max(0, Math.min(short * 0.3, side / 2 - margin - radius - least)))
  const [cx, cy] = [width / 2 + roomX * away * Math.sin(orbit), height / 2 - roomY * away * Math.cos(orbit)]
  const gap = short * 0.012
  const inner = (angle: number) => radius * shape(angle)
  const outer = (angle: number) => {
    const [dx, dy] = [Math.sin(angle), -Math.cos(angle)]
    const alongX = dx > 1e-9 ? (width - margin - cx) / dx : dx < -1e-9 ? (margin - cx) / dx : Infinity
    const alongY = dy > 1e-9 ? (height - margin - cy) / dy : dy < -1e-9 ? (margin - cy) / dy : Infinity
    // The corners are a little round, so a letter bends into them.
    return (alongX ** -ROUND + alongY ** -ROUND) ** (-1 / ROUND)
  }
  // Angles are shared out by the room there is between the shape and the edge, so every letter has as much of it.
  const STEPS = 720
  const room = [0]
  // From the left, over the top, to the left again.
  const start = -Math.PI / 2
  for (let i = 0; i < STEPS; i += 1) {
    const angle = start + ((i + 0.5) / STEPS) * TAU
    room.push(room[i] + (outer(angle) ** 2 - inner(angle) ** 2))
  }
  const angleAt = (from: number, to: number) => (share: number) => {
    const want = room[from] + (room[to] - room[from]) * share
    let [low, high] = [from, to]
    while (high - low > 1) {
      const middle = (low + high) >> 1
      if (room[middle] <= want) low = middle
      else high = middle
    }
    return start + ((low + (want - room[low]) / (room[high] - room[low])) / STEPS) * TAU
  }
  const face = faceOf(parameters[FACE])
  const words = (inputs.word ?? '').trim().split(/\s+/).map((word) => [...word].flatMap((char) => letterOf(char, face) ?? [])).filter((word) => word.length)
  const long = (row: typeof words) => row.reduce((sum, word) => sum + word.length, 0)
  // The words part where the two halves come out most alike. One word stands above the shape and below it: all the way
  // round, half of it would be upside down.
  const parts = words.slice(1).map((_, i) => [words.slice(0, i + 1), words.slice(i + 1)])
  const uneven = ([above, below]: typeof parts[number]) => Math.abs(long(above) - long(below))
  const halves = parts.length ? parts.reduce((best, part) => uneven(part) < uneven(best) ? part : best) : words.length ? [words, words] : []
  const set = halves.map((row) => Array.from({ length: Math.ceil(FEWEST / long(row)) }, () => row).flat()
    .flatMap((word, at) => word.map((letter, i) => ({ ...letter, before: at > 0 && i === 0 ? SPACE : 0 }))))
  const colors = fourColors(palette)
  const [, ink, ...others] = colors
  const cells = parameters[LOOK] === 'cells'
  const fills = [ink, ...others]
  const count = set.reduce((sum, letters) => sum + letters.length, 0)
  /** The colour of a cell by its place on the round, where the last stands beside the first. */
  const colorAt = (place: number) => fills[place === count - 1 && count % fills.length === 1 ? 1 : place % fills.length]
  const body = set.flatMap((letters, at) => {
    const foot = at === 1
    const share = angleAt(foot ? STEPS / 2 : 0, foot ? STEPS : STEPS / 2)
    // A narrow letter gets less of the round, but never so little that it is a line.
    const wides = letters.map(({ wide }) => Math.max(NARROW, Math.min(1.3, wide)))
    const all = wides.reduce((sum, wide, i) => sum + wide + letters[i].before, 0)
    let from = 0
    return letters.map(({ outline, wide, before }, i) => {
      const full = Math.min(1, wide / NARROW)
      from += before / all
      const to = from + wides[i] / all
      const [a, b] = foot ? [1 - from, 1 - to] : [from, to]
      from = to
      // The letters of the word below stand on the edge of the page, so that it reads from the left as well.
      const place = (inset: number, full = 1) => ({ x, y }: PathPoint): PathPoint => {
        const angle = share(a + (b - a) * (0.5 + (x - 0.5) * full))
        const reach = (at: number) => {
          const [near, far] = [inner(at) + inset, outer(at) - inset]
          return near + (far - near) * (foot ? y : 1 - y)
        }
        // The room beside a letter is as wide at its head as at its foot.
        const [left, right] = [share(a), share(b)]
        const pinch = Math.min(0.2, (inset * 2) / (Math.abs(right - left) * reach(angle)))
        const turned = angle + ((left + right) / 2 - angle) * pinch
        const out = reach(turned)
        return { x: cx + out * Math.sin(turned), y: cy - out * Math.cos(turned) }
      }
      const color = colorAt(foot ? count - 1 - i : i)
      const letter = (fill: string, inset: number) => `<path d="${writePath(moved(finer(outline, 32), place(inset, full)))}" fill="${fill}" />`
      if (!cells) return letter(ink, gap)
      const side = [{ to: 'M', points: [{ x: 0, y: 0 }] }, { to: 'L', points: [{ x: 1, y: 0 }] }, { to: 'L', points: [{ x: 1, y: 1 }] }, { to: 'L', points: [{ x: 0, y: 1 }] }, { to: 'Z', points: [] }] as Parameters<typeof finer>[0]
      return `<path d="${writePath(moved(finer(side, 96), place(0)))}" fill="${color}" stroke="${color}" />${letter(readable(color, colors), gap * 1.6)}`
    })
  }).join('\n')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Type Void">
<rect width="100%" height="100%" fill="${palette.background}" />
${body}
</svg>`
  return { svg, width, height, stats: { glyphCount: count, voidX: Number(fmt(cx)), voidY: Number(fmt(cy)), svgBytes: svg.length } }
}

export const typeVoidTool: ToolDefinition = {
  id: 'type-void',
  name: '空心字 Type Void',
  description: '几个大字围着一个空的形状，从形状撑到纸边。空的地方靠近哪边，那边的字就压短，另一边拉长。',
  engineVersion: 'type-void@1',
  canvas: { width: 1600, height: 2000 },
  prepareFor: (parameters, loadAsset, inputs = {}) => loadTypeFace(faceOf(parameters[FACE]), loadAsset, inputs.word ?? ''),
  inputs: [{ id: 'word', kind: 'text', label: '字 Word（上下各一半）', defaultValue: 'OPEN SPACE', minLength: 1, maxLength: 16 }],
  parameters: [
    { id: SHAPE, kind: 'select', label: '空的形状 Shape', options: Object.keys(SHAPES), optionLabels: { circle: '圆 Circle', square: '方 Square', flower: '花 Flower', star: '星 Star', diamond: '菱形 Diamond' }, defaultValue: 'circle' },
    { id: SIZE, kind: 'range', label: '大小 Size', min: 0.2, max: 0.75, step: 0.01, defaultValue: 0.45 },
    { id: AWAY, kind: 'range', label: '偏离 Off centre', hint: '空的形状离中间多远。0 是正中间。', min: 0, max: 1, step: 0.01, defaultValue: 0.5 },
    { id: ORBIT, kind: 'range', label: '绕行 Orbit', hint: '空的形状往哪边偏，一圈是 1，字跟着变长变短。整数的时候画面和 0 一样，所以能无缝循环。偏离是 0 的时候不动。', min: 0, max: 4, step: 0.01, defaultValue: 0 },
    { id: LOOK, kind: 'select', label: '样子 Look', options: ['letters', 'cells'], optionLabels: { letters: '只有字 Letters', cells: '每个字一块颜色 Colour cells' }, defaultValue: 'cells' },
    { id: FACE, kind: 'select', label: '字体 Face', options: Object.keys(FACES), optionLabels: FACE_LABELS, defaultValue: 'heavy' },
    { id: PALETTE_PARAMETER, kind: 'select', label: '配色 Palette', options: photoPalettes.map((preset) => preset.id), optionLabels: Object.fromEntries(photoPalettes.map((preset) => [preset.id, preset.label])), defaultValue: 'studio-white' },
  ],
  palettes: photoPalettes,
  presets: [
    { id: 'open', label: 'OPEN SPACE', inputs: { word: 'OPEN SPACE' }, parameters: { [PALETTE_PARAMETER]: 'ref-black-yellow-orange', [ORBIT]: 0.12 } },
    { id: 'moon', label: 'MOON 只有字', inputs: { word: 'MOON' }, parameters: { [LOOK]: 'letters', [SIZE]: 0.5, [AWAY]: 1, [ORBIT]: 0.62, [PALETTE_PARAMETER]: 'ref-lemon-black' } },
    { id: 'table', label: 'ROUND TABLE 花', inputs: { word: 'ROUND TABLE' }, parameters: { [SHAPE]: 'flower', [SIZE]: 0.55, [AWAY]: 0.2, [FACE]: 'wide', [PALETTE_PARAMETER]: 'paper-moss' } },
    { id: 'door', label: '下雨了 别出门 方', inputs: { word: '下雨了 别出门' }, parameters: { [SHAPE]: 'square', [SIZE]: 0.6, [ORBIT]: 0.3, [FACE]: 'hanWide', [PALETTE_PARAMETER]: 'ref-grey-blue' } },
  ],
  ratios: ['4:5', '3:4', '1:1', '9:16', '16:9'],
  loopDefault: { parameterId: ORBIT, to: 1, ease: 'linear', keys: [[0, 0], [1, 1]] },
  seedless: true,
  run: render,
  summarize: (stats) => [{ label: 'glyphs', value: String(stats.glyphCount ?? 0) }],
}
