import type { TextKit } from '../micrographics/text'
import { VERTICAL_PITCH, bodyLines, headSet, leadFactor, roleSizes, sizesFor } from './solver/geometry'
import type { Box, Layout, LayoutProblem } from './solver/types'

function fmt(value: number, digits = 2) {
  return Number(value.toFixed(digits)).toString()
}

export interface TextColours {
  ink: string
  accent: string
  /** The ground: the halo colour when text sits over the art. */
  ground: string
}

/**
 * A solved layout's text, drawn at the real canvas scale: the problem is solved at a reference size and
 * every box is divided by `k`. The head's pieces come from headSet, the body lines are the ones the
 * solver measured, and a hairline in the gap joins head and body when the body follows directly.
 * `halo` draws the text over a stroke in the ground colour first, for text that sits on the art.
 */
export function drawLayoutText(kit: TextKit, p: LayoutProblem, layout: Layout, k: number, colours: TextColours, halo = false): string {
  const { ink, accent } = colours
  const z = sizesFor(p, layout)
  const parts: string[] = []
  const at = (box: Box): Box => ({ x: box.x / k, y: box.y / k, w: box.w / k, h: box.h / k })
  const line = (value: string, box: Box, size: number, what: string, bold = false, fill = ink) =>
    parts.push(kit.fit(value, at(box), size / k, { bold, fill, align: 'start', what }))
  const head = layout.boxes.head
  if (head) {
    const set = headSet(p, layout.head ?? 'line', layout.titleSize, head.w, z.subtitle)
    for (const piece of set.pieces) {
      const x = head.x + piece.x
      const y = head.y + piece.y
      const fill = piece.accent ? accent : ink
      if (piece.vertical && piece.role === 'title') {
        // One character per step, each ink-centred across the column.
        const pitch = VERTICAL_PITCH * piece.size
        ;[...piece.text].forEach((ch, i) =>
          parts.push(kit.fit(ch, at({ x, y: y + i * pitch, w: piece.w, h: pitch }), piece.size / k, { bold: true, fill, what: 'title' })),
        )
      } else if (piece.vertical) {
        // Turned a quarter clockwise: the baseline runs down, the glyph tops face the title.
        const size = piece.size / k
        parts.push(`<g transform="translate(${fmt(x / k + 0.25 * size)} ${fmt(y / k)}) rotate(90)">${kit.draw(piece.text, 0, 0, size, { fill })}</g>`)
      } else {
        const h = piece.role === 'title' ? 1.15 * piece.size : 1.3 * piece.size
        line(piece.text, { x, y, w: Math.max(piece.w, 1), h }, piece.size, piece.role, piece.role === 'title', fill)
      }
    }
  }
  const body = layout.boxes.body
  if (body) {
    const lead = leadFactor(p) * z.body
    bodyLines(p, body.w, z.body).forEach((value, i) => {
      if (value) line(value, { x: body.x, y: body.y + i * lead, w: body.w, h: lead }, z.body, 'body')
    })
    const gap = head ? body.y - (head.y + head.h) : Infinity
    if (head && Math.abs(body.x - head.x) < 0.5 && gap >= 0 && gap <= 2 * roleSizes(p).space + 0.5) {
      // A hairline halfway down the gap, as wide as the body: only when the body follows the head directly.
      const ry = (head.y + head.h + body.y) / 2 / k
      const weight = Math.max(1, (0.0012 * Math.min(p.width, p.height)) / k)
      parts.push(`<rect x="${fmt(body.x / k)}" y="${fmt(ry - weight / 2)}" width="${fmt(body.w / k)}" height="${fmt(weight)}" fill="${ink}" />`)
    }
  }
  const meta = layout.boxes.meta
  if (meta) line(p.text.meta, { ...meta, h: 1.3 * z.meta }, z.meta, 'meta')
  const text = parts.join('\n')
  if (!halo) return text
  // Glyphs are <use>d at size/1000, so the stroke is in em/1000: 0.16 em at every size.
  return `<g stroke="${colours.ground}" stroke-width="160" stroke-linejoin="round" aria-hidden="true">${text}</g>\n${text}`
}
