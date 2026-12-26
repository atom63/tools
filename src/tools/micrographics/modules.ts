import type { Rng } from '../../engine/rng'
import type { Facts } from './facts'
import { emblem, monogram, symbolLegend } from './marks'
import { sign } from './sign'
import type { symbolDeck } from './symbols'
import type { TextKit } from './text'

export type Flavor = 'label' | 'hud'
export type Script = 'en' | 'zh' | 'mix'

export interface ModuleInfo {
  /** Subject name in Chinese ("灯笼") and in English ("LANTERN"). */
  nameZh: string
  nameEn: string
  seed: number
  edition: string
  engine: string
  canvas: { width: number; height: number }
}

export interface ModuleContext {
  text: TextKit
  /** Canvas px per label unit (about 1 px of a 1200 px wide sheet). */
  u: number
  ink: string
  accent: string
  background: string
  rng: Rng
  facts: Facts
  info: ModuleInfo
  flavor: Flavor
  script: Script
  /** The sheet's symbol library deck: each mark is handed out once. */
  symbols: ReturnType<typeof symbolDeck>
}

/**
 * One micrographic: a size and a drawing at the origin. `draw(p)` takes the boot progress
 * 0..1 (text types out, bars and ticks fill in) and returns SVG in the block's own frame.
 */
export interface Block {
  kind: ModuleKind
  w: number
  h: number
  draw: (p: number) => string
}

function fmt(value: number) {
  return Number(value.toFixed(2)).toString()
}

const pad4 = (value: number) => String(Math.round(Math.abs(value))).padStart(4, '0')
const clamp01 = (t: number) => Math.min(1, Math.max(0, t))
/** How many of `n` parts show at progress p. */
const shown = (n: number, p: number) => Math.ceil(n * clamp01(p))

const KEYS = {
  model: ['MODEL', '型号'],
  serial: ['SERIAL NO.', '序列号'],
  subject: ['SUBJECT', '品名'],
  area: ['AREA', '面积'],
  centroid: ['CENTROID', '重心'],
  bbox: ['BBOX', '外框'],
  seed: ['SEED', '种子'],
  palette: ['PALETTE', '用色'],
  luma: ['LUMA', '明度'],
  source: ['SOURCE', '原图'],
  mask: ['MASK', '抠图'],
  edition: ['EDITION', '版次'],
} as const

type Key = keyof typeof KEYS

function key(ctx: ModuleContext, id: Key) {
  return KEYS[id][ctx.script === 'zh' ? 1 : 0]
}

/** A serial number that belongs to the seed: the same seed always prints the same serial. */
export function serialFor(seed: number) {
  let h = (Math.abs(Math.trunc(seed)) + 0x9e3779b9) >>> 0
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0
  return String(((h ^ (h >>> 16)) >>> 0) % 1000000).padStart(6, '0')
}

function value(ctx: ModuleContext, id: Key): string {
  const { facts, info } = ctx
  switch (id) {
    case 'model':
      return `A63-${info.nameEn.replace(/[^A-Z]/g, '').slice(0, 2) || 'XX'}${String(Math.abs(Math.trunc(info.seed)) % 100).padStart(2, '0')}`
    case 'serial':
      return serialFor(info.seed)
    case 'subject':
      return ctx.script === 'zh' ? info.nameZh : info.nameEn
    case 'area':
      return `${(facts.area * 100).toFixed(1)} %`
    case 'centroid':
      return `${Math.round(facts.centroid.x)}, ${Math.round(facts.centroid.y)}`
    case 'bbox':
      return `${Math.round(facts.box.w)}×${Math.round(facts.box.h)}`
    case 'seed':
      return String(info.seed)
    case 'palette':
      return ctx.script === 'zh' ? `${facts.colours.length} 色` : `${facts.colours.length} INKS`
    case 'luma':
      return facts.luma.toFixed(2)
    case 'source':
      return `${facts.source.width}×${facts.source.height}`
    case 'mask':
      return `${facts.mask.source.toUpperCase()} ${facts.mask.tolerance ? Math.round(facts.mask.tolerance) : `${Math.round(facts.area * 100)}%`}`
    case 'edition':
      return info.edition
  }
}

function hairline(ctx: ModuleContext) {
  return fmt(Math.max(1, ctx.u * (ctx.flavor === 'hud' ? 0.8 : 1)))
}

