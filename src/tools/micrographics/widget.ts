import type { ResolvedSubject } from '../mask'
import { stampRect, type Occupancy } from '../occupancy'
import { FILTER_CELL, renderFilteredSubject, type ImageFilter } from './filter'
import { bootProgress, modulePicker, sheetRepeats, type Rect } from './layout'
import { makeModule, type Block, type ModuleContext, type ModuleKind } from './modules'

function fmt(value: number, digits = 2) {
  return Number(value.toFixed(digits)).toString()
}

/** One part of a card: a block at a position in the card's own frame. */
interface Part {
  x: number
  y: number
  block: Block
}

/** How a card is built inside. Cards on one sheet never share a template. */
type Template = 'thumb' | 'hero' | 'grid' | 'band' | 'list'
/** How a card is titled. Cards on one sheet never share a header either. */
type Header = 'bar' | 'rule' | 'tab' | 'foot'

interface Card {
  w: number
  h: number
  parts: Part[]
  thumb?: Rect
  /** Hairlines in the card's frame (a path's d). */
  rules: string
  header: Header
  /** Top of the content, below the header. */
  top: number
}

type Picker = ReturnType<typeof modulePicker>

/**
 * Builds one card from a template. Modules come from the sheet's picker, so no module appears
 * on two cards. Sizes are in label units; the card is scaled to its cell afterwards.
 */
