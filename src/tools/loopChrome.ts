import type { ParameterDefinition, ParameterValue } from '../engine/parameterSchema'
import { formatSeedPoint, type SeedBlend } from './seed'
import { findTrack, SEED_TRACK, type Timeline } from './timeline'
import { ATOM63_FONT_APP, ATOM63_TOKENS, type Atom63Mode } from './ds/atom63Tokens.generated'
import type { ToolDefinition } from './types'

/**
 * "With UI" loop frames: the artwork inside a tool-window mock-up whose controls move with
 * the loop (the animated slider glides, the seed counts up, a cursor rides the control being
 * changed). Drawn as plain SVG so it rasterises like any tool output.
 *
 * The window is painted with the Atom63 design system: colours come from the token snapshot
 * (light or dark mode of the modern theme) and type from the DS font stacks, so the exported
 * clip looks like the studio it was made in.
 */
export const UI_FRAME = { width: 1080, height: 1350 }

export type UiFrameMode = Atom63Mode

/** Mixes two #RRGGBB colours in sRGB; `t` is the share of `b`. */
function mixHex(a: string, b: string, t: number) {
  const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)
  return `#${[0, 1, 2].map((i) => Math.round(channel(a, i) * (1 - t) + channel(b, i) * t).toString(16).padStart(2, '0')).join('')}`.toUpperCase()
}

/** The frame's paint roles, read from the DS tokens for one mode. */
export function uiFrameColours(mode: UiFrameMode) {
  const t = ATOM63_TOKENS[mode]
  return {
    ground: mode === 'light' ? t['surface-muted'] : t['surface-page'],
    window: t['surface-panel'],
    line: t['border-subtle'],
    text: t['text-primary'],
    muted: t['text-secondary'],
    track: t['surface-control-hover'],
    field: t['surface-control'],
    knob: mode === 'light' ? t['surface-panel'] : t['text-primary'],
    accent: t['action-primary'],
    accentText: t['text-accent'],
    accentPressed: mixHex(t['action-primary'], t['text-primary'], mode === 'light' ? 0.22 : 0.12),
    onAccent: t['action-primary-foreground'],
  }
}

/** DS app font first (Geist), then CJK faces per platform, as the DS mono stack does. */
const CJK = "'PingFang SC', 'Hiragino Sans GB', 'Noto Sans SC', 'Microsoft YaHei', 'WenQuanYi Zen Hei'"
const SANS = [
  ...ATOM63_FONT_APP.split(',')
    .map((family) => family.trim().replaceAll('"', "'"))
    .filter((family) => family !== 'sans-serif' && !family.includes('Emoji')),
  CJK,
  'sans-serif',
].join(', ')
const MONO = `'Geist Mono', ui-monospace, 'SFMono-Regular', Menlo, Consolas, 'Noto Sans Mono CJK SC', 'WenQuanYi Zen Hei Mono', monospace`