/** KEY / VALUE rows, keys light and values bold, like the back of a power adapter. */
function spec(ctx: ModuleContext): Block {
  const pool: Key[] = ['model', 'serial', 'subject', 'area', 'centroid', 'bbox', 'seed', 'palette', 'luma', 'source', 'mask']
  const rows = ctx.rng.int(3, 5)
  const picked: Key[] = []
  while (picked.length < rows) {
    const id = ctx.rng.pick(pool)
    if (!picked.includes(id)) picked.push(id)
  }
  const size = 11 * ctx.u
  const lead = 14 * ctx.u
  const sep = ctx.flavor === 'hud' ? ' // ' : ''
  const keyW = Math.max(...picked.map((id) => ctx.text.width(key(ctx, id) + sep, size, { light: true }))) + 12 * ctx.u
  const valW = Math.max(...picked.map((id) => ctx.text.width(value(ctx, id), size, { bold: true })))
  return {
    kind: 'spec',
    w: keyW + valW,
    h: rows * lead - (lead - size),
    draw: (p) =>
      picked
        .map((id, i) => {
          const t = clamp01(p * rows - i)
          const y = i * lead + size * 0.8
          return ctx.text.draw(key(ctx, id) + sep, 0, y, size, { light: true, progress: t }) + ctx.text.draw(value(ctx, id), keyW, y, size, { bold: true, progress: t })
        })
        .join(''),
  }
}

/** Interleaved 2 of 5 bars for the serial number: a real symbology, encoding a real number. */
const I25 = ['NNWWN', 'WNNNW', 'NWNNW', 'WWNNN', 'NNWNW', 'WNWNN', 'NWWNN', 'NNNWW', 'WNNWN', 'NWNWN']

function barcode(ctx: ModuleContext): Block {
  const digits = serialFor(ctx.info.seed) + String(Math.abs(Math.trunc(ctx.info.seed)) % 100).padStart(2, '0')
  const n = 1.6 * ctx.u
  const wide = n * 2.5
  const widths: number[] = [n, n, n, n] // start: bar space bar space
  for (let i = 0; i < digits.length; i += 2) {
    const a = I25[Number(digits[i])]
    const b = I25[Number(digits[i + 1])]
    for (let j = 0; j < 5; j += 1) widths.push(a[j] === 'W' ? wide : n, b[j] === 'W' ? wide : n)
  }
  widths.push(wide, n, n) // stop: wide bar, space, bar
  const w = widths.reduce((sum, v) => sum + v, 0)
  const barH = 32 * ctx.u
  const size = 9 * ctx.u
  const caption = `${digits.slice(0, 1)} ${digits.slice(1, 5)} ${digits.slice(5)}`
  return {
    kind: 'barcode',
    w: Math.max(w, ctx.text.width(caption, size)),
    h: barH + size * 1.5,
    draw: (p) => {
      let x = 0
      const bars: string[] = []
      const count = shown(widths.length, p)
      widths.slice(0, count).forEach((bw, i) => {
        if (i % 2 === 0) bars.push(`M${fmt(x)} 0h${fmt(bw)}v${fmt(barH)}h${fmt(-bw)}Z`)
        x += bw
      })
      return `<path d="${bars.join('')}" />` + ctx.text.draw(caption, 0, barH + size * 1.3, size, { light: true, progress: p })
    },
  }
}

/** A matrix code: three finder squares and seeded modules. It looks like a QR code and makes no claim to be one. */
function matrix(ctx: ModuleContext): Block {
  const cells = ctx.rng.pick([15, 17, 21])
  const c = (ctx.flavor === 'hud' ? 2.6 : 3) * ctx.u
  const bits = Array.from({ length: cells * cells }, () => ctx.rng.chance(0.47))
  const finder = (i: number, j: number) => {
    const inBox = (r0: number, c0: number) => i >= r0 && i < r0 + 7 && j >= c0 && j < c0 + 7
    for (const [r0, c0] of [
      [0, 0],
      [0, cells - 7],
      [cells - 7, 0],
    ]) {
      if (inBox(r0, c0)) {
        const di = i - r0
        const dj = j - c0
        const ring = Math.min(di, dj, 6 - di, 6 - dj)
        return ring !== 1
      }
      if (i >= r0 - 1 && i <= r0 + 7 && j >= c0 - 1 && j <= c0 + 7) return false
    }
    return undefined
  }
  return {
    kind: 'matrix',
    w: cells * c,
    h: cells * c,
    draw: (p) => {
      const rows = shown(cells, p)
      let d = ''
      for (let i = 0; i < rows; i += 1) {
        for (let j = 0; j < cells; j += 1) {
          const on = finder(i, j) ?? bits[i * cells + j]
          if (on) d += `M${fmt(j * c)} ${fmt(i * c)}h${fmt(c)}v${fmt(c)}h${fmt(-c)}Z`
        }
      }
      return `<path d="${d}" />`
    },
  }
}

