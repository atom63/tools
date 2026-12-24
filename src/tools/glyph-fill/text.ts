import type { GlyphFont } from './font'

function fmt(value: number) {
  return Number(value.toFixed(2)).toString()
}

/**
 * Sets a short label in the bundled glyph font as plain paths, so annotations look the
 * same on every machine and exported SVGs stay font-free. Glyphs are spaced by their
 * ink bounds (tight, label-like tracking) rather than by font advances.
 */
export function renderGlyphText(font: GlyphFont, text: string, options: { x: number; y: number; size: number; anchor?: 'start' | 'middle' | 'end'; tracking?: number }) {
  const k = options.size / font.unitsPerEm
  const gap = options.size * (options.tracking ?? 0.12)
  const placed: { d: string; x: number }[] = []
  let cursor = 0
  for (const char of Array.from(text)) {
    if (char === ' ') {
      cursor += options.size * 0.3
      continue
    }
    const outline = font.outline(char)
    if (!outline) continue
    placed.push({ d: outline.d, x: cursor - outline.bbox.x1 * k })
    cursor += (outline.bbox.x2 - outline.bbox.x1) * k + gap
  }
  const width = Math.max(0, cursor - gap)
  const origin = options.anchor === 'end' ? options.x - width : options.anchor === 'middle' ? options.x - width / 2 : options.x
  return placed.map((glyph) => `<path transform="translate(${fmt(origin + glyph.x)} ${fmt(options.y)}) scale(${k.toFixed(5)})" d="${glyph.d}" />`).join('')
}
