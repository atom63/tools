import type { Block, ModuleContext } from './modules'
export { initials, monogram } from './monogram'
import { drawSymbol, SYMBOLS, type SymbolDef, type SymbolFamily } from './symbols'

/**
 * The supporting-graphic modules: a monogram (the subject's initials in a frame, or a seal of
 * its Chinese name), a symbol legend (a numbered set of marks from the library) and an emblem
 * (a mark inside a ring of running text). They draw from the sheet's symbol deck, so no mark
 * shows twice on one sheet.
 */

function fmt(value: number) {
  return Number(value.toFixed(2)).toString()
}

const clamp01 = (t: number) => Math.min(1, Math.max(0, t))
const shown = (n: number, p: number) => Math.ceil(n * clamp01(p))

function hairline(ctx: ModuleContext) {
  return Math.max(1, ctx.u * (ctx.flavor === 'hud' ? 0.8 : 1))
}

/**
 * Library marks for a block, taken from the sheet's deck when the block is first drawn (every
 * mark is the same size, so the choice never changes a block's footprint). Blocks that are only
 * measured while the layout searches for room take nothing, so the deck lasts the sheet.
 */
function lazyMarks(ctx: ModuleContext, count: number, families?: SymbolFamily[]) {
  let marks: SymbolDef[] | undefined
  return () => (marks ??= Array.from({ length: count }, () => ctx.symbols.take(families) ?? ctx.symbols.spare()))
}

/** A numbered legend of library marks: a row with codes beneath, a two-row grid, or a row of boxed marks. */
export function symbolLegend(ctx: ModuleContext): Block {
  const style = ctx.rng.pick(['row', 'grid', 'boxed'] as const)
  const count = style === 'grid' ? ctx.rng.pick([6, 8]) : ctx.rng.int(4, 6)
  const take = lazyMarks(ctx, count)
  const s = (style === 'grid' ? 18 : 22) * ctx.u
  const sw = hairline(ctx)
  const gap = (style === 'boxed' ? 0 : 12) * ctx.u
  const pad = style === 'boxed' ? 7 * ctx.u : 0
  const cell = s + pad * 2
  const size = 7 * ctx.u
  const code = (symbol: SymbolDef) => {
    const n = String(SYMBOLS.indexOf(symbol) + 1).padStart(2, '0')
    return ctx.flavor === 'hud' ? `[${n}]` : `S-${n}`
  }
  const cols = style === 'grid' ? count / 2 : count
  const rows = style === 'grid' ? 2 : 1
  const labelH = style === 'boxed' ? 0 : size * 1.9
  const rowH = cell + labelH
  const rowGap = 8 * ctx.u
  const w = cols * cell + (cols - 1) * gap
  const h = rows * rowH + (rows - 1) * rowGap + (style === 'boxed' ? size * 1.9 : 0)
  return {
    kind: 'symbols',
    w,
    h,
    draw: (p) => {
      const marks = take()
      let out = ''
      if (style === 'boxed' && p > 0) {
        out += `<g fill="none" stroke="currentColor" stroke-width="${fmt(sw)}"><rect x="0.5" y="0.5" width="${fmt(w - 1)}" height="${fmt(cell - 1)}" />${Array.from({ length: cols - 1 }, (_, i) => `<path d="M${fmt((i + 1) * cell)} 0V${fmt(cell)}" />`).join('')}</g>`
        out += ctx.text.draw(`${code(marks[0])}–${code(marks[count - 1]).replace(/\D/g, '')}  ${ctx.script === 'zh' ? '辅助图形' : 'SYMBOL SET'}`, 0, h - size * 0.2, size, { light: true, progress: p })
      }
      marks.slice(0, shown(count, p)).forEach((symbol, i) => {
        const col = i % cols
        const row = Math.floor(i / cols)
        const x = col * (cell + gap)
        const y = row * (rowH + rowGap)
        out += drawSymbol(symbol, x + pad, y + pad, s, sw, ctx.background)
        if (style !== 'boxed') out += ctx.text.draw(code(symbol), x + cell / 2, y + cell + size * 1.6, size, { light: true, anchor: 'middle' })
      })
      return out
    },
  }
}

/** A mark inside a ring of running text (the subject, the edition and the serial, round the circle once). */
export function emblem(ctx: ModuleContext, serial: string): Block {
  const d = ctx.rng.pick([96, 112, 128]) * ctx.u
  const r = d / 2
  const sw = hairline(ctx)
  const size = 7.5 * ctx.u
  const band = size * 2.2
  const textR = r - band / 2
  const take = lazyMarks(ctx, 1, ['star', 'geometry', 'technical'])
  const source = ctx.script === 'zh' ? `${ctx.info.nameZh} · ${ctx.info.edition} · ${serial} · ` : `${ctx.info.nameEn} · ${ctx.info.edition} · ${serial} · `
  // Repeat the phrase until it goes round once, then spread the characters evenly.
  const circumference = Math.PI * 2 * textR
  let phrase = source
  while (ctx.text.width(phrase + source, size) <= circumference * 0.92) phrase += source
  const chars = Array.from(phrase)
  const advances = chars.map((char) => ctx.text.width(char, size))
  const total = advances.reduce((sum, a) => sum + a, 0)
  const spread = (circumference - total) / chars.length
  const inner = r * 0.5
  return {
    kind: 'emblem',
    w: d,
    h: d,
    draw: (p) => {
      const [mark] = take()
      if (p <= 0) return ''
      let out = `<g fill="none" stroke="currentColor" stroke-width="${fmt(sw)}"><circle cx="${fmt(r)}" cy="${fmt(r)}" r="${fmt(r - sw / 2)}" /><circle cx="${fmt(r)}" cy="${fmt(r)}" r="${fmt(r - band)}" /></g>`
      let along = 0
      const count = shown(chars.length, p)
      for (let i = 0; i < count; i += 1) {
        const mid = along + advances[i] / 2
        along += advances[i] + spread
        if (chars[i] === ' ') continue
        const deg = (mid / circumference) * 360
        out += `<g transform="translate(${fmt(r)} ${fmt(r)}) rotate(${fmt(deg)}) translate(0 ${fmt(-textR)})">${ctx.text.draw(chars[i], 0, size * 0.36, size, { anchor: 'middle' })}</g>`
      }
      if (p >= 0.5) out += drawSymbol(mark, r - inner * 0.62, r - inner * 0.62, inner * 1.24, sw * 1.2, ctx.background)
      return out
    },
  }
}

/** A small library mark, scattered beside the subject as a supporting graphic. */
export function accent(ctx: ModuleContext, size: number): Block {
  const take = lazyMarks(ctx, 1, ['star', 'geometry'])
  const sw = hairline(ctx)
  return {
    kind: 'accent',
    w: size,
    h: size,
    draw: (p) => {
      const [mark] = take()
      return p > 0 ? drawSymbol(mark, 0, 0, size, sw, ctx.background) : ''
    },
  }
}