/** A registration target. */
function regmark(ctx: ModuleContext): Block {
  const r = ctx.rng.pick([8, 11, 14]) * ctx.u
  const arm = r + 5 * ctx.u
  const filled = ctx.rng.chance(0.5)
  const size = arm * 2
  return {
    kind: 'regmark',
    w: size,
    h: size,
    draw: (p) => {
      if (p <= 0) return ''
      const cx = arm
      const reach = arm * clamp01(p * 1.5)
      return (
        `<g fill="none" stroke="currentColor" stroke-width="${hairline(ctx)}"><circle cx="${fmt(cx)}" cy="${fmt(cx)}" r="${fmt(r * clamp01(p * 2))}" />` +
        `<path d="M${fmt(cx - reach)} ${fmt(cx)}H${fmt(cx + reach)}M${fmt(cx)} ${fmt(cx - reach)}V${fmt(cx + reach)}" /></g>` +
        (filled && p >= 0.5 ? `<circle cx="${fmt(cx)}" cy="${fmt(cx)}" r="${fmt(r * 0.45)}" />` : '')
      )
    },
  }
}

/** A row of invented marks in the manner of certification symbols (never a real mark). */
function icons(ctx: ModuleContext): Block {
  const kinds = Array.from({ length: ctx.rng.int(3, 5) }, () => ctx.rng.pick(['letter', 'caution', 'cross', 'rings', 'star', 'hex', 'drop', 'arrows'] as const))
  const s = 18 * ctx.u
  const gap = 6 * ctx.u
  const sw = hairline(ctx)
  const letter = () => ctx.rng.pick(['A', 'E', 'K', 'R', 'Z', 'M', '6', '3'])
  const letters = kinds.map(letter)
  return {
    kind: 'icons',
    w: kinds.length * s + (kinds.length - 1) * gap,
    h: s,
    draw: (p) =>
      kinds
        .slice(0, shown(kinds.length, p))
        .map((kind, i) => {
          const x = i * (s + gap)
          const c = s / 2
          const g = (body: string) => `<g transform="translate(${fmt(x)} 0)" fill="none" stroke="currentColor" stroke-width="${sw}">${body}</g>`
          switch (kind) {
            case 'letter':
              return g(`<circle cx="${fmt(c)}" cy="${fmt(c)}" r="${fmt(c - 0.5)}" />`) + ctx.text.draw(letters[i], x + c, c + s * 0.2, s * 0.56, { bold: true, anchor: 'middle' })
            case 'caution':
              return g(`<path d="M${fmt(c)} ${fmt(s * 0.06)}L${fmt(s * 0.98)} ${fmt(s * 0.94)}H${fmt(s * 0.02)}Z" />`) + ctx.text.draw('!', x + c, s * 0.84, s * 0.5, { bold: true, anchor: 'middle' })
            case 'cross':
              return g(`<rect x="0.5" y="0.5" width="${fmt(s - 1)}" height="${fmt(s - 1)}" /><path d="M${fmt(s * 0.2)} ${fmt(s * 0.2)}L${fmt(s * 0.8)} ${fmt(s * 0.8)}M${fmt(s * 0.8)} ${fmt(s * 0.2)}L${fmt(s * 0.2)} ${fmt(s * 0.8)}" />`)
            case 'rings':
              return g(`<circle cx="${fmt(s * 0.34)}" cy="${fmt(c)}" r="${fmt(s * 0.3)}" /><circle cx="${fmt(s * 0.66)}" cy="${fmt(c)}" r="${fmt(s * 0.3)}" />`)
            case 'star':
              return g(
                `<path stroke-width="${fmt(Math.max(1.5, ctx.u * 1.8))}" d="${[0, 1, 2, 3]
                  .map((q) => {
                    const a = (q * Math.PI) / 4
                    return `M${fmt(c - Math.cos(a) * c)} ${fmt(c - Math.sin(a) * c)}L${fmt(c + Math.cos(a) * c)} ${fmt(c + Math.sin(a) * c)}`
                  })
                  .join('')}" />`,
              )
            case 'hex':
              return g(`<path d="${Array.from({ length: 6 }, (_, q) => `${q ? 'L' : 'M'}${fmt(c + c * 0.96 * Math.cos((Math.PI / 3) * q))} ${fmt(c + c * 0.96 * Math.sin((Math.PI / 3) * q))}`).join('')}Z" /><circle cx="${fmt(c)}" cy="${fmt(c)}" r="${fmt(c * 0.3)}" />`)
            case 'drop':
              return g(`<path d="M${fmt(c)} ${fmt(s * 0.05)}C${fmt(s * 0.95)} ${fmt(s * 0.6)} ${fmt(s * 0.8)} ${fmt(s * 0.96)} ${fmt(c)} ${fmt(s * 0.96)}C${fmt(s * 0.2)} ${fmt(s * 0.96)} ${fmt(s * 0.05)} ${fmt(s * 0.6)} ${fmt(c)} ${fmt(s * 0.05)}Z" />`)
            case 'arrows':
              return g(`<path d="M${fmt(s * 0.3)} ${fmt(s * 0.95)}V${fmt(s * 0.1)}M${fmt(s * 0.12)} ${fmt(s * 0.3)}L${fmt(s * 0.3)} ${fmt(s * 0.08)}L${fmt(s * 0.48)} ${fmt(s * 0.3)}M${fmt(s * 0.7)} ${fmt(s * 0.05)}V${fmt(s * 0.9)}M${fmt(s * 0.52)} ${fmt(s * 0.7)}L${fmt(s * 0.7)} ${fmt(s * 0.92)}L${fmt(s * 0.88)} ${fmt(s * 0.7)}" />`)
          }
        })
        .join(''),
  }
}

