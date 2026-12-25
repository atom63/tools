import { photoPalettes } from '../image/palettes'
import { bent, faceOf, FACES, FACE_LABELS, finer, letterOf, loadTypeFace, type TypeFace } from '../pieces/bend'
import { contrast, fmt, readable } from '../pieces/draw'
import { PALETTE_PARAMETER } from '../request'
import { mix } from '../sign-wall/colours'
import type { ToolDefinition, ToolOutput, ToolRunRequest } from '../types'

/*
 * Words that turn round the tiers of a cone, one word a tier, each tier the other way round from the one above it.
 * Every word stands twice on its tier or more, so half a turn on the picture is the picture again: every whole number
 * of `turn` closes a loop.
 */

const TURN = 'cone.turn'
const TAPER = 'cone.taper'
const TILT = 'cone.tilt'
const BAND = 'cone.band'
const LINES = 'cone.lines'
const FACE = 'cone.face'

const TIERS = 8
/** A tier's own share of a half turn: when the first sets off, how long one takes, and how much later the next goes. */
const SETS_OFF = 0.067
const TAKES = 0.555
const LATER = 0.058
const LATE = 0.174
/** The radius at the foot as a share of the height, a straight tin's and a cone's, and the first tier's of the last. */
const TIN = 0.34
const FOOT = 0.51
const FIRST = 0.375
/** How far a tier reaches up behind the one above it, and how narrow it is there. */
const BEHIND = 0.3
const NECK = 0.56
/** The share of its room a word takes, the gaps between its letters, how far a letter may be drawn out or pressed together,
 *  and how far one that is a mere stroke may. */
const FILLS = 0.72
const GAP = 0.1
const DRAWN_OUT = 3.6
const PRESSED = 0.6
const STROKE = { wide: 0.45, out: 1.8 }
const SPACE = { outline: [], wide: 0.4 }
/** The mark on the top, as a share of the height. */
const MARK = 0.085
/** Where the light falls on the lines, in radians from the front. */
const LIGHT = -0.5
const EDGE = Math.PI / 2

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const range = (from: number, to: number, count: number) => Array.from({ length: count + 1 }, (_, i) => lerp(from, to, i / count))
const inOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - 4 * (1 - t) ** 3)

/** How many half turns the tier has made; whole where `turn` is. */
export function tierTurn(turn: number, tier: number, tiers: number) {
  const later = Math.min(LATER, LATE / Math.max(1, tiers - 1))
  const whole = Math.floor(turn)
  return whole + inOut(clamp((turn - whole - SETS_OFF - later * tier) / (TAKES + LATE - later * (tiers - 1)), 0, 1))
}

/** The letters of each tier: a word each, the ones past the last tier together on it. What no face can draw takes no room. */
function tiersOf(text: string, face: TypeFace) {
  const words = text.trim().split(/\s+/).map((word) => [...word].flatMap((char) => letterOf(char, face) ?? [])).filter((word) => word.length)
  return words.length > TIERS ? [...words.slice(0, TIERS - 1), words.slice(TIERS - 1).flatMap((word, i) => (i ? [SPACE, ...word] : word))] : words
}

type Point = { x: number; y: number }
const line = (points: Point[]) => `M${points.map(({ x, y }) => `${fmt(x)} ${fmt(y)}`).join('L')}Z`

/** The mark on the top as wide as it shows, 1 = from the front: a star of eight points, or a character of its own. */
function mark(char: string, face: TypeFace, { x, y }: Point, size: number, shows: number): string {
  if (char !== '*') {
    const letter = letterOf(char, face)
    if (!letter) return ''
    const across = Math.min(letter.wide, 1.4) * size * 1.7 * shows
    return bent(letter.outline, (point) => ({ x: x + (point.x - 0.5) * across, y: y + (point.y - 0.5) * size * 1.7 }))
  }
  return line(Array.from({ length: 16 }, (_, i) => {
    const out = i % 2 ? size * 0.24 : size
    return { x: x + shows * out * Math.sin((i * Math.PI) / 8), y: y - out * Math.cos((i * Math.PI) / 8) }
  }))
}

