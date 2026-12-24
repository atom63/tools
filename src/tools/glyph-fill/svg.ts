import type { GlyphFont } from './font'

export interface GlyphUse {
  char: string
  /** Glyph box centre in canvas px. */
  cx: number
  cy: number
  /** Glyph box size (longest side) in canvas px. */
  size: number
  fill: string
}

function fmt(value: number) {
  return Number(value.toFixed(2)).toString()
}

/**
 * Path-only SVG for placed glyphs: each fill character is defined once in <defs> and
 * placed with <use>, grouped by fill colour so the markup stays small.
 */
export function renderGlyphUses(font: GlyphFont, chars: string[], placed: GlyphUse[], idPrefix = 'gf') {
  const defs: string[] = []
  const paths: string[] = []
  const refs = new Map<string, { id: string; index: number; cx: number; cy: number; extent: number }>()
  chars.forEach((char, index) => {
    if (refs.has(char)) return
    const outline = font.outline(char)
    if (!outline) return
    const id = `${idPrefix}-${index}`
    defs.push(`<path id="${id}" d="${outline.d}" />`)
    const { x1, y1, x2, y2 } = outline.bbox
    refs.set(char, { id, index: paths.length, cx: (x1 + x2) / 2, cy: (y1 + y2) / 2, extent: Math.max(x2 - x1, y2 - y1) })
    paths.push(outline.d)
  })

  const byFill = new Map<string, { index: number; uses: string[]; glyphs: number[] }>()
  for (const glyph of placed) {
    const ref = refs.get(glyph.char)
    if (!ref) continue
    const s = glyph.size / ref.extent
    const tx = glyph.cx - ref.cx * s
    const ty = glyph.cy - ref.cy * s
    const use = `<use href="#${ref.id}" transform="translate(${fmt(tx)} ${fmt(ty)}) scale(${s.toFixed(5)})" />`
    let group = byFill.get(glyph.fill)
    if (!group) {
      group = { index: byFill.size, uses: [], glyphs: [] }
      byFill.set(glyph.fill, group)
    }
    group.uses.push(use)
    group.glyphs.push(ref.index, group.index, s, tx, ty)
  }

  const groups = [...byFill.entries()]
  const body = groups.map(([fill, group]) => `<g fill="${fill}">${group.uses.join('')}</g>`).join('')
  // The draw list keeps the SVG's paint order: fill groups in order, glyphs in order within each.
  return { defs: defs.join(''), body, paths, fills: groups.map(([fill]) => fill), glyphs: groups.flatMap(([, group]) => group.glyphs) }
}
