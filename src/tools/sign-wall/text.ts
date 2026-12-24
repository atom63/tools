import type { GlyphFont } from '../glyph-fill/font'
import type { Rect } from '../image-stretch/engine'

/** A glyph placed with a full affine (non-uniform scale), in canvas px. */
export interface PlacedGlyph {
  char: string
  sx: number
  sy: number
  tx: number
  ty: number
}

const EM_ASCENT = 0.88

/**
 * Sets a line of text and stretches it, independently in x and y, so its ink fills `rect`
 * exactly: the signwriter's trick of making any name fit any board. Horizontal lines advance
 * by the font's advances; vertical lines stack one em per character, centred on the column.
 */
export function fitLine(font: GlyphFont, text: string, rect: Rect, vertical = false): PlacedGlyph[] {
  const em = font.unitsPerEm
  const items: { char: string; x: number; y: number }[] = []
  let x1 = Infinity
  let y1 = Infinity
  let x2 = -Infinity
  let y2 = -Infinity
  let cursor = 0
  for (const char of Array.from(text)) {
    if (char === ' ') {
      cursor += em * (vertical ? 0.5 : 0.28)
      continue
    }
    const outline = font.outline(char)
    if (!outline) continue
    const advance = font.advance(char) || outline.bbox.x2 - outline.bbox.x1
    const ox = vertical ? -advance / 2 : cursor
    const oy = vertical ? cursor + em * EM_ASCENT : 0
    items.push({ char, x: ox, y: oy })
    x1 = Math.min(x1, ox + outline.bbox.x1)
    x2 = Math.max(x2, ox + outline.bbox.x2)
    y1 = Math.min(y1, oy + outline.bbox.y1)
    y2 = Math.max(y2, oy + outline.bbox.y2)
    cursor += vertical ? em : advance
  }
  if (items.length === 0 || x2 <= x1 || y2 <= y1) return []
  const sx = rect.w / (x2 - x1)
  const sy = rect.h / (y2 - y1)
  const tx = rect.x - x1 * sx
  const ty = rect.y - y1 * sy
  return items.map((item) => ({ char: item.char, sx, sy, tx: tx + item.x * sx, ty: ty + item.y * sy }))
}

function fmt(value: number, digits = 2) {
  return Number(value.toFixed(digits)).toString()
}

/** A run of placed glyphs in one face and one colour. `face` keys the face's outlines in defs. */
export interface PlacedRun {
  fill: string
  face: string
  font: GlyphFont
  glyphs: PlacedGlyph[]
}

/** One `<path>` per distinct character and face in defs, `<use>` with a matrix per placement, grouped by fill. */
export function renderPlaced(runs: PlacedRun[], idPrefix: string) {
  const ids = new Map<string, string>()
  const defs: string[] = []
  const byFill = new Map<string, string[]>()
  for (const run of runs) {
    for (const glyph of run.glyphs) {
      const key = `${run.face}:${glyph.char}`
      let id = ids.get(key)
      if (!id) {
        const outline = run.font.outline(glyph.char)
        if (!outline) continue
        id = `${idPrefix}${ids.size}`
        ids.set(key, id)
        defs.push(`<path id="${id}" d="${outline.d}" />`)
      }
      const use = `<use href="#${id}" transform="matrix(${fmt(glyph.sx, 5)} 0 0 ${fmt(glyph.sy, 5)} ${fmt(glyph.tx)} ${fmt(glyph.ty)})" />`
      const list = byFill.get(run.fill)
      if (list) list.push(use)
      else byFill.set(run.fill, [use])
    }
  }
  const body = [...byFill.entries()].map(([fill, uses]) => `<g fill="${fill}">${uses.join('')}</g>`).join('')
  return { defs: defs.join(''), body, glyphCount: [...byFill.values()].reduce((sum, list) => sum + list.length, 0) }
}