function render(request: ToolRunRequest): ToolOutput {
  const { canvas: { width, height }, palette, parameters, inputs } = request
  const number = (id: string, fallback: number) => Number(parameters[id] ?? fallback)
  const face = faceOf(parameters[FACE])
  const [turn, taper, tilt, share, count] = [number(TURN, 0), number(TAPER, 1), number(TILT, 0.24), number(BAND, 0.55), number(LINES, 13)]
  const words = tiersOf(inputs.words ?? '', face)
  const top = [...(inputs.top ?? '').trim()].find((char) => char === '*' || letterOf(char, face))
  const n = Math.max(1, words.length)

  // The body is the ink; what is drawn on it is the ground's colour, and the accent is for the mark and the lines behind.
  const body = palette.ink
  const drawn = readable(body, [palette.background, palette.accent])
  const accent = contrast(palette.accent, palette.background) < 1.15 || palette.accent === body ? mix(palette.background, body, 0.3) : palette.accent
  const marked = contrast(accent, palette.background) < 2.5 ? body : accent

  const slim = lerp(TIN, FOOT, taper)
  const above = top ? MARK * 1.9 : 0
  const tall = Math.min((height * 0.92) / (1 + above + slim * tilt * (2 - taper)), (width * 0.93) / (2 * slim))
  const foot = tall * slim
  const cx = width / 2
  const y = (height - tall * (1 + above + slim * tilt * taper)) / 2 + tall * above
  const step = tall / n
  const radius = (tier: number) => foot * lerp(1, n > 1 ? lerp(FIRST, 1, tier / (n - 1)) : 1, taper)

  let letters = 0
  const tiers = Array.from({ length: n }, (_, tier) => {
    const [y0, y1] = [y + step * tier - (tier ? step * BEHIND : 0), y + step * (tier + 1)]
    const r1 = radius(tier)
    const r0 = tier ? lerp(r1, radius(tier - 1) * NECK, taper) : r1 * lerp(1, 0.045, taper)
    const wide = (at: number) => r0 + (r1 - r0) * Math.max(0, (at - y0) / (y1 - y0)) ** 1.1
    // What has gone round the edge lies on it, so it has no width left to show.
    const on = (angle: number, at: number): Point => {
      const seen = clamp(angle, -EDGE, EDGE)
      return { x: cx + wide(at) * Math.sin(seen), y: at + wide(at) * tilt * Math.cos(seen) }
    }
    const round = range(-EDGE, EDGE, 48)
    const over = step * 0.04
    const side = range(y0, y1 + over, 16)
    const outline = line([...side.map((at) => on(-EDGE, at)), ...round.map((angle) => on(angle, y1 + over)), ...[...side].reverse().map((at) => on(EDGE, at))])
    const parts = [`<path d="${outline}" fill="${body}" />`]

    const turned = tierTurn(turn, tier, n)
    const band = Math.min(step * share * (n > 1 ? lerp(0.7, 1.3, tier / (n - 1)) : 1), step * 0.96)
    const b0 = y1 - band
    let light = share > 0 ? line([...round.map((angle) => on(angle, b0)), ...[...round].reverse().map((angle) => on(angle, y1))]) : ''
    if (count > 0) {
      const pitch = step / count
      const stops = y0 + pitch * (tier === 0 && top ? 1.7 : 0.15)
      // Three lines pass with the tier's own turn and two with the whole, so they never quite stand still.
      const phase = turned * 3 + turn * 2
      for (let at = b0 - pitch * 0.62 + pitch * (phase - Math.floor(phase)); at > stops; at -= pitch) {
        const thin = Math.min(1, (at - stops) / pitch) * clamp((b0 - pitch * 0.3 - at) / (pitch * 0.32), 0, 1)
        if (thin < 0.02) continue
        const thick = (angle: number) => (thin * pitch * (0.1 + 0.66 * Math.max(0, Math.cos(angle - LIGHT)) ** 1.5)) / 2
        light += line([...round.map((angle) => on(angle, Math.max(y0, at - thick(angle)))), ...[...round].reverse().map((angle) => on(angle, at + thick(angle)))])
      }
    }
    if (light) parts.push(`<path d="${light}" fill="${drawn}" />`)

    const set = words[tier] ?? []
    if (set.length && band > 0) {
      const reach = Math.PI * FILLS
      const asDrawn = set.reduce((sum, { wide: own }) => sum + own, 0) * (1 + GAP)
      // A long word gets lower before it gets too narrow to read.
      const high = Math.min(band * 0.76, (reach * r1) / asDrawn / PRESSED)
      // Counted as if a mere stroke were a letter, or its tier would be a fence.
      const natural = set.reduce((sum, { wide: own }) => sum + Math.max(own, 0.7), 0) * (1 + GAP) * high
      const times = Math.max(1, Math.ceil((reach * r1) / natural / DRAWN_OUT))
      const room = reach / times
      const gap = (room * GAP) / Math.max(1, set.length - 1)
      // Narrow letters are drawn out more than wide ones.
      const shares = set.map(({ wide: own }) => own ** 0.65)
      const unit = (room - gap * (set.length - 1)) / shares.reduce((sum, own) => sum + own, 0)
      const every = Math.PI / times
      const start = (tier % 2 ? -1 : 1) * Math.PI * (turned - Math.floor(turned))
      let type = ''
      for (let copy = -2 * times; copy <= 2 * times; copy += 1) {
        let from = start + copy * every - room / 2
        set.forEach(({ outline: glyph, wide: own }, i) => {
          const across = shares[i] * unit
          // An I drawn out as far as an E would be a block.
          const shown = own < STROKE.wide ? Math.min(across, (own * high * STROKE.out) / r1) : across
          const left = from + (across - shown) / 2
          from += across + gap
          if (!glyph.length || left > EDGE || left + shown < -EDGE) return
          letters += 1
          type += bent(finer(glyph, 6), (point) => on(left + point.x * shown, b0 + (band - high) / 2 + point.y * high))
        })
      }
      if (type) parts.push(`<path d="${type}" fill="${body}" />`)
    }
    // An edge all round, or a band in the ground's own colour would melt into it.
    parts.push(`<path d="${outline}" fill="none" stroke="${body}" stroke-width="${fmt(tall * 0.004)}" stroke-linejoin="round" />`)
    // The lid of a tin.
    if (tier === 0 && taper < 1) parts.push(`<ellipse cx="${fmt(cx)}" cy="${fmt(y0)}" rx="${fmt(r0)}" ry="${fmt(r0 * tilt)}" fill="${drawn}" stroke="${body}" stroke-width="${fmt(tall * 0.0075)}" />`)
    return parts.join('')
  }).reverse()

  let behind = ''
  if (count > 0) {
    const pitch = height / 40
    for (let at = -pitch * (turn - Math.floor(turn)); at < height; at += pitch) behind += `M0 ${fmt(at)}H${width}V${fmt(at + pitch * 0.14)}H0Z`
  }
  const topped = top ? mark(top, face, { x: cx, y: y - tall * MARK * 0.8 }, tall * MARK, Math.max(0.06, Math.abs(Math.cos(Math.PI * tierTurn(turn, 0, n))))) : ''

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Type Cone">
<defs><clipPath id="page"><rect width="${width}" height="${height}" /></clipPath></defs>
<rect width="100%" height="100%" fill="${palette.background}" />
<g clip-path="url(#page)">${behind ? `<path d="${behind}" fill="${accent}" />` : ''}${tiers.join('')}${topped ? `<path d="${topped}" fill="${marked}" stroke="${palette.background}" stroke-width="${fmt(tall * 0.008)}" paint-order="stroke" />` : ''}</g>
</svg>`
  return { svg, width, height, stats: { glyphCount: letters, svgBytes: svg.length } }
}

export const typeConeTool: ToolDefinition = {
  id: 'type-cone',
  name: '锥面字 Type Cone',
  description: '一个词一层，绕着锥体转，相邻两层方向相反。转满半圈正好接上，可以无缝循环。',
  engineVersion: 'type-cone@1',
  canvas: { width: 1600, height: 2000 },
  prepareFor: (parameters, loadAsset, inputs = {}) => loadTypeFace(faceOf(parameters[FACE]), loadAsset, `${inputs.words ?? ''}${inputs.top ?? ''}`),
  inputs: [
    { id: 'words', kind: 'text', label: '字，一个空格一层 Words, one a tier', defaultValue: 'ROCK AROUND THE TREE', minLength: 0, maxLength: 48 },
    { id: 'top', kind: 'text', label: '顶上，* 是星 On top, * is a star', defaultValue: '*', minLength: 0, maxLength: 1 },
  ],
  parameters: [
    { id: TURN, kind: 'range', label: '转动 Turn', hint: '转了几个半圈。整数的时候画面和 0 一样，所以动画从 0 走到整数就能无缝循环。', min: 0, max: 8, step: 0.01, defaultValue: 0 },
    { id: TAPER, kind: 'range', label: '锥度 Taper', hint: '1 是锥体，0 是直筒。', min: 0, max: 1, step: 0.05, defaultValue: 1 },
    { id: TILT, kind: 'range', label: '俯视 Tilt', hint: '从多高的地方看下去，越大弧线越弯。', min: 0, max: 0.4, step: 0.01, defaultValue: 0.24 },
    { id: BAND, kind: 'range', label: '字带高度 Band', min: 0.2, max: 0.9, step: 0.05, defaultValue: 0.55 },
    { id: LINES, kind: 'range', label: '横线 Lines', hint: '每层几条，0 是没有。', min: 0, max: 24, step: 1, defaultValue: 13 },
    { id: FACE, kind: 'select', label: '字体 Face', options: Object.keys(FACES), optionLabels: FACE_LABELS, defaultValue: 'heavy' },
    { id: PALETTE_PARAMETER, kind: 'select', label: '配色 Palette', options: photoPalettes.map((preset) => preset.id), optionLabels: Object.fromEntries(photoPalettes.map((preset) => [preset.id, preset.label])), defaultValue: 'ref-forest-lemon' },
  ],
  palettes: photoPalettes,
  presets: [
    { id: 'tree', label: 'ROCK AROUND THE TREE', inputs: { words: 'ROCK AROUND THE TREE', top: '*' }, parameters: { [FACE]: 'black' } },
    { id: 'hill', label: '一层一层往上爬', inputs: { words: '一层 一层 往上爬', top: '' }, parameters: { [LINES]: 9, [PALETTE_PARAMETER]: 'ref-white-red' } },
    { id: 'tin', label: 'OPEN 罐子', inputs: { words: 'KEEP COOL OPEN LATE', top: '' }, parameters: { [TAPER]: 0, [BAND]: 0.75, [LINES]: 8, [FACE]: 'narrow', [PALETTE_PARAMETER]: 'ref-cream-blue' } },
    { id: 'cone', label: '甜筒 MELT', inputs: { words: 'SLOW MELT', top: '' }, parameters: { [LINES]: 20, [TILT]: 0.3, [FACE]: 'wide', [PALETTE_PARAMETER]: 'ref-pink-black' } },
  ],
  seedless: true,
  ratios: ['4:5', '3:4', '1:1', '9:16', '16:9'],
  // The tiers start and stop by themselves, one after the other, so the number runs evenly.
  loopDefault: { parameterId: TURN, to: 2, ease: 'linear', keys: [[0, 0], [1, 2]] },
  run: render,
  summarize: (stats) => [{ label: 'glyphs', value: String(stats.glyphCount ?? 0) }],
}