/** A ruler at canvas scale: its numbers are the px it spans. */
function ruler(ctx: ModuleContext): Block {
  const step = 6 * ctx.u
  const ticks = ctx.rng.int(15, 26)
  const w = ticks * step
  const size = 8 * ctx.u
  const pxPerTick = step
  return {
    kind: 'ruler',
    w: w + size * 2,
    h: 12 * ctx.u + size,
    draw: (p) => {
      const n = shown(ticks + 1, p)
      let d = `M0 0H${fmt(w * clamp01(p))}`
      let labels = ''
      for (let i = 0; i < n; i += 1) {
        const long = i % 5 === 0
        d += `M${fmt(i * step)} 0v${fmt((long ? 8 : 4) * ctx.u)}`
        if (long) labels += ctx.text.draw(String(Math.round(i * pxPerTick)), i * step, 11 * ctx.u + size * 0.8, size, { light: true, anchor: i === 0 ? 'start' : 'middle' })
      }
      if (p >= 1) labels += ctx.text.draw('PX', w + size * 0.6, 4 * ctx.u + size * 0.4, size * 0.9, { bold: true })
      return `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${hairline(ctx)}" />${labels}`
    },
  }
}

/** [ NAME ] in heavy caps, the anchor of a cluster. */
function title(ctx: ModuleContext): Block {
  const text = ctx.script === 'zh' ? ctx.info.nameZh : ctx.info.nameEn
  const size = 24 * ctx.u
  const tw = ctx.text.width(text, size, { bold: true, tracking: 0.02 })
  const padX = 12 * ctx.u
  const h = 32 * ctx.u
  const sw = fmt(Math.max(1.5, ctx.u * 2))
  const arm = 5 * ctx.u
  return {
    kind: 'title',
    w: tw + padX * 2,
    h,
    draw: (p) => {
      if (p <= 0) return ''
      const w = tw + padX * 2
      return (
        `<path d="M${fmt(arm)} 0H0V${fmt(h)}H${fmt(arm)}M${fmt(w - arm)} 0H${fmt(w)}V${fmt(h)}H${fmt(w - arm)}" fill="none" stroke="currentColor" stroke-width="${sw}" />` +
        ctx.text.fit(text, { x: 0, y: 0, w, h }, size, { bold: true, tracking: 0.02, progress: p, what: 'title' })
      )
    },
  }
}

/** The edition number, big, with three small lines beside it. */
function bignum(ctx: ModuleContext, accent: boolean): Block {
  const number = ctx.info.edition.replace('No.', '')
  const size = 40 * ctx.u
  const nw = ctx.text.width(number, size, { bold: true, tracking: -0.02 })
  const small = 9 * ctx.u
  const lines = ctx.script === 'zh' ? ['版次 EDITION', `种子 ${ctx.info.seed}`, '输出 就绪'] : ['EDITION', `SEED ${ctx.info.seed}`, 'OUTPUT READY']
  const lw = Math.max(...lines.map((line, i) => ctx.text.width(line, small, { bold: i === 0, light: i > 0 })))
  return {
    kind: 'bignum',
    w: nw + 8 * ctx.u + lw,
    h: size * 0.76,
    draw: (p) => {
      const counted = String(Math.round(Number(number) * clamp01(p * 1.25))).padStart(number.length, '0')
      return (
        ctx.text.draw(counted, 0, size * 0.74, size, { bold: true, tracking: -0.02, fill: accent ? ctx.accent : undefined, progress: p > 0 ? 1 : 0 }) +
        lines.map((line, i) => ctx.text.draw(line, nw + 8 * ctx.u, small * (1.1 + i * 1.25), small, { bold: i === 0, light: i > 0, progress: clamp01(p * 3 - i) })).join('')
      )
    },
  }
}