function esc(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

function fmt(value: number) {
  return Number(value.toFixed(2)).toString()
}

function formatValue(definition: ParameterDefinition, value: ParameterValue) {
  if (definition.kind === 'range') {
    const digits = definition.step >= 1 ? 0 : definition.step >= 0.1 ? 1 : 2
    return Number(value).toFixed(digits)
  }
  if (definition.kind === 'select') return definition.optionLabels?.[String(value)] ?? String(value)
  return value ? 'on' : 'off'
}

/** Places a tool's own <svg> document at x, y, w, h inside another SVG. */
function nest(svg: string, x: number, y: number, w: number, h: number) {
  const end = svg.indexOf('>')
  const open = svg
    .slice(0, end)
    .replace(/\swidth="[^"]*"/, '')
    .replace(/\sheight="[^"]*"/, '')
    .replace('<svg', `<svg x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" preserveAspectRatio="xMidYMid meet"`)
  return open + svg.slice(end)
}

function cursor(x: number, y: number, C: ReturnType<typeof uiFrameColours>) {
  return `<g transform="translate(${fmt(x)} ${fmt(y)})"><path d="M0 0 L0 30 L8 23 L14 36 L20 33 L14 21 L25 21 Z" fill="${C.text}" stroke="${C.window}" stroke-width="2.5" stroke-linejoin="round" /></g>`
}

export interface UiFrameOptions {
  tool: ToolDefinition
  svg: string
  /** Tool canvas size, for the artwork's aspect ratio. */
  width: number
  height: number
  timeline: Timeline
  seed: number
  seedBlend?: SeedBlend
  parameters: Record<string, ParameterValue>
  frameIndex: number
  frameCount: number
  /** DS mode the window is painted in. Defaults to dark, the studio's own mode. */
  mode?: UiFrameMode
  /**
   * `@font-face` rules to embed, so Geist renders inside a rasterised frame (an SVG drawn as
   * an image cannot load the page's fonts). Without them the stacks fall back to system faces.
   */
  fontFaceCss?: string
  /** Name of the seed axis row, in the UI language. Pass a localized `tool` for the other labels. */
  seedLabel?: string
}

export function composeUiFrame(options: UiFrameOptions) {
  const { tool, timeline, seed, seedBlend, parameters, frameIndex, frameCount } = options
  const seedTrack = findTrack(timeline, SEED_TRACK)
  const C = uiFrameColours(options.mode ?? 'dark')
  const W = UI_FRAME.width
  const H = UI_FRAME.height
  const pad = 40
  const win = { x: pad, y: pad, w: W - pad * 2, h: H - pad * 2 }
  const titleH = 64
  const panelH = 318
  const inner = 28

  // Artwork area between the title bar and the control panel.
  const art = { x: win.x + inner, y: win.y + titleH, w: win.w - inner * 2, h: win.h - titleH - panelH - inner }
  const scale = Math.min(art.w / options.width, art.h / options.height)
  const aw = options.width * scale
  const ah = options.height * scale
  const ax = art.x + (art.w - aw) / 2
  const ay = art.y + (art.h - ah) / 2

  const parts: string[] = []
  if (options.fontFaceCss) parts.push(`<defs><style>${options.fontFaceCss}</style></defs>`)
  parts.push(`<rect width="${W}" height="${H}" fill="${C.ground}" />`)
  parts.push(`<rect x="${win.x}" y="${win.y}" width="${win.w}" height="${win.h}" rx="22" fill="${C.window}" stroke="${C.line}" stroke-width="1.5" />`)

  // Title bar: window dots, tool name, seed + frame counter.
  const ty = win.y + titleH / 2
  ;[0, 1, 2].forEach((i) => parts.push(`<circle cx="${win.x + 30 + i * 20}" cy="${ty}" r="6" fill="${C.track}" />`))
  parts.push(`<text x="${win.x + 104}" y="${ty + 7}" font-family="${SANS}" font-size="21" font-weight="700" fill="${C.text}">${esc(tool.name)}</text>`)
  parts.push(`<text x="${win.x + win.w - inner}" y="${ty + 6}" text-anchor="end" font-family="${MONO}" font-size="16" fill="${C.muted}">seed ${esc(formatSeedPoint(seed, seedBlend))} · ${String(frameIndex + 1).padStart(3, '0')}/${frameCount}</text>`)

  // Artwork with a hairline frame.
  parts.push(`<rect x="${fmt(ax - 1)}" y="${fmt(ay - 1)}" width="${fmt(aw + 2)}" height="${fmt(ah + 2)}" fill="none" stroke="${C.line}" />`)
  parts.push(nest(options.svg, ax, ay, aw, ah))

  // Control panel: the animated control first, then the tool's other controls, two columns.
  const panel = { x: win.x, y: win.y + win.h - panelH, w: win.w, h: panelH }
  parts.push(`<line x1="${panel.x}" y1="${panel.y}" x2="${panel.x + panel.w}" y2="${panel.y}" stroke="${C.line}" stroke-width="1.5" />`)
  const animated = new Set(timeline.tracks.map((track) => track.target))
  const firstAnimated = timeline.tracks.find((track) => track.target !== SEED_TRACK)?.target
  const shown = [
    ...tool.parameters.filter((item) => animated.has(item.id)),
    ...tool.parameters.filter((item) => !animated.has(item.id)),
  ].slice(0, seedTrack ? 4 : 6)

  const colW = (panel.w - inner * 3) / 2
  const rowH = 82
  let cursorAt: [number, number] | undefined
  shown.forEach((definition, index) => {
    const col = index % 2
    const row = Math.floor(index / 2)
    const x = panel.x + inner + col * (colW + inner)
    const y = panel.y + 34 + row * rowH
    const value = parameters[definition.id] ?? definition.defaultValue
    const active = animated.has(definition.id)
    parts.push(`<text x="${x}" y="${y + 14}" font-family="${SANS}" font-size="18" font-weight="${active ? 700 : 500}" fill="${active ? C.text : C.muted}">${esc(definition.label)}</text>`)
    if (definition.kind === 'range') {
      parts.push(`<text x="${x + colW}" y="${y + 14}" text-anchor="end" font-family="${MONO}" font-size="18" fill="${active ? C.accentText : C.text}">${esc(formatValue(definition, value))}</text>`)
    }
    const ly = y + 40
    if (definition.kind === 'range') {
      const t = Math.min(1, Math.max(0, (Number(value) - definition.min) / Math.max(1e-9, definition.max - definition.min)))
      const kx = x + t * colW
      parts.push(`<rect x="${x}" y="${ly - 3}" width="${fmt(colW)}" height="6" rx="3" fill="${C.track}" />`)
      parts.push(`<rect x="${x}" y="${ly - 3}" width="${fmt(kx - x)}" height="6" rx="3" fill="${active ? C.accent : C.muted}" />`)
      parts.push(`<circle cx="${fmt(kx)}" cy="${ly}" r="${active ? 12 : 9}" fill="${C.knob}" stroke="${active ? C.accent : C.line}" stroke-width="${active ? 3 : 1.5}" />`)
      if (definition.id === firstAnimated) cursorAt = [kx + 2, ly + 4]
    } else {
      parts.push(`<rect x="${x}" y="${ly - 18}" width="${fmt(colW)}" height="36" rx="8" fill="${C.field}" stroke="${C.line}" />`)
      parts.push(`<text x="${x + 14}" y="${ly + 6}" font-family="${SANS}" font-size="17" fill="${C.text}">${esc(formatValue(definition, value))}</text>`)
      parts.push(`<path d="M${fmt(x + colW - 26)} ${ly - 4} l7 8 l7 -8" fill="none" stroke="${C.muted}" stroke-width="2" />`)
    }
  })

  // Seed axis: the seed glides along a track between the keyed seeds, like any slider.
  if (seedTrack) {
    const y = panel.y + 34 + 2 * rowH
    const x = panel.x + inner
    const w = panel.w - inner * 2
    const values = seedTrack.keys.map((key) => Number(key.value))
    const lo = Math.min(...values)
    const hi = Math.max(...values)
    const position = seed + (seedBlend ? (seedBlend.to - seed) * seedBlend.amount : 0)
    const t = hi > lo ? Math.min(1, Math.max(0, (position - lo) / (hi - lo))) : 0.5
    parts.push(`<text x="${x}" y="${y + 14}" font-family="${SANS}" font-size="18" font-weight="700" fill="${C.text}">${esc(options.seedLabel ?? 'Seed')}</text>`)
    parts.push(`<text x="${x + w}" y="${y + 14}" text-anchor="end" font-family="${MONO}" font-size="18" fill="${C.accentText}">${esc(formatSeedPoint(seed, seedBlend))}</text>`)
    const ly = y + 40
    parts.push(`<rect x="${x}" y="${ly - 3}" width="${fmt(w)}" height="6" rx="3" fill="${C.track}" />`)
    values.forEach((value) => {
      const tx = x + (hi > lo ? (value - lo) / (hi - lo) : 0.5) * w
      parts.push(`<rect x="${fmt(tx - 1)}" y="${ly - 10}" width="2" height="20" fill="${C.muted}" />`)
      parts.push(`<text x="${fmt(tx)}" y="${ly + 30}" text-anchor="middle" font-family="${MONO}" font-size="14" fill="${C.muted}">${value}</text>`)
    })
    const kx = x + t * w
    parts.push(`<circle cx="${fmt(kx)}" cy="${ly}" r="12" fill="${C.knob}" stroke="${C.accent}" stroke-width="3" />`)
    if (!firstAnimated) cursorAt = [kx + 2, ly + 4]
  }

  // Loop progress along the bottom edge of the window.
  const progress = (frameIndex + 1) / frameCount
  parts.push(`<rect x="${win.x + inner}" y="${win.y + win.h - 14}" width="${fmt((win.w - inner * 2) * progress)}" height="3" rx="1.5" fill="${C.accent}" opacity="0.55" />`)

  if (cursorAt) parts.push(cursor(cursorAt[0], cursorAt[1], C))

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${parts.join('')}</svg>`
}