function buildCard(ctx: ModuleContext, template: Template, header: Header, pick: Picker): Card {
  const { u } = ctx
  const w = 440 * u
  const pad = 16 * u
  const gap = 12 * u
  const top = header === 'bar' ? 32 * u + pad : header === 'rule' || header === 'tab' ? 36 * u : pad
  const inner = w - pad * 2
  const parts: Part[] = []
  let rules = ''
  const hline = (y: number, x0 = pad, x1 = w - pad) => (rules += `M${fmt(x0)} ${fmt(y)}H${fmt(x1)}`)
  const vline = (x: number, y0: number, y1: number) => (rules += `M${fmt(x)} ${fmt(y0)}V${fmt(y1)}`)
  const fitting = (maxW: number, maxH: number, accent = false) => (kind: ModuleKind) => {
    const block = makeModule(kind, ctx, accent)
    return block.w <= maxW && block.h <= maxH ? block : undefined
  }
  let y = top
  let thumb: Rect | undefined

  if (template === 'thumb') {
    // The subject as a thumbnail on the left, a column of modules beside it, a footer row.
    const side = 156 * u
    thumb = { x: pad, y, w: side, h: side }
    const colX = pad * 2 + side
    const colW = w - colX - pad
    let cy = y
    for (let i = 0; i < 2; i += 1) {
      const block = pick.fill(fitting(colW, side - (cy - y)))
      if (!block) break
      if (i > 0) hline(cy - gap / 2, colX, w - pad)
      parts.push({ x: colX, y: cy, block })
      cy += block.h + gap
    }
    y += Math.max(side, cy - y - gap) + pad
    hline(y - pad / 2)
    let x = pad
    let rowH = 0
    for (let i = 0; i < 2; i += 1) {
      const block = pick.fill(fitting(w - pad - x, 64 * u))
      if (!block) break
      parts.push({ x, y, block })
      x += block.w + gap * 1.6
      rowH = Math.max(rowH, block.h)
    }
    for (const part of parts.filter((p) => p.y === y)) part.y = y + rowH - part.block.h
    y += rowH
  } else if (template === 'hero') {
    // A large hero (gauge, big number or stamp) across the top, then two modules side by side.
    const hero = pick.kind('gauge', fitting(inner, 200 * u, true)) ?? pick.kind('bignum', fitting(inner, 200 * u, true)) ?? pick.fill(fitting(inner, 200 * u, true))
    if (hero) {
      parts.push({ x: pad, y, block: hero })
      const beside = pick.fill(fitting(inner - hero.w - gap * 2, Math.max(hero.h, 60 * u)))
      if (beside) {
        vline(pad + hero.w + gap, y, y + Math.max(hero.h, beside.h))
        parts.push({ x: pad + hero.w + gap * 2, y, block: beside })
      }
      y += Math.max(hero.h, beside?.h ?? 0) + pad
    }
    hline(y - pad / 2)
    const half = (inner - gap * 2) / 2
    const a = pick.fill(fitting(half, 110 * u))
    const b = pick.fill(fitting(half, 110 * u))
    if (a) parts.push({ x: pad, y, block: a })
    if (b) parts.push({ x: pad + half + gap * 2, y, block: b })
    if (a && b) vline(pad + half + gap, y, y + Math.max(a.h, b.h))
    y += Math.max(a?.h ?? 0, b?.h ?? 0)
  } else if (template === 'grid') {
    // Four cells divided by a cross of hairlines.
    const cw = (inner - gap * 2) / 2
    const blocks: (Block | undefined)[] = []
    for (let i = 0; i < 4; i += 1) blocks.push(pick.fill(fitting(cw, 100 * u)))
    const row1 = Math.max(blocks[0]?.h ?? 0, blocks[1]?.h ?? 0)
    const row2 = Math.max(blocks[2]?.h ?? 0, blocks[3]?.h ?? 0)
    blocks.forEach((block, i) => {
      if (!block) return
      const cx = pad + (i % 2) * (cw + gap * 2) + (cw - block.w) / 2
      const cy = y + (i < 2 ? 0 : row1 + gap * 2) + ((i < 2 ? row1 : row2) - block.h) / 2
      parts.push({ x: cx, y: cy, block })
    })
    vline(pad + cw + gap, y, y + row1 + row2 + gap * 2)
    hline(y + row1 + gap)
    y += row1 + row2 + gap * 2
  } else if (template === 'band') {
    // One module scaled up into a band across the card, then a short row of small marks.
    const band = pick.kind('barcode', fitting(inner, 120 * u)) ?? pick.kind('ruler', fitting(inner, 120 * u)) ?? pick.fill(fitting(inner, 120 * u))
    if (band) {
      const k = Math.min(2.4, inner / band.w)
      const scaled: Block = { kind: band.kind, w: band.w * k, h: band.h * k, draw: (p) => `<g transform="scale(${fmt(k, 3)})">${band.draw(p)}</g>` }
      parts.push({ x: pad, y, block: scaled })
      y += scaled.h + pad
    }
    hline(y - pad / 2)
    let x = pad
    let rowH = 0
    for (let i = 0; i < 2; i += 1) {
      const block = pick.fill(fitting(w - pad - x, 70 * u))
      if (!block) break
      parts.push({ x, y, block })
      x += block.w + gap * 2
      rowH = Math.max(rowH, block.h)
    }
    y += rowH
  } else {
    // A list: modules stacked full width, each on its own line, a vertical CJK label down the right.
    const vertical = pick.kind('vertical', fitting(40 * u, 400 * u))
    const listW = inner - (vertical ? vertical.w + gap * 2 : 0)
    let ly = y
    for (let i = 0; i < 2; i += 1) {
      const block = pick.kind('maker', fitting(listW, 90 * u)) ?? pick.fill(fitting(listW, 90 * u))
      if (!block) break
      if (i > 0) hline(ly - gap / 2, pad, pad + listW)
      parts.push({ x: pad, y: ly, block })
      ly += block.h + gap
    }
    if (vertical) {
      parts.push({ x: w - pad - vertical.w, y, block: vertical })
      vline(w - pad - vertical.w - gap, y, Math.max(ly - gap, y + vertical.h))
    }
    y = Math.max(ly - gap, y + (vertical?.h ?? 0))
  }

  const h = y + (header === 'foot' ? 30 * u : pad)
  return { w, h, parts, thumb, rules, header, top }
}

export interface WidgetSheet {
  svg: string
  modules: number
  widgets: number
  /** Modules whose kind already appeared on the sheet (always 0; checked by verify-tools). */
  repeats: number
}

/**
 * The Widget layout: the micrographics leave the photo and gather into cards. Density sets how
 * many: one, two or three. No two cards share a template, a header or a module, so a sheet of
 * cards never repeats a layout structure or a text group.
 */
