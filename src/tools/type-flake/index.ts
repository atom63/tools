import { photoPalettes } from '../image/palettes'
import { loadFaces, type FaceName } from '../layout/face'
import { FACES, FACE_LABELS, letterIn, moved, plainer, type TypeFace } from '../pieces/bend'
import { writePath, type PathPoint } from '../../shape/path'
import { contrast, fmt } from '../pieces/draw'
import { PALETTE_PARAMETER } from '../request'
import type { ToolDefinition, ToolOutput, ToolRunRequest } from '../types'

/*
 * A word on every arm of a snowflake, read from the middle out, that turns on by one arm at a time and changes its
 * faces half way there, where it is fastest. Lines at even distances run out from it: each is the flake's own outline
 * drawn with a wide pen, with the next narrower pen taken out of it, so they need no distance field.
 */

const TURN = 'flake.turn'
const ARMS = 'flake.arms'
const LINES = 'flake.lines'
const GAP = 'flake.gap'
const TWIGS = 'flake.twigs'
const FACE = 'flake.face'

const MIXED = 'mixed'
/** The mixed faces, as unlike their neighbours as they come; for a character they lack, those that have every script. */
const MIX: FaceName[] = ['hanSans', 'italic', 'spaceMonoBold', 'hanSong', 'bartle', 'youngSerif']
const BEHIND: FaceName[] = ['hanSans', 'hanSong', 'hanWide', 'hanSong', 'hanWide', 'hanSans']
/** The faces are where they were after this many turns, and so is the whole picture. */
export const TURNS = 3

/** A turn's own share of its time: when it sets off and how long it takes; then it lands and swells a little. */
const SETS_OFF = 0.075
const TAKES = 0.594
const LANDS = [0.625, 0.9375] as const
const SHRINKS = 0.13
const SWELLS = 0.03

/* Lengths on a page whose short side is 1600. */
const SHORT = 1600
const SIZE = 0.95
const INNER = 132
const OUTER = 798
const BETWEEN = 22
const TWIG = 24
/** The share of the gap a line takes nearest the flake, and where along the first gap it comes out of it. */
const THICK = 0.6
const COMES_OUT = 0.32
const STROKE = { wide: 0.45, out: 2 }
/** How far the outline the pens follow may leave the letters'. */
const PLAINER = 0.8

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const inOut = (t: number, power = 3.2) => (t < 0.5 ? 0.5 * (2 * t) ** power : 1 - 0.5 * (2 - 2 * t) ** power)
const bump = (t: number, from: number, to: number) => (t > from && t < to ? 0.5 - 0.5 * Math.cos((2 * Math.PI * (t - from)) / (to - from)) : 0)

/** Where a turn of the flake stands: arms turned on (whole at rest), faces changed, and its size. */
export function flakeAt(turn: number) {
  const whole = Math.floor(turn)
  const part = turn - whole
  const way = clamp((part - SETS_OFF) / TAKES, 0, 1)
  return { turned: whole + inOut(way), changed: whole + (way > 0.5 ? 1 : 0), size: 1 - SHRINKS * Math.sin(Math.PI * way) ** 2 + SWELLS * bump(part, ...LANDS) }
}

/** The face at a place round the page once the faces have changed so many times: with each change every arm has another. */
const faceAt = (faces: FaceName[], place: number, changed: number) => faces[(place + 2 * (changed % TURNS)) % faces.length]

const facesFor = (value: unknown, text: string): FaceName[] => (value === MIXED || !(String(value) in FACES) ? [...new Set([...MIX, ...([...text].some((char) => char > '\u024f') ? BEHIND : [])])] : [...new Set([FACES.heavy, FACES[value as TypeFace]])])

/** Whether a loop is a hole so narrow that a pen this wide on each side fills it: it lies in another, and its box is no wider. */
function filled(loop: PathPoint[], loops: PathPoint[][], pen: number): boolean {
  const box = (points: PathPoint[]) => [Math.min(...points.map(({ x }) => x)), Math.min(...points.map(({ y }) => y)), Math.max(...points.map(({ x }) => x)), Math.max(...points.map(({ y }) => y))]
  const [x0, y0, x1, y1] = box(loop)
  return Math.min(x1 - x0, y1 - y0) < 2 * pen && loops.some((other) => {
    if (other === loop) return false
    const [a0, b0, a1, b1] = box(other)
    return a0 < x0 && b0 < y0 && a1 > x1 && b1 > y1
  })
}

/** A line with round ends. */
function bar(x0: number, y0: number, x1: number, y1: number, half: number): string {
  const long = Math.hypot(x1 - x0, y1 - y0)
  const [x, y] = [(-(y1 - y0) / long) * half, ((x1 - x0) / long) * half]
  const round = `A${half} ${half} 0 0 0 `
  return `M${fmt(x0 + x)} ${fmt(y0 + y)}L${fmt(x1 + x)} ${fmt(y1 + y)}${round}${fmt(x1 - x)} ${fmt(y1 - y)}L${fmt(x0 - x)} ${fmt(y0 - y)}${round}${fmt(x0 + x)} ${fmt(y0 + y)}Z`
}

