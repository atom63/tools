import type { PathPoint, Segment } from '../../shape/path'
import { photoPalettes } from '../image/palettes'
import { bent, faceOf, FACES, FACE_LABELS, finer, letterOf, loadTypeFace, moved, type TypeFace } from '../pieces/bend'
import { contrast, fmt, readable } from '../pieces/draw'
import { mix } from '../sign-wall/colours'
import { PALETTE_PARAMETER } from '../request'
import type { ToolDefinition, ToolOutput, ToolRunRequest } from '../types'

/*
 * Rings of type that come out from behind a ball. The rings are one another's copies at a fixed ratio, so pushed out
 * by a whole ring the picture is the picture again: every whole number of `push` closes a loop.
 */

const PUSH = 'rings.push'
const LETTERS = 'rings.letters'
const BALL = 'rings.ball'
const BOUNCE = 'rings.bounce'
const SHADE = 'rings.shade'
const FACE = 'rings.face'

/** With `n` letters round it a ring is `TALL / n` of its radius tall, and the next one `STEP / n` larger. */
const TALL = 6
const STEP = 7.5
/** The share of its place a letter takes, and how much wider than drawn a narrow one may be made. */
const FILLS = 0.84
const STRETCH = 1.5
/** The radius a letter of a ring is drawn at once; every ring scales it. */
const DRAWN = 1000
/** Without a ball the smallest ring has this radius, as a share of the page's short side; new ones grow in from there. */
const CORE = 0.03
const GROWS = 1.4
/** The ground left clear round the ball, as a share of the short side. */
const HALO = 0.008
/** A letter on the ball, as a share of its radius, and how far it swells at the most when a ring is pushed out. */
const CELL = 0.25
const SWELL = 0.2
/** The dots of the shade: how far apart, and where the light comes from. */
const DOTS = 0.05
const LIGHT = [-0.48, -0.6, 0.64] as const

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** A character's outline in a place 1 by 1, its middle at 0 across; `wide` = the place's width to its height. */
function fitted(char: string, face: TypeFace, wide: number): Segment[] | undefined {
  const letter = letterOf(char, face)
  if (!letter) return undefined
  const across = Math.min(1, (letter.wide / wide) * STRETCH)
  return moved(letter.outline, ({ x, y }) => ({ x: (x - 0.5) * across, y }))
}

/** The characters that go round; a text of several words keeps a space before it starts again. */
function lettersOf(text: string): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean)
  return [...words.join(' '), ...(words.length > 1 ? [' '] : [])]
}

/** How far the ball swells while a ring is pushed out, 0 where the push starts and ends. */
const swells = (part: number) => (Math.sin(2 * Math.PI * part) * (1 - part)) / 0.77

