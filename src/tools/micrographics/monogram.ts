import type { Block, ModuleContext } from './modules'
import { union, type Box } from './text'

/**
 * Monograms: the subject's initials set in a frame, or a Chinese seal of its name. 16 frames ×
 * 8 arrangements for the Latin monogram, and 5 kinds of seal (white-letter and red-letter
 * squares, a round seal, a single-character badge and a character with the Latin initials).
 */

function fmt(value: number) {
  return Number(value.toFixed(2)).toString()
}

const clamp01 = (t: number) => Math.min(1, Math.max(0, t))
const shown = (n: number, p: number) => Math.ceil(n * clamp01(p))

/** Two initials from the English name: the first letters of two words, or a word's first letter and its next consonant. */
export function initials(name: string) {
  const words = name.split(/[^A-Z0-9]+/).filter(Boolean)
  if (!words.length) return 'A6'
  if (words.length > 1) return words[0][0] + words[1][0]
  const word = words[0]
  const next = Array.from(word.slice(1)).find((char) => !'AEIOU'.includes(char) && char !== word[0]) ?? word[1] ?? '6'
  return word[0] + next
}

export const MONOGRAM_FRAMES = [
  'circle',
  'double',
  'hexagon',
  'diamond',
  'octagon',
  'shield',
  'notched',
  'triangle',
  'rounded',
  'capsule',
  'gear',
  'burst',
  'arch',
  'nested',
  'ticked',
  'bracket',
] as const
export type Frame = (typeof MONOGRAM_FRAMES)[number]

export const MONOGRAM_ARRANGEMENTS = ['pair', 'stack', 'overlap', 'single', 'diagonal', 'split', 'bar', 'mirror'] as const
export type Arrangement = (typeof MONOGRAM_ARRANGEMENTS)[number]

export const SEAL_KINDS = ['white', 'red', 'round', 'badge', 'fusion'] as const
export type SealKind = (typeof SEAL_KINDS)[number]

function poly(c: number, n: number, r: number, rotation: number, inner?: number) {
  const count = inner === undefined ? n : n * 2
  return (
    Array.from({ length: count }, (_, i) => {
      const a = rotation + (Math.PI * 2 * i) / count
      const radius = inner !== undefined && i % 2 ? inner : r
      return `${i ? 'L' : 'M'}${fmt(c + Math.cos(a) * radius)} ${fmt(c + Math.sin(a) * radius)}`
    }).join('') + 'Z'
  )
}