/** The subject's main colours with their hex values. */
function swatches(ctx: ModuleContext): Block {
  const colours = ctx.facts.colours.slice(0, 4)
  const sw = 38 * ctx.u
  const gap = 6 * ctx.u
  const size = 8 * ctx.u
  return {
    kind: 'swatches',
    w: colours.length * (sw + gap) - gap,
    h: 22 * ctx.u + size * 1.8,
    draw: (p) =>
      colours
        .slice(0, shown(colours.length, p))
        .map((colour, i) => {
          const x = i * (sw + gap)
          return `<rect x="${fmt(x)}" y="0" width="${fmt(sw)}" height="${fmt(22 * ctx.u)}" fill="${colour.hex}" stroke="currentColor" stroke-width="${hairline(ctx)}" />` + ctx.text.draw(colour.hex, x, 22 * ctx.u + size * 1.5, size, { light: true })
        })
        .join(''),
  }
}

/** ▶ STATE — X 0598 / Y 0657 — 597×1150 PX */
function status(ctx: ModuleContext): Block {
  const states = ctx.flavor === 'hud' ? ['ONLINE', 'SYNCING', 'TRACKING', 'LOCKED', 'STANDBY'] : ['INSPECTED', 'PASSED', 'BATCH OK', 'SEALED']
  const state = ctx.script === 'zh' ? ctx.rng.pick(['在线', '已校准', '追踪中', '已锁定']) : ctx.rng.pick(states)
  const { centroid, box } = ctx.facts
  const rest = ` — X ${pad4(centroid.x)} / Y ${pad4(centroid.y)} — ${Math.round(box.w)}×${Math.round(box.h)} PX`
  const size = 10 * ctx.u
  // The state in bold, the readings after it light.
  const stateW = ctx.text.width(state, size, { bold: true })
  return {
    kind: 'status',
    w: stateW + ctx.text.width(rest, size, { light: true }) + 14 * ctx.u,
    h: size * 1.2,
    draw: (p) =>
      (p > 0 ? `<path d="M0 ${fmt(size * 0.15)}L${fmt(size * 0.8)} ${fmt(size * 0.6)}L0 ${fmt(size * 1.05)}Z" />` : '') +
      ctx.text.draw(state, 14 * ctx.u, size * 0.95, size, { bold: true, progress: clamp01(p * 3) }) +
      ctx.text.draw(rest, 14 * ctx.u + stateW, size * 0.95, size, { light: true, progress: clamp01(p * 1.5 - 0.5) }),
  }
}

/**
 * Lines of text stacked at fixed leads from a left inset, the whole block moved so its ink sits
 * in the middle of the box from top to bottom (the same space above the first line as below
 * the last), and recorded for the visual QA check.
 */
function stackedLines(ctx: ModuleContext, what: string, box: { x: number; y: number; w: number; h: number }, x: number, lines: { text: string; size: number; lead: number; bold?: boolean; light?: boolean; progress?: number }[]) {
  const inks = lines.map((line) => ctx.text.ink(line.text, x, line.lead, line.size, { bold: line.bold, light: line.light }))
  const x0 = Math.min(...inks.map((ink) => ink.x))
  const y0 = Math.min(...inks.map((ink) => ink.y))
  const x1 = Math.max(...inks.map((ink) => ink.x + ink.w))
  const y1 = Math.max(...inks.map((ink) => ink.y + ink.h))
  const dy = box.y + (box.h - (y1 - y0)) / 2 - y0
  ctx.text.record(what, box, { x: x0, y: y0 + dy, w: x1 - x0, h: y1 - y0 }, 'y')
  return lines.map((line) => ctx.text.draw(line.text, x, line.lead + dy, line.size, { bold: line.bold, light: line.light, progress: line.progress })).join('')
}