export function renderWidgets(ctx: ModuleContext, content: Rect, subject: ResolvedSubject, occupancy: Occupancy, boot: number, palette: { background: string; ink: string; accent: string }, density: number, filter: ImageFilter = 'photo'): WidgetSheet {
  const { u } = ctx
  // At most three cards: a sheet has about a dozen distinct modules, and no card repeats another's.
  const count = density < 0.34 ? 1 : density < 0.67 ? 2 : 3
  const pick = modulePicker(ctx)
  pick.take('title')

  const others: Template[] = ['hero', 'grid', 'band', 'list']
  const headers: Header[] = ['rule', 'tab', 'foot']
  for (const list of [others, headers] as (Template | Header)[][]) {
    for (let i = list.length - 1; i > 0; i -= 1) {
      const j = Math.floor(ctx.rng.next() * (i + 1))
      ;[list[i], list[j]] = [list[j], list[i]]
    }
  }
  // The first card always shows the subject; the rest take the other templates in a seeded order.
  const cards = Array.from({ length: count }, (_, i) => buildCard(ctx, i === 0 ? 'thumb' : others[i - 1], i === 0 ? 'bar' : headers[(i - 1) % headers.length], pick))

  // Cells: one card fills the content; two or three stack.
  const cols = 1
  const rows = Math.ceil(count / cols)
  const gutter = 36 * u
  const cellW = (content.w - gutter * (cols - 1)) / cols
  const cellH = (content.h - gutter * (rows - 1)) / rows
  const total = cards.reduce((sum, card) => sum + card.parts.length + 1, 0)
  let order = 0
  const hair = fmt(Math.max(1, u * (ctx.flavor === 'hud' ? 0.8 : 1)))
  const k = subject.scale
  const { bbox } = subject.mask
  let modules = 0
  const zh = ctx.script === 'zh'
  const title = zh ? ctx.info.nameZh : ctx.info.nameEn

  const body = cards
    .map((card, i) => {
      const col = i % cols
      const row = Math.floor(i / cols)
      const scale = Math.min(cellW / card.w, cellH / card.h, count === 1 ? 3 : 2.2)
      const ox = content.x + col * (cellW + gutter) + (cellW - card.w * scale) / 2
      const oy = content.y + row * (cellH + gutter) + (cellH - card.h * scale) / 2
      stampRect(occupancy, ox, oy, card.w * scale, card.h * scale)
      const frameP = bootProgress(boot, order++, total)
      const { w, h } = card
      const index = `${zh ? '组' : 'UNIT'} ${String(i + 1).padStart(2, '0')} / ${ctx.info.edition}`
      let out = ''
      if (frameP > 0) {
        // Card edge: a hairline panel on a label, corner brackets on a screen.
        if (ctx.flavor === 'label') {
          out += `<rect x="0.5" y="0.5" width="${fmt(w - 1)}" height="${fmt(h - 1)}" rx="${fmt(5 * u)}" fill="none" stroke="${palette.ink}" stroke-width="${fmt(Math.max(1.2, u * 1.4))}" />`
        } else {
          const arm = 18 * u * Math.min(1, frameP * 1.5)
          out += `<path d="M0 ${fmt(arm)}V0H${fmt(arm)}M${fmt(w - arm)} 0H${fmt(w)}V${fmt(arm)}M${fmt(w)} ${fmt(h - arm)}V${fmt(h)}H${fmt(w - arm)}M${fmt(arm)} ${fmt(h)}H0V${fmt(h - arm)}" fill="none" stroke="${palette.ink}" stroke-width="${fmt(Math.max(1.5, u * 1.8))}" />`
        }
        // Header: each card on the sheet is titled differently.
        const ink = (text: string, x: number, y: number, size: number, options: Parameters<typeof ctx.text.draw>[4] = {}) => ctx.text.draw(text, x, y, size, { ...options, progress: frameP })
        if (card.header === 'bar') {
          const bar = 32 * u
          if (ctx.flavor === 'label') {
            out += `<path d="M${fmt(5 * u)} 0.5H${fmt(w - 5 * u)}A${fmt(4.5 * u)} ${fmt(4.5 * u)} 0 0 1 ${fmt(w - 0.5)} ${fmt(5 * u)}V${fmt(bar)}H0.5V${fmt(5 * u)}A${fmt(4.5 * u)} ${fmt(4.5 * u)} 0 0 1 ${fmt(5 * u)} 0.5Z" fill="${palette.ink}" />`
            out += ink(title, 16 * u, bar * 0.5 + 6 * u, 16 * u, { bold: true, fill: palette.background, tracking: 0.04 })
            out += ink(index, w - 16 * u, bar * 0.5 + 3.5 * u, 9 * u, { light: true, anchor: 'end', fill: palette.background })
          } else {
            out += ink(`[ ${title} ]`, 16 * u, bar * 0.5 + 5 * u, 14 * u, { bold: true })
            out += `<path d="M${fmt(16 * u)} ${fmt(bar)}H${fmt(w - 16 * u)}" stroke="${palette.ink}" stroke-width="${hair}" opacity="0.7" />`
            out += `<circle cx="${fmt(w - 20 * u)}" cy="${fmt(bar * 0.45)}" r="${fmt(3.5 * u)}" fill="${palette.accent}" />`
          }
        } else if (card.header === 'rule') {
          // Index left, a long rule, a short tick ruler at the right end.
          out += ink(index, 16 * u, 20 * u, 9 * u, { bold: true })
          let ticks = `M${fmt(16 * u)} ${fmt(26 * u)}H${fmt(w - 16 * u)}`
          for (let t = 0; t <= 10; t += 1) ticks += `M${fmt(w - 16 * u - t * 6 * u)} ${fmt(26 * u)}v${fmt(t % 5 === 0 ? -8 * u : -4 * u)}`
          out += `<path d="${ticks}" stroke="${palette.ink}" stroke-width="${hair}" fill="none" />`
        } else if (card.header === 'tab') {
          // A small solid tab at the top-left corner with the unit number.
          const label = `${String(i + 1).padStart(2, '0')}`
          const tw = ctx.text.width(label, 12 * u, { bold: true }) + 16 * u
          out += `<rect x="0" y="0" width="${fmt(tw)}" height="${fmt(22 * u)}" fill="${palette.ink}" />`
          out += ink(label, 8 * u, 15.5 * u, 12 * u, { bold: true, fill: palette.background })
          out += ink(ctx.info.edition, tw + 8 * u, 15 * u, 9 * u, { light: true })
        } else {
          // Foot: no header; the title sits small at the bottom right, under a short rule.
          out += `<path d="M${fmt(w - 16 * u - 60 * u)} ${fmt(h - 26 * u)}H${fmt(w - 16 * u)}" stroke="${palette.ink}" stroke-width="${hair}" />`
          out += ink(`${title} · ${String(i + 1).padStart(2, '0')}`, w - 16 * u, h - 12 * u, 9 * u, { light: true, anchor: 'end' })
        }
        if (card.rules) out += `<path d="${card.rules}" fill="none" stroke="${palette.ink}" stroke-width="${hair}" opacity="${ctx.flavor === 'hud' ? 0.5 : 1}" />`
      }
      if (card.thumb && frameP > 0) {
        const t = card.thumb
        const s = Math.min((t.w * 0.84) / (bbox.w * k), (t.h * 0.84) / (bbox.h * k))
        const tx = t.x + (t.w - bbox.w * k * s) / 2 - bbox.x * k * s
        const ty = t.y + (t.h - bbox.h * k * s) / 2 - bbox.y * k * s
        const c = 8 * u
        out += `<path d="M${fmt(t.x)} ${fmt(t.y + c)}V${fmt(t.y)}H${fmt(t.x + c)}M${fmt(t.x + t.w - c)} ${fmt(t.y)}H${fmt(t.x + t.w)}V${fmt(t.y + c)}M${fmt(t.x + t.w)} ${fmt(t.y + t.h - c)}V${fmt(t.y + t.h)}H${fmt(t.x + t.w - c)}M${fmt(t.x + c)} ${fmt(t.y + t.h)}H${fmt(t.x)}V${fmt(t.y + t.h - c)}" fill="none" stroke="${palette.ink}" stroke-width="${hair}" />`
        out +=
          filter === 'photo'
            ? `<g opacity="${fmt(Math.min(1, frameP * 2))}" transform="translate(${fmt(tx)} ${fmt(ty)}) scale(${fmt(s, 5)})"><g clip-path="url(#mg-subject)"><use href="#mg-img" /></g></g>`
            : `<g opacity="${fmt(Math.min(1, frameP * 2))}">${renderFilteredSubject(subject, { x: tx, y: ty, s }, filter, FILTER_CELL[filter] * u * 0.7, palette).svg}</g>`
      }
      for (const part of card.parts) {
        modules += 1
        const drawn = part.block.draw(bootProgress(boot, order++, total))
        if (drawn) out += `<g transform="translate(${fmt(part.x)} ${fmt(part.y)})">${drawn.replaceAll('currentColor', palette.ink)}</g>`
      }
      return `<g transform="translate(${fmt(ox)} ${fmt(oy)}) scale(${fmt(scale, 4)})" fill="${palette.ink}">${out}</g>`
    })
    .join('')

  const kinds = cards.flatMap((card) => card.parts.map((part) => part.block.kind))
  return { svg: body, modules, widgets: count, repeats: sheetRepeats(kinds) + ctx.symbols.repeats }
}