function framePath(frame: Frame, s: number) {
  const c = s / 2
  const e = c - 1
  switch (frame) {
    case 'circle':
      return `<circle cx="${fmt(c)}" cy="${fmt(c)}" r="${fmt(e)}" />`
    case 'double':
      return `<circle cx="${fmt(c)}" cy="${fmt(c)}" r="${fmt(e)}" /><circle cx="${fmt(c)}" cy="${fmt(c)}" r="${fmt(c * 0.84)}" />`
    case 'hexagon':
      return `<path d="${poly(c, 6, e, -Math.PI / 2)}" />`
    case 'diamond':
      return `<path d="${poly(c, 4, e, -Math.PI / 2)}" />`
    case 'octagon':
      return `<path d="${poly(c, 8, e, Math.PI / 8)}" />`
    case 'shield':
      return `<path d="M${fmt(s * 0.08)} ${fmt(s * 0.06)}H${fmt(s * 0.92)}V${fmt(s * 0.52)}C${fmt(s * 0.92)} ${fmt(s * 0.76)} ${fmt(s * 0.72)} ${fmt(s * 0.88)} ${fmt(c)} ${fmt(s * 0.97)}C${fmt(s * 0.28)} ${fmt(s * 0.88)} ${fmt(s * 0.08)} ${fmt(s * 0.76)} ${fmt(s * 0.08)} ${fmt(s * 0.52)}Z" />`
    case 'notched': {
      const n = s * 0.16
      return `<path d="M${fmt(n)} 1H${fmt(s - n)}L${fmt(s - 1)} ${fmt(n)}V${fmt(s - n)}L${fmt(s - n)} ${fmt(s - 1)}H${fmt(n)}L1 ${fmt(s - n)}V${fmt(n)}Z" />`
    }
    case 'triangle':
      return `<path d="M${fmt(c)} 1L${fmt(s - 1)} ${fmt(s * 0.9)}H1Z" />`
    case 'rounded':
      return `<rect x="1" y="1" width="${fmt(s - 2)}" height="${fmt(s - 2)}" rx="${fmt(s * 0.22)}" />`
    case 'capsule':
      return `<rect x="1" y="${fmt(s * 0.2)}" width="${fmt(s - 2)}" height="${fmt(s * 0.6)}" rx="${fmt(s * 0.3)}" />`
    case 'gear': {
      const teeth = 12
      let d = ''
      for (let i = 0; i < teeth * 4; i += 1) {
        const a = (Math.PI * 2 * i) / (teeth * 4) - Math.PI / 2
        const r = i % 4 < 2 ? e : e * 0.86
        d += `${i ? 'L' : 'M'}${fmt(c + Math.cos(a) * r)} ${fmt(c + Math.sin(a) * r)}`
      }
      return `<path d="${d}Z" /><circle cx="${fmt(c)}" cy="${fmt(c)}" r="${fmt(e * 0.74)}" />`
    }
    case 'burst':
      return `<path d="${poly(c, 16, e, -Math.PI / 2, e * 0.86)}" />`
    case 'arch':
      return `<path d="M${fmt(s * 0.1)} ${fmt(s - 1)}V${fmt(c)}A${fmt(c * 0.8)} ${fmt(c * 0.8)} 0 0 1 ${fmt(s * 0.9)} ${fmt(c)}V${fmt(s - 1)}Z" /><path d="M${fmt(s * 0.02)} ${fmt(s - 1)}H${fmt(s * 0.98)}" />`
    case 'nested':
      return `<rect x="1" y="1" width="${fmt(s - 2)}" height="${fmt(s - 2)}" /><path d="${poly(c, 4, e, -Math.PI / 2)}" />`
    case 'ticked': {
      const ticks = Array.from({ length: 4 }, (_, i) => {
        const a = (Math.PI / 2) * i
        return `M${fmt(c + Math.cos(a) * e * 0.78)} ${fmt(c + Math.sin(a) * e * 0.78)}L${fmt(c + Math.cos(a) * (e + 0.5))} ${fmt(c + Math.sin(a) * (e + 0.5))}`
      }).join('')
      return `<circle cx="${fmt(c)}" cy="${fmt(c)}" r="${fmt(e * 0.9)}" /><path d="${ticks}" />`
    }
    case 'bracket': {
      const arm = s * 0.22
      return `<path d="M${fmt(arm)} 1H1V${fmt(s - 1)}H${fmt(arm)}M${fmt(s - arm)} 1H${fmt(s - 1)}V${fmt(s - 1)}H${fmt(s - arm)}" />`
    }
  }
}

/** How much of the box the letters may fill, by frame, and where their centre line sits. */
const FRAME_ROOM: Record<Frame, { room: number; cy: number }> = {
  circle: { room: 0.62, cy: 0.5 },
  double: { room: 0.52, cy: 0.5 },
  hexagon: { room: 0.6, cy: 0.5 },
  diamond: { room: 0.44, cy: 0.5 },
  octagon: { room: 0.64, cy: 0.5 },
  shield: { room: 0.6, cy: 0.47 },
  notched: { room: 0.7, cy: 0.5 },
  triangle: { room: 0.36, cy: 0.64 },
  rounded: { room: 0.7, cy: 0.5 },
  capsule: { room: 0.5, cy: 0.5 },
  gear: { room: 0.5, cy: 0.5 },
  burst: { room: 0.56, cy: 0.5 },
  arch: { room: 0.56, cy: 0.6 },
  nested: { room: 0.46, cy: 0.5 },
  ticked: { room: 0.56, cy: 0.5 },
  bracket: { room: 0.72, cy: 0.5 },
}

export interface MonogramChoice {
  frame?: Frame
  arrangement?: Arrangement
  seal?: SealKind
}

/**
 * A monogram block. `choice` pins the variant (the library sheet uses it); a sheet leaves it out
 * and the seed picks. Chinese and mixed scripts draw a seal more often than not.
 */