/** A rounded stamp: what the mask found, with a dial set to the tolerance it used, or, where the cut-out came with the picture, to the share of the frame it covers. */
function stamp(ctx: ModuleContext): Block {
  const zh = ctx.script === 'zh'
  const lines = [zh ? '已校验 VALIDATED' : 'VALIDATED', `${key(ctx, 'mask')}: ${value(ctx, 'mask')}`, `INDEX: #${ctx.info.edition.replace('No.', '')}`]
  const size = 9 * ctx.u
  const tw = Math.max(...lines.map((line, i) => ctx.text.width(line, size, { bold: i === 0, light: i > 0 })))
  const dial = 22 * ctx.u
  const w = tw + dial + 28 * ctx.u
  const h = 44 * ctx.u
  const angle = -Math.PI * 0.75 + (Math.min(100, ctx.facts.mask.tolerance || ctx.facts.area * 100) / 100) * Math.PI * 1.5
  return {
    kind: 'stamp',
    w,
    h,
    draw: (p) => {
      if (p <= 0) return ''
      const cx = w - 8 * ctx.u - dial / 2
      const cy = h / 2
      const r = dial / 2
      const needle = angle * clamp01(p * 1.4)
      return (
        `<g fill="none" stroke="currentColor" stroke-width="${hairline(ctx)}"><rect x="0.5" y="0.5" width="${fmt(w - 1)}" height="${fmt(h - 1)}" rx="${fmt(6 * ctx.u)}" /><circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(r)}" /></g>` +
        `<path d="M${fmt(cx)} ${fmt(cy)}L${fmt(cx + Math.sin(needle) * r * 0.75)} ${fmt(cy - Math.cos(needle) * r * 0.75)}" stroke="currentColor" stroke-width="${fmt(Math.max(1.5, ctx.u * 2))}" stroke-linecap="round" />` +
        stackedLines(ctx, 'stamp', { x: 0, y: 0, w: cx - r, h }, 8 * ctx.u, lines.map((line, i) => ({ text: line, size, lead: size * i * 1.22, bold: i === 0, light: i > 0, progress: clamp01(p * 3 - i) })))
      )
    },
  }
}

/** The subject's tone histogram as a strip of dots (big dot = many pixels at that tone). */
function tones(ctx: ModuleContext): Block {
  const bins = ctx.facts.tones
  const pitch = 7 * ctx.u
  const size = 8 * ctx.u
  const label = ctx.script === 'zh' ? '明度分布 LUMA' : 'LUMA HIST.'
  return {
    kind: 'tones',
    w: bins.length * pitch,
    h: pitch * 2 + size * 1.4,
    draw: (p) =>
      `<path d="${bins
        .slice(0, shown(bins.length, p))
        .map((share, i) => {
          const r = Math.max(0.6 * ctx.u, Math.sqrt(share) * pitch * 0.62)
          const cx = i * pitch + pitch / 2
          const cy = pitch
          return `M${fmt(cx - r)} ${fmt(cy)}a${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(r * 2)} 0a${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(-r * 2)} 0Z`
        })
        .join('')}" />` + ctx.text.draw(label, 0, pitch * 2 + size * 1.2, size, { light: true, progress: p }),
  }
}

/** A short CJK line set vertically (in 中英日 mode, katakana too). */
function vertical(ctx: ModuleContext): Block {
  const zh = [`${ctx.info.nameZh}样本`, '规格说明', '切勿折叠', '小心轻放', `编号${ctx.info.edition.replace('No.', '')}`]
  const ja = ['システム', 'サンプル', 'テスト', 'ケンサ']
  const text = ctx.script === 'mix' && ctx.rng.chance(0.5) ? ctx.rng.pick(ja) : ctx.rng.pick(zh)
  const size = 12 * ctx.u
  return {
    kind: 'vertical',
    w: size * 1.2,
    h: Array.from(text).length * size * 1.08 + size * 0.3,
    draw: (p) => ctx.text.drawVertical(text, size * 0.6, 0, size, { progress: p, bold: true }),
  }
}

/** HUD: a ring of ticks with an arc for the subject's share of the frame. */
function gauge(ctx: ModuleContext): Block {
  const r = 26 * ctx.u
  const size = 10 * ctx.u
  const area = ctx.facts.area
  const label = `${(area * 100).toFixed(1)}%`
  return {
    kind: 'gauge',
    w: r * 2,
    h: r * 2 + size * 1.6,
    draw: (p) => {
      if (p <= 0) return ''
      const ticks = 48
      let d = ''
      for (let i = 0; i < shown(ticks, p); i += 1) {
        const a = (i / ticks) * Math.PI * 2 - Math.PI / 2
        const inner = r * (i % 6 === 0 ? 0.78 : 0.86)
        d += `M${fmt(r + Math.cos(a) * inner)} ${fmt(r + Math.sin(a) * inner)}L${fmt(r + Math.cos(a) * r * 0.96)} ${fmt(r + Math.sin(a) * r * 0.96)}`
      }
      const sweep = Math.min(0.999, area * clamp01(p)) * Math.PI * 2
      const ar = r * 0.66
      const end = { x: r + Math.cos(sweep - Math.PI / 2) * ar, y: r + Math.sin(sweep - Math.PI / 2) * ar }
      const arc = sweep > 0.01 ? `<path d="M${fmt(r)} ${fmt(r - ar)}A${fmt(ar)} ${fmt(ar)} 0 ${sweep > Math.PI ? 1 : 0} 1 ${fmt(end.x)} ${fmt(end.y)}" fill="none" stroke="currentColor" stroke-width="${fmt(3 * ctx.u)}" />` : ''
      return `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${hairline(ctx)}" />${arc}` + ctx.text.draw(label, r, r + size * 0.36, size, { bold: true, anchor: 'middle', progress: p }) + ctx.text.draw(ctx.script === 'zh' ? '主体占比' : 'SUBJECT / FRAME', r, r * 2 + size * 1.3, size * 0.8, { anchor: 'middle', progress: p })
    },
  }
}