function render(request: ToolRunRequest): ToolOutput {
  const { canvas: { width, height }, palette, parameters, inputs } = request
  const number = (id: string, fallback: number) => Number(parameters[id] ?? fallback)
  const face = faceOf(parameters[FACE])
  const [cx, cy] = [width / 2, height / 2]
  const short = Math.min(width, height)
  const part = number(PUSH, 0) - Math.floor(number(PUSH, 0))

  const accent = contrast(palette.accent, palette.background) < 1.15 ? palette.ink : palette.accent
  const size = number(BALL, 0.35)
  const radius = short * size * (1 + SWELL * number(BOUNCE, 0.5) * swells(part))
  const halo = size > 0 ? radius + short * HALO : 0

  const words = lettersOf(inputs.ring ?? '')
  const around = words.length ? Math.max(1, Math.round(number(LETTERS, 48) / words.length)) * words.length : 0
  const turn = (2 * Math.PI) / Math.max(1, around)
  const tall = TALL / Math.max(12, around)
  const ratio = 1 + STEP / Math.max(12, around)
  const wide = (Math.min(turn, 0.5) * FILLS) / tall
  const defs = [...new Set(words)].flatMap((char) => {
    const outline = fitted(char, face, wide)
    if (!outline) return []
    const d = bent(finer(outline, 3), ({ x, y }) => {
      const [angle, away] = [x * wide * tall, DRAWN * (1 + tall * (1 - y))]
      return { x: away * Math.sin(angle), y: -away * Math.cos(angle) }
    })
    return [{ char, id: `ring-${char.codePointAt(0)!.toString(16)}`, d }]
  })
  const drawn = new Map(defs.map(({ char, id }) => [char, id]))
  let letters = 0
  const rings: string[] = []
  const core = short * CORE
  const nearest = Math.max(core, halo / (1 + tall))
  // Counted from the ball's size on the page, so another push only moves them.
  const first = Math.floor(Math.log(nearest / short) / Math.log(ratio)) - 1
  const reach = Math.hypot(cx, cy)
  for (let k = first; around > 0; k += 1) {
    const r = short * ratio ** (k + part)
    if (r > reach) break
    if (r < nearest) continue
    const grown = clamp((r / core - 1) / (GROWS - 1), 0, 1)
    if (grown <= 0) continue
    const uses = Array.from({ length: around }, (_, i) => {
      const id = drawn.get(words[i % words.length])
      const angle = turn * (i + 0.5 * (k + part))
      const middle = r * (1 + tall / 2)
      const [x, y] = [cx + middle * Math.sin(angle), cy - middle * Math.cos(angle)]
      const room = r * tall
      if (!id || x < -room || y < -room || x > width + room || y > height + room) return ''
      letters += 1
      return `<use href="#${id}" transform="rotate(${fmt((angle * 180) / Math.PI)})" />`
    }).join('')
    if (uses) rings.push(`<g transform="translate(${fmt(cx)} ${fmt(cy)}) scale(${Number((r / DRAWN).toFixed(6))})"${grown < 1 ? ` opacity="${fmt(grown)}"` : ''}>${uses}</g>`)
  }

  const ball: string[] = []
  if (size > 0) {
    ball.push(`<circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(halo)}" fill="${palette.background}" /><circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(radius)}" fill="${accent}" />`)
    const says = lettersOf(inputs.ball ?? '')
    const outlines = new Map([...new Set(says)].map((char) => [char, fitted(char, face, 1)]))
    const bulged = (x: number, y: number): PathPoint => {
      const far = Math.hypot(x, y)
      const out = far < 1e-6 ? 0 : (0.965 * Math.sin((Math.min(far, 1) * Math.PI) / 2)) / far
      return { x: cx + x * out * radius, y: cy + y * out * radius }
    }
    // One place along and one up, where the same letter stands: the ball too is itself again after every ring.
    const count = Math.ceil(1 / CELL) + 1
    let skin = ''
    for (let j = -count; j < count; j += 1) for (let i = -count; i < count && says.length; i += 1) {
      const [x, y] = [(i + part) * CELL, (j - part) * CELL]
      if (Math.hypot(Math.max(x, 0, -x - CELL), Math.max(y, 0, -y - CELL)) > 0.99) continue
      const outline = outlines.get(says[(((i + j) % says.length) + says.length) % says.length])
      if (!outline) continue
      letters += 1
      skin += bent(finer(outline, 3), (point) => bulged(x + CELL * (0.5 + point.x * 0.9), y + CELL * (0.05 + point.y * 0.9)))
    }
    const lettering = readable(accent, [palette.background, palette.ink])
    const type = skin ? `<path d="${skin}" fill="${lettering}" />` : ''
    const shade = number(SHADE, 0.6)
    // The ball's own colour, darker; a ball that is dark already shows its light side instead.
    const dark = contrast(accent, '#000000') < 2.5
    const print = mix(accent, dark ? '#ffffff' : '#000000', dark ? 0.4 : 0.45)
    let shadow = ''
    if (shade > 0) {
      let dots = ''
      const [steps, rows] = [Math.ceil(1 / DOTS) + 1, Math.ceil(1 / (DOTS * 0.866))]
      for (let j = -rows; j <= rows; j += 1) for (let i = -steps; i <= steps; i += 1) {
        const [x, y] = [(i + (j % 2 ? 0.5 : 0)) * DOTS, j * DOTS * 0.866]
        const flat = Math.hypot(x, y)
        if (flat > 0.985) continue
        const lit = (x * LIGHT[0] + y * LIGHT[1]) * (dark ? -1 : 1) + Math.sqrt(1 - flat * flat) * LIGHT[2]
        const r = Math.min(DOTS * 0.62 * Math.sqrt(clamp(0.42 - lit, 0, 1) * shade * 1.4), 1 - flat) * radius
        if (r < radius * 0.004) continue
        dots += `M${fmt(cx + x * radius - r)} ${fmt(cy + y * radius)}a${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(2 * r)} 0a${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(-2 * r)} 0Z`
      }
      if (dots) shadow = `<path d="${dots}" fill="${print}" />`
    }
    // Dark dots print over light letters; any others go under the type, which stays easy to read.
    const over = !dark && contrast(lettering, '#000000') > contrast(accent, '#000000')
    ball.push(...(over ? [type, shadow] : [shadow, type]).filter(Boolean))
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Type Rings">
<defs><clipPath id="page"><rect width="${width}" height="${height}" /></clipPath>${defs.map(({ id, d }) => `<path id="${id}" d="${d}" />`).join('')}</defs>
<rect width="100%" height="100%" fill="${palette.background}" />
<g clip-path="url(#page)"><g fill="${palette.ink}">${rings.join('')}</g>${ball.join('')}</g>
</svg>`
  return { svg, width, height, stats: { glyphCount: letters, ringCount: rings.length, svgBytes: svg.length } }
}

export const typeRingsTool: ToolDefinition = {
  id: 'type-rings',
  name: '字环 Type Rings',
  description: '一圈圈字从球后面往外推，推满一圈正好接上，可以无缝循环。',
  engineVersion: 'type-rings@1',
  canvas: { width: 1600, height: 2000 },
  prepareFor(parameters, loadAsset, inputs = {}) {
    return loadTypeFace(faceOf(parameters[FACE]), loadAsset, `${inputs.ring ?? ''}${inputs.ball ?? ''}`)
  },
  inputs: [
    { id: 'ring', kind: 'text', label: '圈上的字 Round it', defaultValue: 'HO', minLength: 0, maxLength: 24 },
    { id: 'ball', kind: 'text', label: '球上的字 On the ball', defaultValue: 'HO', minLength: 0, maxLength: 12 },
  ],
  parameters: [
    { id: PUSH, kind: 'range', label: '外推 Push', hint: '往外推了几圈。整数的时候画面和 0 一样，所以动画从 0 走到整数就能无缝循环。', min: 0, max: 12, step: 0.01, defaultValue: 0 },
    { id: LETTERS, kind: 'range', label: '每圈字数 Letters', hint: '会取成词长的整数倍。字越多，圈越密。', min: 16, max: 96, step: 2, defaultValue: 48 },
    { id: BALL, kind: 'range', label: '球的大小 Ball', hint: '0 是没有球，字从中心长出来。', min: 0, max: 0.6, step: 0.01, defaultValue: 0.35 },
    { id: BOUNCE, kind: 'range', label: '弹动 Bounce', hint: '每推出一圈，球跟着弹一下。', min: 0, max: 1, step: 0.05, defaultValue: 0.5 },
    { id: SHADE, kind: 'range', label: '网点阴影 Shade', min: 0, max: 1, step: 0.05, defaultValue: 0.6 },
    { id: FACE, kind: 'select', label: '字体 Face', options: Object.keys(FACES), optionLabels: FACE_LABELS, defaultValue: 'heavy' },
    { id: PALETTE_PARAMETER, kind: 'select', label: '配色 Palette', options: photoPalettes.map((preset) => preset.id), optionLabels: Object.fromEntries(photoPalettes.map((preset) => [preset.id, preset.label])), defaultValue: 'ref-white-red' },
  ],
  palettes: photoPalettes,
  presets: [
    { id: 'ho', label: 'HO HO HO', inputs: { ring: 'HO', ball: 'HO' }, parameters: { [FACE]: 'black' } },
    { id: 'echo', label: '回声', inputs: { ring: '回声', ball: '听' }, parameters: { [LETTERS]: 36, [PALETTE_PARAMETER]: 'ref-cream-blue' } },
    { id: 'tunnel', label: 'OUT 隧道', inputs: { ring: 'OUT', ball: '' }, parameters: { [LETTERS]: 30, [BALL]: 0, [FACE]: 'narrow', [PALETTE_PARAMETER]: 'ref-black-yellow-orange' } },
    { id: 'orbit', label: '绕一圈 AROUND', inputs: { ring: 'ONCE MORE AROUND', ball: '' }, parameters: { [LETTERS]: 64, [BALL]: 0.42, [SHADE]: 1, [FACE]: 'narrow', [PALETTE_PARAMETER]: 'ref-rose-cream' } },
  ],
  seedless: true,
  ratios: ['4:5', '3:4', '1:1', '9:16', '16:9'],
  // Three pushes on the beat and a slow one, and the picture is where it began.
  loopDefault: { parameterId: PUSH, to: 4, ease: 'out', keys: [[0, 0], [0.025, 0], [0.14, 1], [0.255, 2], [0.4, 3], [0.975, 4]] },
  run: render,
  summarize: (stats) => [{ label: 'rings', value: String(stats.ringCount ?? 0) }, { label: 'glyphs', value: String(stats.glyphCount ?? 0) }],
}