export function monogram(ctx: ModuleContext, choice: MonogramChoice = {}): Block {
  const s = ctx.rng.pick([64, 76, 88]) * ctx.u
  const sw = Math.max(1, ctx.u * (ctx.flavor === 'hud' ? 0.8 : 1)) * 1.4
  const zhName = Array.from(ctx.info.nameZh).filter((char) => ctx.text.width(char, 10, { bold: true }) > 0)
  const sealKind = choice.seal ?? (!choice.frame && ctx.script !== 'en' && zhName.length > 0 && ctx.rng.chance(0.6) ? ctx.rng.pick(SEAL_KINDS) : undefined)
  const frame = choice.frame ?? ctx.rng.pick(MONOGRAM_FRAMES)
  const arrangement = choice.arrangement ?? ctx.rng.pick(MONOGRAM_ARRANGEMENTS)
  const pair = initials(ctx.info.nameEn)
  const [a, b] = Array.from(pair)
  const captions: Record<SealKind, string> = { white: '白文 · SEAL', red: '朱文 · SEAL', round: '圆印 · SEAL', badge: '字章 · BADGE', fusion: `合字 · ${pair}` }
  const caption = sealKind ? captions[sealKind] : `MONOGRAM · ${pair}`
  const capSize = 8 * ctx.u
  const capGap = 8 * ctx.u
  const w = Math.max(s, ctx.text.width(caption, capSize, { light: true }))
  const h = s + capGap + capSize
  const ox = (w - s) / 2
  const c = s / 2
  const bold = { bold: true, anchor: 'middle' as const }
  const outline = (body: string, width = sw) => `<g fill="none" stroke="currentColor" stroke-width="${fmt(width)}">${body}</g>`
  /** A glyph drawn as an outline over the ground, so it interlocks with what lies under it. */
  const hollow = (char: string, x: number, y: number, size: number) =>
    `<g fill="${ctx.background}" stroke="currentColor" stroke-width="${fmt((sw * 1.1) / ctx.text.unitScale(size))}">${ctx.text.draw(char, x, y, size, bold)}</g>`

  let body: (p: number) => string
  if (sealKind) {
    const chars = (zhName.length ? zhName : Array.from('印')).slice(0, 4)
    const grid = (inset: number, fill: string | undefined) => {
      const cols = chars.length > 2 ? 2 : 1
      const rows = Math.ceil(chars.length / cols)
      const cell = Math.min((s - inset * 2) / cols, (s - inset * 2) / rows)
      const size = cell * 0.86
      // Columns run right to left, each top to bottom; every character is centred by its ink in its cell.
      const cells = chars.map((_, i) => {
        const col = Math.floor(i / rows)
        const row = i % rows
        const cx = c + (cols === 2 ? (col === 0 ? cell / 2 : -cell / 2) : 0)
        const cy = c + (row - (rows - 1) / 2) * cell
        return { x: cx - cell / 2, y: cy - cell / 2, w: cell, h: cell }
      })
      return (p: number) => {
        if (p >= 1) ctx.text.record('seal.grid', { x: inset, y: inset, w: s - inset * 2, h: s - inset * 2 }, union(chars.map((char, i) => ctx.text.fitBox(char, cells[i], size, { bold: true }))))
        return chars
          .slice(0, shown(chars.length, clamp01(p * 2 - 0.6)))
          .map((char, i) => ctx.text.fit(char, cells[i], size, { bold: true, fill, what: 'seal.cell' }))
          .join('')
      }
    }
    switch (sealKind) {
      case 'white': {
        const glyphs = grid(s * 0.12, ctx.background)
        body = (p) =>
          `<rect width="${fmt(s)}" height="${fmt(s)}" rx="${fmt(s * 0.06)}" />` +
          `<rect x="${fmt(s * 0.05)}" y="${fmt(s * 0.05)}" width="${fmt(s * 0.9)}" height="${fmt(s * 0.9)}" rx="${fmt(s * 0.036)}" fill="none" stroke="${ctx.background}" stroke-width="${fmt(sw * 0.8)}" />` +
          glyphs(p)
        break
      }
      case 'red': {
        const glyphs = grid(s * 0.14, undefined)
        body = (p) => outline(`<rect x="1" y="1" width="${fmt(s - 2)}" height="${fmt(s - 2)}" rx="${fmt(s * 0.04)}" />`, sw * 2.2) + outline(`<rect x="${fmt(s * 0.08)}" y="${fmt(s * 0.08)}" width="${fmt(s * 0.84)}" height="${fmt(s * 0.84)}" />`, sw * 0.7) + glyphs(p)
        break
      }
      case 'round': {
        const size = s * 0.5
        body = (p) =>
          `<circle cx="${fmt(c)}" cy="${fmt(c)}" r="${fmt(c)}" />` +
          `<circle cx="${fmt(c)}" cy="${fmt(c)}" r="${fmt(c * 0.86)}" fill="none" stroke="${ctx.background}" stroke-width="${fmt(sw * 0.8)}" />` +
          (p >= 0.5 ? ctx.text.fit(chars[0], { x: 0, y: 0, w: s, h: s }, size, { bold: true, fill: ctx.background, what: 'seal.round' }) : '')
        break
      }
      case 'badge': {
        const size = s * 0.42
        const tag = ctx.script === 'zh' ? '印' : 'No.'
        body = (p) =>
          outline(`<path d="${poly(c, 6, c - 1, -Math.PI / 2)}" /><path d="${poly(c, 6, c * 0.82, -Math.PI / 2)}" />`) +
          (p >= 0.5 ? ctx.text.fit(chars[0], { x: 0, y: s * 0.18, w: s, h: s * 0.56 }, size, { bold: true, what: 'seal.badge' }) + ctx.text.fit(tag, { x: 0, y: s * 0.76, w: s, h: s * 0.12 }, s * 0.09, { bold: true, what: 'seal.badge.tag' }) : '')
        break
      }
      case 'fusion': {
        // A character in a square, the Latin initials knocked out of a tab on its corner.
        const size = s * 0.56
        const tab = s * 0.34
        body = (p) =>
          outline(`<rect x="1" y="1" width="${fmt(s - 2)}" height="${fmt(s - 2)}" />`) +
          (p >= 0.5 ? ctx.text.fit(chars[0], { x: 0, y: 0, w: s - tab * 0.5, h: s - tab * 0.5 }, size, { bold: true, what: 'seal.fusion' }) : '') +
          `<rect x="${fmt(s - tab)}" y="${fmt(s - tab * 0.62)}" width="${fmt(tab)}" height="${fmt(tab * 0.62)}" />` +
          (p >= 0.7 ? ctx.text.fit(pair, { x: s - tab, y: s - tab * 0.62, w: tab, h: tab * 0.62 }, tab * 0.36, { bold: true, fill: ctx.background, what: 'seal.fusion.tab' }) : '')
        break
      }
    }
  } else {
    const { room: share, cy: cyShare } = FRAME_ROOM[frame]
    const room = s * share
    const cy = s * cyShare
    const roomBox = { x: c - room / 2, y: cy - room / 2, w: room, h: room }
    /** A piece of the letter group: its SVG (empty while it has not appeared yet) and the box it covers when it has. */
    type Part = { svg: string; box: Box }
    const glyph = (text: string, x: number, y: number, size: number, options: Parameters<typeof ctx.text.draw>[4], show = true): Part => ({
      svg: show ? ctx.text.draw(text, x, y, size, options) : '',
      box: ctx.text.ink(text, x, y, size, options),
    })
    const line = (x0: number, y0: number, x1: number, y1: number, width: number): Part => ({
      svg: `<path d="M${fmt(x0)} ${fmt(y0)}L${fmt(x1)} ${fmt(y1)}" stroke="currentColor" stroke-width="${fmt(width)}" />`,
      box: { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) },
    })
    const block = (x: number, y: number, bw: number, bh: number, svg = ''): Part => ({ svg: `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(bw)}" height="${fmt(bh)}" />${svg}`, box: { x, y, w: bw, h: bh } })
    /**
     * Moves the whole group so the ink of all its parts sits on the frame's centre point, and
     * records it: letters set by their advances or baselines sit off-centre in a frame.
     */
    const centred = (parts: Part[], mirror?: Part) => {
      const ink = union(parts.map((part) => part.box))
      const dx = c - (ink.x + ink.w / 2)
      const dy = cy - (ink.y + ink.h / 2)
      ctx.text.record(`monogram.${frame}.${arrangement}`, roomBox, { x: ink.x + dx, y: ink.y + dy, w: ink.w, h: ink.h })
      return `<g transform="translate(${fmt(dx)} ${fmt(dy)})">${parts.map((part) => part.svg).join('')}</g>` + (mirror?.svg ?? '')
    }
    body = (p) => {
      const frameSvg = outline(framePath(frame, s))
      if (p < 0.4) return frameSvg
      const t = clamp01((p - 0.4) / 0.6)
      const late = t > 0.5
      const solid = { bold: true }
      let letters = ''
      switch (arrangement) {
        case 'pair': {
          const size = room / 1.25
          letters = centred([glyph(a + b, 0, 0, size, { ...solid, tracking: -0.06, progress: t })])
          break
        }
        case 'stack': {
          // Two letters one above the other, the same gap above and below the rule between them.
          const size = room / 2.1
          const top = ctx.text.ink(a, 0, 0, size, solid)
          const bottom = ctx.text.ink(b, 0, 0, size, solid)
          const gap = size * 0.16
          const ruleY = top.y + top.h + gap
          const bY = ruleY + gap - bottom.y
          letters = centred([
            glyph(a, -top.x - top.w / 2, 0, size, solid),
            line(-room * 0.32, ruleY, room * 0.32, ruleY, sw * 0.7),
            glyph(b, -bottom.x - bottom.w / 2, bY, size, solid, late),
          ])
          break
        }
        case 'overlap': {
          const size = room / 1.05
          const dx = size * 0.2
          const second = glyph(b, dx, 0, size, bold, late)
          if (second.svg) second.svg = hollow(b, dx, 0, size)
          letters = centred([glyph(a, -dx, 0, size, bold), second])
          break
        }
        case 'single': {
          const size = room * 0.92
          const main = ctx.text.ink(a, 0, 0, size, solid)
          const tag = ctx.text.ink('63', 0, 0, size * 0.24, solid)
          // The serial sits beside the letter's top-right corner, a fixed gap from its ink.
          letters = centred([glyph(a, 0, 0, size, solid), glyph('63', main.x + main.w + size * 0.06 - tag.x, main.y - tag.y, size * 0.24, solid, late)])
          break
        }
        case 'diagonal': {
          // First letter up and left, second down and right, a slash between.
          const size = room * 0.62
          const d = room * 0.22
          letters = centred([
            glyph(a, -d, -d, size, bold),
            line(room * 0.3, -room * 0.3 - size * 0.36, -room * 0.3, room * 0.3 - size * 0.36, sw * 0.8),
            glyph(b, d, d, size, bold, late),
          ])
          break
        }
        case 'split': {
          // Two halves: the first letter solid, the second knocked out of a solid half; each centred in its half.
          const size = room * 0.56
          const half = room * 0.5
          const left = { x: c - half, y: cy - half, w: half, h: half * 2 }
          const right = { x: c, y: cy - half, w: half, h: half * 2 }
          letters =
            `<rect x="${fmt(right.x)}" y="${fmt(right.y)}" width="${fmt(right.w)}" height="${fmt(right.h)}" />` +
            ctx.text.fit(a, left, size, { ...solid, what: 'monogram.split.left' }) +
            (late ? ctx.text.fit(b, right, size, { ...solid, fill: ctx.background, what: 'monogram.split.right' }) : '')
          break
        }
        case 'bar': {
          // The pair over a solid bar with the serial knocked out of it; the serial centred in the bar.
          const size = room / 1.6
          const barH = room * 0.22
          const barW = room * 0.96
          const pairInk = ctx.text.ink(a + b, 0, 0, size, { ...solid, tracking: 0.04 })
          const barY = pairInk.y + pairInk.h + size * 0.14
          const serial = String(Math.abs(Math.trunc(ctx.info.seed)) % 1000).padStart(3, '0')
          const bar = { x: -barW / 2, y: barY, w: barW, h: barH }
          letters = centred([
            glyph(a + b, -pairInk.x - pairInk.w / 2, 0, size, { ...solid, tracking: 0.04 }),
            block(bar.x, bar.y, bar.w, bar.h, late ? ctx.text.fit(serial, bar, barH * 0.6, { ...solid, fill: ctx.background, tracking: 0.2, what: 'monogram.bar.serial' }) : ''),
          ])
          break
        }
        case 'mirror': {
          // The first letter and its mirror image, back to back across the centre line, a hairline between.
          const size = room / 1.35
          const ink = ctx.text.ink(a, 0, 0, size, solid)
          const gap = size * 0.1
          const x = c - gap - ink.x - ink.w
          const y = cy - ink.y - ink.h / 2
          const left = ctx.text.draw(a, x, y, size, solid)
          ctx.text.record('monogram.mirror', roomBox, { x: c - gap - ink.w, y: cy - ink.h / 2, w: (gap + ink.w) * 2, h: ink.h })
          letters =
            left +
            (late ? `<g transform="translate(${fmt(2 * c)} 0) scale(-1 1)">${left}</g>` : '') +
            `<path d="M${fmt(c)} ${fmt(cy - ink.h * 0.55)}V${fmt(cy + ink.h * 0.55)}" stroke="currentColor" stroke-width="${fmt(sw * 0.6)}" />`
          break
        }
      }
      return frameSvg + letters
    }
  }
  return {
    kind: 'monogram',
    w,
    h,
    draw: (p) => {
      if (p <= 0) return ''
      return `<g transform="translate(${fmt(ox)} 0)">${body(p)}</g>` + ctx.text.draw(caption, w / 2, h, capSize, { light: true, anchor: 'middle', progress: clamp01(p * 2 - 1) })
    },
  }
}