/** HUD: one bar per main colour, its length the colour's share of the subject. */
function levels(ctx: ModuleContext): Block {
  const colours = ctx.facts.colours.slice(0, 4)
  const size = 8 * ctx.u
  const barW = 90 * ctx.u
  const lead = 12 * ctx.u
  const labelW = ctx.text.width('#000000 ', size)
  return {
    kind: 'levels',
    w: labelW + barW + ctx.text.width(' 100%', size),
    h: colours.length * lead,
    draw: (p) =>
      colours
        .map((colour, i) => {
          const t = clamp01(p * colours.length - i)
          if (t <= 0) return ''
          const y = i * lead
          const len = barW * colour.share * t
          const cells = Math.floor(barW / (4 * ctx.u))
          let ticks = ''
          for (let c = 0; c < cells; c += 1) ticks += `M${fmt(labelW + c * 4 * ctx.u)} ${fmt(y + size * 0.35)}v${fmt(size * 0.3)}`
          return (
            ctx.text.draw(colour.hex, 0, y + size * 0.9, size, { light: true, progress: t }) +
            `<path d="${ticks}" stroke="currentColor" stroke-width="${hairline(ctx)}" opacity="0.5" />` +
            `<rect x="${fmt(labelW)}" y="${fmt(y + size * 0.1)}" width="${fmt(len)}" height="${fmt(size * 0.8)}" />` +
            ctx.text.draw(`${Math.round(colour.share * 100)}%`, labelW + barW + 4 * ctx.u, y + size * 0.9, size, { bold: true, progress: t })
          )
        })
        .join(''),
  }
}

/** Label: a caution box. */
function caution(ctx: ModuleContext): Block {
  const zh = ctx.script === 'zh'
  const lines = zh ? ['注意 CAUTION', '主体已抠出 · 请勿折叠'] : ['CAUTION', 'SUBJECT EXTRACTED — DO NOT FOLD']
  const size = 9 * ctx.u
  const icon = 20 * ctx.u
  const tw = Math.max(ctx.text.width(lines[0], size * 1.2, { bold: true }), ctx.text.width(lines[1], size, { light: true }))
  const w = icon + tw + 22 * ctx.u
  const h = 34 * ctx.u
  return {
    kind: 'caution',
    w,
    h,
    draw: (p) => {
      if (p <= 0) return ''
      const s = icon
      const y0 = (h - s) / 2
      return (
        `<g fill="none" stroke="currentColor" stroke-width="${hairline(ctx)}"><rect x="0.5" y="0.5" width="${fmt(w - 1)}" height="${fmt(h - 1)}" /><path d="M${fmt(6 * ctx.u + s / 2)} ${fmt(y0)}L${fmt(6 * ctx.u + s)} ${fmt(y0 + s)}H${fmt(6 * ctx.u)}Z" /></g>` +
        // The mark sits in the lower, wider part of the triangle, centred across it.
        ctx.text.fit('!', { x: 6 * ctx.u + s * 0.25, y: y0 + s * 0.32, w: s * 0.5, h: s * 0.6 }, s * 0.5, { bold: true }) +
        stackedLines(ctx, 'caution', { x: 0, y: 0, w, h }, icon + 14 * ctx.u, [
          { text: lines[0], size: size * 1.2, lead: 0, bold: true, progress: p },
          { text: lines[1], size, lead: size * 1.5, light: true, progress: clamp01(p * 2 - 1) },
        ])
      )
    },
  }
}

/** Label: the maker's block, as on the back of a product. */
function maker(ctx: ModuleContext): Block {
  const lines = ['AXIS STUDIO™', 'TOOLS.ATOM63.IO', `${ctx.info.engine.toUpperCase()} · ${ctx.info.canvas.width}×${ctx.info.canvas.height}`]
  if (ctx.script !== 'en') lines.push(ctx.script === 'zh' ? '轴工作室 出品' : '轴工作室 · スタジオ')
  const size = 9 * ctx.u
  const lead = 12 * ctx.u
  return {
    kind: 'maker',
    w: Math.max(...lines.map((line, i) => ctx.text.width(line, size, { bold: i === 0, light: i > 0 }))),
    h: lines.length * lead,
    draw: (p) => lines.map((line, i) => ctx.text.draw(line, 0, i * lead + size, size, { bold: i === 0, light: i > 0, progress: clamp01(p * lines.length - i) })).join(''),
  }
}