function render(request: ToolRunRequest): ToolOutput {
  const { canvas: { width, height }, palette, parameters, inputs } = request
  const number = (id: string, fallback: number) => Number(parameters[id] ?? fallback)
  const [turn, arms, lines, gap, twigs] = [number(TURN, 0), number(ARMS, 6), number(LINES, 13), number(GAP, 25), number(TWIGS, 1)]
  const one = parameters[FACE] !== undefined && parameters[FACE] !== MIXED ? FACES[parameters[FACE] as TypeFace] : undefined
  const { turned, changed, size } = flakeAt(turn)

  const accent = contrast(palette.accent, palette.background) < 2 ? palette.ink : palette.accent
  const chars = [...(inputs.word ?? '').replace(/\s+/g, '')].filter((char) => facesFor(parameters[FACE], inputs.word ?? '').some((face) => letterIn(char, face)))
  const room = (OUTER - INNER) / Math.max(1, chars.length)
  const high = room - (chars.length > 1 ? BETWEEN : 0)
  const every = 360 / arms

  let letters = 0
  const parts: string[] = []
  // What the pens follow: all of it for the nearest line, and past that without the holes that line has already filled.
  const [near, far]: [string[], string[]] = [[], []]
  for (let arm = 0; arm < arms; arm += 1) {
    // The arm stands at another place once it has turned on, and takes that place's face.
    const place = (((arm + changed) % arms) + arms) % arms
    const word = chars.flatMap((char, i) => {
      const letter = letterIn(char, one ?? faceAt(MIX, place, changed), one ? 'hanSans' : faceAt(BEHIND, place, changed))
      if (!letter) return []
      const foot = INNER + room * i
      // As wide as the wedge is at every height, so the word opens outwards and never meets its neighbour.
      const wedge = (out: number) => (80 + 0.29 * out) * (6 / arms)
      const share = letter.wide < STROKE.wide ? Math.min(1, (letter.wide * high * STROKE.out) / wedge(foot + high / 2)) : 1
      letters += 1
      return [moved(letter.outline, ({ x, y }): PathPoint => {
        const out = foot + high * (1 - y)
        return { x: (x - 0.5) * wedge(out) * share, y: -out }
      })]
    })
    if (word.length) {
      const turnedTo = ` transform="rotate(${fmt(arm * every)})" />`
      parts.push(`<path d="${word.map((outline) => writePath(outline)).join('')}"${turnedTo}`)
      const loops = word.flatMap((outline) => plainer(outline, PLAINER))
      const drawn = (some: PathPoint[][]) => `<path d="${some.map((loop) => `M${loop.map(({ x, y }) => `${fmt(x)} ${fmt(y)}`).join('L')}Z`).join('')}"${turnedTo}`
      near.push(drawn(loops))
      far.push(drawn(loops.filter((loop) => !filled(loop, loops, gap))))
    }
    if (twigs > 0) {
      const reach = twigs * (6 / arms)
      const twig = [bar(0, -262, 0, -668, TWIG / 2)]
      for (const [out, long] of [[385, 58], [490, 88], [590, 64]]) for (const side of [-1, 1]) twig.push(bar(0, -out, side * long * reach * Math.sin(Math.PI / 3), -out - long * reach * 0.5, TWIG / 2))
      const drawn = `<path d="${twig.join('')}" transform="rotate(${fmt((arm + 0.5) * every)})" />`
      for (const list of [parts, near, far]) list.push(drawn)
    }
  }
  const heart = Array.from({ length: arms * 2 }, (_, i) => {
    const [out, angle] = [i % 2 ? 46 : 92, (i * Math.PI) / arms]
    return `${fmt(out * Math.sin(angle))} ${fmt(-out * Math.cos(angle))}`
  })
  for (const list of [parts, near, far]) list.push(`<path d="M${heart.join('L')}Z" />`)

  // Two lines run out with the whole loop and one with every turn, so they never stand still.
  const run = turned + (2 * turn) / TURNS
  const phase = run - Math.floor(run)
  const reach = (lines + 1) * gap
  const pens: string[] = []
  for (let i = lines; i >= 0 && lines > 0; i -= 1) {
    const away = (i + phase) * gap
    const comes = away < gap ? clamp((away / gap - COMES_OUT) / (1 - COMES_OUT), 0, 1) : 1
    const thick = gap * THICK * clamp(1 - away / reach, 0, 1) * comes
    if (thick < 0.6) continue
    const pen = (colour: string, wide: number) => `<use href="#${away - thick / 2 < gap ? 'near' : 'far'}" stroke="${colour}" stroke-width="${fmt(wide)}" />`
    pens.push(pen('#fff', 2 * away + thick), pen('#000', 2 * away - thick))
  }

  const scale = (Math.min(width, height) / SHORT) * SIZE * size
  const lies = `translate(${fmt(width / 2)} ${fmt(height / 2)}) rotate(${fmt((turned * every) % 360)}) scale(${fmt(scale)})`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Type Flake">
<defs><clipPath id="page"><rect width="${width}" height="${height}" /></clipPath>${pens.length ? `<g id="near">${near.join('')}</g><g id="far">${far.join('')}</g><mask id="lines" maskUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}"><g transform="${lies}" fill="none" stroke-linejoin="round">${pens.join('')}</g></mask>` : ''}</defs>
<rect width="100%" height="100%" fill="${palette.background}" />
${pens.length ? `<rect width="${width}" height="${height}" fill="${palette.ink}" mask="url(#lines)" />` : ''}<g clip-path="url(#page)"><g transform="${lies}" fill="${accent}">${parts.join('')}</g></g>
</svg>`
  return { svg, width, height, stats: { glyphCount: letters, svgBytes: svg.length } }
}

export const typeFlakeTool: ToolDefinition = {
  id: 'type-flake',
  name: '字雪花 Type Flake',
  description: '每条臂上写同一个词，一次转一条臂，转到一半换一套字体，外面一圈圈等距的线往外走。',
  engineVersion: 'type-flake@1',
  canvas: { width: 1600, height: 2000 },
  prepareFor: (parameters, loadAsset, inputs = {}) => loadFaces(facesFor(parameters[FACE], inputs.word ?? ''), loadAsset, inputs.word ?? ''),
  inputs: [{ id: 'word', kind: 'text', label: '臂上的字，从中心往外读 On each arm, from the middle out', defaultValue: 'SNOW', minLength: 0, maxLength: 6 }],
  parameters: [
    { id: TURN, kind: 'range', label: '转动 Turn', hint: '转过了几条臂。每 3 次画面和开头一样，所以动画从 0 走到 3 就能无缝循环。', min: 0, max: 12, step: 0.01, defaultValue: 0 },
    { id: ARMS, kind: 'range', label: '几条臂 Arms', min: 4, max: 8, step: 1, defaultValue: 6 },
    { id: LINES, kind: 'range', label: '外圈的线 Lines', hint: '0 是没有。', min: 0, max: 20, step: 1, defaultValue: 13 },
    { id: GAP, kind: 'range', label: '线距 Gap', min: 12, max: 50, step: 1, defaultValue: 25 },
    { id: TWIGS, kind: 'range', label: '枝杈 Twigs', hint: '枝杈伸多长，0 是没有。', min: 0, max: 1.5, step: 0.1, defaultValue: 1 },
    { id: FACE, kind: 'select', label: '字体 Face', hint: '选一种字体，转的时候就不换。', options: [MIXED, ...Object.keys(FACES)], optionLabels: { [MIXED]: '每条臂不同 Mixed', ...FACE_LABELS }, defaultValue: MIXED },
    { id: PALETTE_PARAMETER, kind: 'select', label: '配色 Palette', options: photoPalettes.map((preset) => preset.id), optionLabels: Object.fromEntries(photoPalettes.map((preset) => [preset.id, preset.label])), defaultValue: 'ref-royal-white' },
  ],
  palettes: photoPalettes,
  presets: [
    { id: 'snow', label: 'SNOW', inputs: { word: 'SNOW' }, parameters: {} },
    { id: 'han', label: '大雪', inputs: { word: '大雪' }, parameters: { [LINES]: 10, [GAP]: 34, [PALETTE_PARAMETER]: 'ref-white-red' } },
    { id: 'bloom', label: 'BLOOM', inputs: { word: 'BLOOM' }, parameters: { [ARMS]: 8, [TWIGS]: 0, [PALETTE_PARAMETER]: 'ref-pink-black' } },
    { id: 'spin', label: 'GO', inputs: { word: 'GO' }, parameters: { [ARMS]: 5, [LINES]: 18, [GAP]: 20, [TWIGS]: 0, [FACE]: 'black', [PALETTE_PARAMETER]: 'ref-lemon-black' } },
  ],
  seedless: true,
  ratios: ['4:5', '3:4', '1:1', '9:16', '16:9'],
  // The turns start and stop by themselves, so the number runs evenly.
  loopDefault: { parameterId: TURN, to: TURNS, ease: 'linear', keys: [[0, 0], [1, TURNS]] },
  run: render,
  summarize: (stats) => [{ label: 'glyphs', value: String(stats.glyphCount ?? 0) }],
}