export type ModuleKind = 'spec' | 'barcode' | 'matrix' | 'regmark' | 'icons' | 'ruler' | 'title' | 'bignum' | 'swatches' | 'status' | 'stamp' | 'tones' | 'vertical' | 'gauge' | 'levels' | 'caution' | 'maker' | 'monogram' | 'symbols' | 'emblem' | 'sign' | 'accent' | 'callout'

/** The modules a flavour draws from, the cluster anchors first. Each list is cycled, so a sheet repeats as little as it can. */
export const FLAVOR_MODULES: Record<Flavor, { anchors: ModuleKind[]; fill: ModuleKind[] }> = {
  label: { anchors: ['title', 'bignum', 'maker', 'monogram'], fill: ['spec', 'barcode', 'icons', 'caution', 'matrix', 'swatches', 'stamp', 'ruler', 'regmark', 'tones', 'vertical', 'symbols', 'emblem', 'monogram', 'sign'] },
  hud: { anchors: ['title', 'bignum', 'gauge', 'emblem'], fill: ['status', 'spec', 'levels', 'matrix', 'tones', 'ruler', 'regmark', 'stamp', 'icons', 'swatches', 'vertical', 'symbols', 'monogram', 'emblem', 'sign'] },
}

export function makeModule(kind: ModuleKind, ctx: ModuleContext, accent = false): Block {
  switch (kind) {
    case 'spec':
      return spec(ctx)
    case 'barcode':
      return barcode(ctx)
    case 'matrix':
      return matrix(ctx)
    case 'regmark':
      return regmark(ctx)
    case 'icons':
      return icons(ctx)
    case 'ruler':
      return ruler(ctx)
    case 'title':
      return title(ctx)
    case 'bignum':
      return bignum(ctx, accent)
    case 'swatches':
      return swatches(ctx)
    case 'status':
      return status(ctx)
    case 'stamp':
      return stamp(ctx)
    case 'tones':
      return tones(ctx)
    case 'vertical':
      return vertical(ctx)
    case 'gauge':
      return gauge(ctx)
    case 'levels':
      return levels(ctx)
    case 'caution':
      return caution(ctx)
    case 'maker':
      return maker(ctx)
    case 'monogram':
      return monogram(ctx)
    case 'symbols':
      return symbolLegend(ctx)
    case 'emblem':
      return emblem(ctx, serialFor(ctx.info.seed))
    case 'sign':
      return sign(ctx)
    case 'accent':
      throw new Error('accents are made by the layout')
    case 'callout':
      throw new Error('callouts are made by the layout')
  }
}

/** A two-line callout label: what is measured, and the measurement. */
export function calloutBlock(ctx: ModuleContext, heading: string, reading: string): Block {
  const size = 10 * ctx.u
  const w = Math.max(ctx.text.width(heading, size * 0.85, { light: true }), ctx.text.width(reading, size, { bold: true }))
  return {
    kind: 'callout',
    w,
    h: size * 2.2,
    draw: (p) => ctx.text.draw(heading, 0, size * 0.85, size * 0.85, { light: true, progress: clamp01(p * 2) }) + ctx.text.draw(reading, 0, size * 2.05, size, { bold: true, progress: clamp01(p * 2 - 1) }),
  }
}

export function calloutText(ctx: ModuleContext, which: 'top' | 'bottom' | 'left' | 'right' | 'centroid') {
  const zh = ctx.script === 'zh'
  const { facts } = ctx
  switch (which) {
    case 'top':
      return [zh ? '顶点 TOP' : 'TOP', `Y ${pad4(facts.top.y)}`]
    case 'bottom':
      return [zh ? '底边 BASE' : 'BASE', `Y ${pad4(facts.bottom.y)}`]
    case 'left':
      return [zh ? '左缘 EDGE' : 'EDGE', `X ${pad4(facts.left.x)}`]
    case 'right':
      return [zh ? '最宽 WIDEST' : 'WIDEST', `${Math.round(facts.right.x - facts.left.x)} PX`]
    case 'centroid':
      return [zh ? '重心 CENTROID' : 'CENTROID', `${pad4(facts.centroid.x)}, ${pad4(facts.centroid.y)}`]
  }
}
