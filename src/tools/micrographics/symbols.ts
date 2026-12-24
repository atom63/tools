/**
 * The symbol library: small marks that sit beside the labels as supporting graphics (the
 * sparkles, targets, arrows, apertures and monograms of the micrographic references). Every
 * symbol is drawn from code into an s×s box, in `currentColor`, so it takes the sheet's ink
 * and never imitates a real certification or brand mark.
 */

export type SymbolFamily = 'geometry' | 'star' | 'arrow' | 'technical' | 'nature'

export interface SymbolDef {
  id: string
  family: SymbolFamily
  /** SVG in an s×s box; `sw` is the hairline. Strokes and fills use currentColor; `ground` knocks a mark out of a filled shape. */
  draw: (s: number, sw: number, ground: string) => string
}

function fmt(value: number) {
  return Number(value.toFixed(2)).toString()
}

/** Scales unit coordinates (0..1) to the box. */
function scaler(s: number) {
  return (v: number) => fmt(v * s)
}

const TAU = Math.PI * 2

/** Points of a regular polygon (or a star when `inner` is set) around the box centre, in unit coordinates. */
function ring(n: number, r: number, rotation = -Math.PI / 2, inner?: number) {
  const points: [number, number][] = []
  const count = inner === undefined ? n : n * 2
  for (let i = 0; i < count; i += 1) {
    const radius = inner !== undefined && i % 2 ? inner : r
    const a = rotation + (TAU * i) / count
    points.push([0.5 + Math.cos(a) * radius, 0.5 + Math.sin(a) * radius])
  }
  return points
}

function closed(points: [number, number][], k: (v: number) => string) {
  return points.map(([x, y], i) => `${i ? 'L' : 'M'}${k(x)} ${k(y)}`).join('') + 'Z'
}

const stroke = (sw: number, body: string) => `<g fill="none" stroke="currentColor" stroke-width="${fmt(sw)}" stroke-linecap="square">${body}</g>`
const filled = (body: string) => `<g stroke="none">${body}</g>`

function def(id: string, family: SymbolFamily, draw: (k: (v: number) => string, s: number, sw: number, g: string) => string): SymbolDef {
  return { id, family, draw: (s, sw, ground) => draw(scaler(s), s, sw, ground) }
}

export const SYMBOLS: SymbolDef[] = [
  // Geometry
  def('circle-dot', 'geometry', (k, _s, sw) => stroke(sw, `<circle cx="${k(0.5)}" cy="${k(0.5)}" r="${k(0.46)}" />`) + filled(`<circle cx="${k(0.5)}" cy="${k(0.5)}" r="${k(0.12)}" />`)),
  def('target', 'geometry', (k, _s, sw) => stroke(sw, [0.46, 0.32, 0.18].map((r) => `<circle cx="${k(0.5)}" cy="${k(0.5)}" r="${k(r)}" />`).join('')) + filled(`<circle cx="${k(0.5)}" cy="${k(0.5)}" r="${k(0.06)}" />`)),
  def('half-disc', 'geometry', (k, _s, sw) => stroke(sw, `<circle cx="${k(0.5)}" cy="${k(0.5)}" r="${k(0.46)}" />`) + filled(`<path d="M${k(0.5)} ${k(0.04)}A${k(0.46)} ${k(0.46)} 0 0 1 ${k(0.5)} ${k(0.96)}Z" />`)),
  def('diamond-dot', 'geometry', (k, _s, sw) => stroke(sw, `<path d="${closed(ring(4, 0.48), k)}" />`) + filled(`<path d="${closed(ring(4, 0.16), k)}" />`)),
  def('triangle', 'geometry', (k, _s, sw) => stroke(sw, `<path d="${closed(ring(3, 0.5, -Math.PI / 2), k)}" /><path d="${closed(ring(3, 0.22, Math.PI / 2), k)}" />`)),
  def('hexagon', 'geometry', (k, _s, sw) => stroke(sw, `<path d="${closed(ring(6, 0.48, 0), k)}" /><path d="${closed(ring(6, 0.28, 0), k)}" />`)),
  def('octagon', 'geometry', (k) => filled(`<path d="${closed(ring(8, 0.5, Math.PI / 8), k)}" />`)),
  def('square-circle', 'geometry', (k, _s, sw) => stroke(sw, `<rect x="${k(0.04)}" y="${k(0.04)}" width="${k(0.92)}" height="${k(0.92)}" /><circle cx="${k(0.5)}" cy="${k(0.5)}" r="${k(0.46)}" />`)),
  def('split-square', 'geometry', (k, _s, sw) => stroke(sw, `<rect x="${k(0.06)}" y="${k(0.06)}" width="${k(0.88)}" height="${k(0.88)}" />`) + filled(`<path d="M${k(0.06)} ${k(0.06)}H${k(0.94)}L${k(0.06)} ${k(0.94)}Z" />`)),
  def('dot-grid', 'geometry', (k) => filled([0.18, 0.5, 0.82].flatMap((x) => [0.18, 0.5, 0.82].map((y) => `<circle cx="${k(x)}" cy="${k(y)}" r="${k(x === 0.5 && y === 0.5 ? 0.11 : 0.07)}" />`)).join(''))),
  def('quarters', 'geometry', (k, _s, sw) => stroke(sw, `<circle cx="${k(0.5)}" cy="${k(0.5)}" r="${k(0.46)}" />`) + filled(`<path d="M${k(0.5)} ${k(0.5)}V${k(0.04)}A${k(0.46)} ${k(0.46)} 0 0 1 ${k(0.96)} ${k(0.5)}Z" /><path d="M${k(0.5)} ${k(0.5)}V${k(0.96)}A${k(0.46)} ${k(0.46)} 0 0 1 ${k(0.04)} ${k(0.5)}Z" />`)),

  // Stars and sparks
  def('sparkle', 'star', (k) => filled(`<path d="M${k(0.5)} 0C${k(0.54)} ${k(0.36)} ${k(0.64)} ${k(0.46)} ${k(1)} ${k(0.5)}C${k(0.64)} ${k(0.54)} ${k(0.54)} ${k(0.64)} ${k(0.5)} ${k(1)}C${k(0.46)} ${k(0.64)} ${k(0.36)} ${k(0.54)} 0 ${k(0.5)}C${k(0.36)} ${k(0.46)} ${k(0.46)} ${k(0.36)} ${k(0.5)} 0Z" />`)),
  def('twin-sparkle', 'star', (k) => {
    const spark = (cx: number, cy: number, r: number) =>
      `<path d="M${k(cx)} ${k(cy - r)}Q${k(cx + r * 0.12)} ${k(cy - r * 0.12)} ${k(cx + r)} ${k(cy)}Q${k(cx + r * 0.12)} ${k(cy + r * 0.12)} ${k(cx)} ${k(cy + r)}Q${k(cx - r * 0.12)} ${k(cy + r * 0.12)} ${k(cx - r)} ${k(cy)}Q${k(cx - r * 0.12)} ${k(cy - r * 0.12)} ${k(cx)} ${k(cy - r)}Z" />`
    return filled(spark(0.38, 0.6, 0.38) + spark(0.8, 0.2, 0.18))
  }),
  def('asterisk', 'star', (k, s, sw) => stroke(Math.max(sw * 1.8, s * 0.09), [0, 1, 2].map((i) => { const a = (Math.PI / 3) * i + Math.PI / 2; return `<path d="M${k(0.5 - Math.cos(a) * 0.46)} ${k(0.5 - Math.sin(a) * 0.46)}L${k(0.5 + Math.cos(a) * 0.46)} ${k(0.5 + Math.sin(a) * 0.46)}" />` }).join(''))),
  def('star-5', 'star', (k) => filled(`<path d="${closed(ring(5, 0.5, -Math.PI / 2, 0.2), k)}" />`)),
  def('star-8', 'star', (k, _s, sw) => stroke(sw, `<path d="${closed(ring(4, 0.46, 0), k)}" /><path d="${closed(ring(4, 0.46, Math.PI / 4), k)}" />`)),
  def('star-12', 'star', (k) => filled(`<path d="${closed(ring(12, 0.5, -Math.PI / 2, 0.36), k)}" />`)),
  def('sun', 'star', (k, _s, sw) =>
    filled(`<circle cx="${k(0.5)}" cy="${k(0.5)}" r="${k(0.2)}" />`) +
    stroke(sw, Array.from({ length: 12 }, (_, i) => { const a = (TAU / 12) * i; return `<path d="M${k(0.5 + Math.cos(a) * 0.3)} ${k(0.5 + Math.sin(a) * 0.3)}L${k(0.5 + Math.cos(a) * 0.48)} ${k(0.5 + Math.sin(a) * 0.48)}" />` }).join(''))),
  def('burst', 'star', (k, _s, sw) => stroke(sw, Array.from({ length: 24 }, (_, i) => { const a = (TAU / 24) * i; const r = i % 2 ? 0.34 : 0.5; return `<path d="M${k(0.5 + Math.cos(a) * 0.1)} ${k(0.5 + Math.sin(a) * 0.1)}L${k(0.5 + Math.cos(a) * r)} ${k(0.5 + Math.sin(a) * r)}" />` }).join(''))),
  def('flower', 'star', (k, _s, sw) => stroke(sw, Array.from({ length: 6 }, (_, i) => { const a = (TAU / 6) * i; return `<circle cx="${k(0.5 + Math.cos(a) * 0.24)}" cy="${k(0.5 + Math.sin(a) * 0.24)}" r="${k(0.24)}" />` }).join(''))),
  def('compass', 'star', (k) => filled(`<path d="${closed(ring(4, 0.5, -Math.PI / 2, 0.09), k)}" /><path d="${closed(ring(4, 0.3, -Math.PI / 4, 0.07), k)}" />`)),

  // Arrows
  def('arrow-up', 'arrow', (k, s, sw) => stroke(Math.max(sw, s * 0.06), `<path d="M${k(0.5)} ${k(0.94)}V${k(0.1)}M${k(0.18)} ${k(0.4)}L${k(0.5)} ${k(0.08)}L${k(0.82)} ${k(0.4)}" />`)),
  def('arrow-corner', 'arrow', (k, s, sw) => stroke(Math.max(sw, s * 0.06), `<path d="M${k(0.12)} ${k(0.88)}L${k(0.86)} ${k(0.14)}M${k(0.36)} ${k(0.12)}H${k(0.88)}V${k(0.64)}" />`)),
  def('chevrons', 'arrow', (k, s, sw) => stroke(Math.max(sw, s * 0.06), [0.08, 0.36, 0.64].map((x) => `<path d="M${k(x)} ${k(0.18)}L${k(x + 0.26)} ${k(0.5)}L${k(x)} ${k(0.82)}" />`).join(''))),
  def('double-arrow', 'arrow', (k, s, sw) => stroke(Math.max(sw, s * 0.05), `<path d="M${k(0.04)} ${k(0.5)}H${k(0.96)}M${k(0.22)} ${k(0.3)}L${k(0.04)} ${k(0.5)}L${k(0.22)} ${k(0.7)}M${k(0.78)} ${k(0.3)}L${k(0.96)} ${k(0.5)}L${k(0.78)} ${k(0.7)}" />`)),
  def('rotate', 'arrow', (k, s, sw) => stroke(Math.max(sw, s * 0.05), `<path d="M${k(0.86)} ${k(0.5)}A${k(0.36)} ${k(0.36)} 0 1 1 ${k(0.75)} ${k(0.24)}" /><path d="M${k(0.78)} ${k(0.06)}L${k(0.76)} ${k(0.26)}L${k(0.56)} ${k(0.24)}" />`)),
  def('arrow-disc', 'arrow', (k, s, sw, g) => filled(`<circle cx="${k(0.5)}" cy="${k(0.5)}" r="${k(0.48)}" />`) + `<path d="M${k(0.28)} ${k(0.5)}H${k(0.7)}M${k(0.54)} ${k(0.32)}L${k(0.72)} ${k(0.5)}L${k(0.54)} ${k(0.68)}" fill="none" stroke="${g}" stroke-width="${fmt(Math.max(sw, s * 0.07))}" />`),
  def('converge', 'arrow', (k, s, sw) => stroke(Math.max(sw, s * 0.05), `<path d="M${k(0.04)} ${k(0.5)}H${k(0.4)}M${k(0.24)} ${k(0.32)}L${k(0.42)} ${k(0.5)}L${k(0.24)} ${k(0.68)}M${k(0.96)} ${k(0.5)}H${k(0.6)}M${k(0.76)} ${k(0.32)}L${k(0.58)} ${k(0.5)}L${k(0.76)} ${k(0.68)}M${k(0.5)} ${k(0.2)}V${k(0.8)}" />`)),

  // Technical
  def('crosshair', 'technical', (k, _s, sw) => stroke(sw, `<circle cx="${k(0.5)}" cy="${k(0.5)}" r="${k(0.34)}" /><path d="M${k(0.5)} 0V${k(0.3)}M${k(0.5)} ${k(0.7)}V${k(1)}M0 ${k(0.5)}H${k(0.3)}M${k(0.7)} ${k(0.5)}H${k(1)}" />`)),
  def('aperture', 'technical', (k, _s, sw) =>
    stroke(sw, `<circle cx="${k(0.5)}" cy="${k(0.5)}" r="${k(0.47)}" />` + ring(6, 0.47, 0).map(([x, y], i) => { const [nx, ny] = ring(6, 0.2, Math.PI / 6)[(i + 1) % 6]; return `<path d="M${k(x)} ${k(y)}L${k(nx)} ${k(ny)}" />` }).join('') + `<path d="${closed(ring(6, 0.2, Math.PI / 6), k)}" />`)),
  def('globe', 'technical', (k, _s, sw) => stroke(sw, `<circle cx="${k(0.5)}" cy="${k(0.5)}" r="${k(0.46)}" /><ellipse cx="${k(0.5)}" cy="${k(0.5)}" rx="${k(0.2)}" ry="${k(0.46)}" /><path d="M${k(0.04)} ${k(0.5)}H${k(0.96)}M${k(0.1)} ${k(0.3)}H${k(0.9)}M${k(0.1)} ${k(0.7)}H${k(0.9)}" />`)),
  def('orbit', 'technical', (k, _s, sw) =>
    stroke(sw, [0, 60, 120].map((deg) => `<ellipse cx="${k(0.5)}" cy="${k(0.5)}" rx="${k(0.48)}" ry="${k(0.17)}" transform="rotate(${deg} ${k(0.5)} ${k(0.5)})" />`).join('')) + filled(`<circle cx="${k(0.5)}" cy="${k(0.5)}" r="${k(0.07)}" />`)),
  def('signal', 'technical', (k) => filled([0, 1, 2, 3].map((i) => `<rect x="${k(0.04 + i * 0.25)}" y="${k(0.72 - i * 0.22)}" width="${k(0.17)}" height="${k(0.24 + i * 0.22)}" />`).join(''))),
  def('power', 'technical', (k, s, sw) => stroke(Math.max(sw, s * 0.07), `<path d="M${k(0.72)} ${k(0.2)}A${k(0.38)} ${k(0.38)} 0 1 1 ${k(0.28)} ${k(0.2)}M${k(0.5)} ${k(0.04)}V${k(0.46)}" />`)),
  def('bolt', 'technical', (k) => filled(`<path d="M${k(0.62)} 0L${k(0.14)} ${k(0.58)}H${k(0.46)}L${k(0.36)} ${k(1)}L${k(0.86)} ${k(0.4)}H${k(0.54)}Z" />`)),
  def('plus-minus', 'technical', (k, s, sw) => stroke(Math.max(sw, s * 0.07), `<path d="M${k(0.5)} ${k(0.06)}V${k(0.58)}M${k(0.24)} ${k(0.32)}H${k(0.76)}M${k(0.24)} ${k(0.86)}H${k(0.76)}" />`)),
  def('eye', 'technical', (k, _s, sw) => stroke(sw, `<path d="M${k(0.02)} ${k(0.5)}Q${k(0.5)} ${k(0.02)} ${k(0.98)} ${k(0.5)}Q${k(0.5)} ${k(0.98)} ${k(0.02)} ${k(0.5)}Z" />`) + filled(`<circle cx="${k(0.5)}" cy="${k(0.5)}" r="${k(0.16)}" />`)),
  def('wave', 'technical', (k, s, sw) => stroke(Math.max(sw, s * 0.05), [0.3, 0.5, 0.7].map((y) => `<path d="M${k(0.02)} ${k(y)}Q${k(0.14)} ${k(y - 0.1)} ${k(0.26)} ${k(y)}T${k(0.5)} ${k(y)}T${k(0.74)} ${k(y)}T${k(0.98)} ${k(y)}" />`).join(''))),
  def('barrel', 'technical', (k, _s, sw) => stroke(sw, `<rect x="${k(0.06)}" y="${k(0.2)}" width="${k(0.88)}" height="${k(0.6)}" rx="${k(0.3)}" /><path d="M${k(0.36)} ${k(0.2)}V${k(0.8)}M${k(0.64)} ${k(0.2)}V${k(0.8)}" />`)),

  // Nature
  def('leaf', 'nature', (k, _s, sw, g) => filled(`<path d="M${k(0.08)} ${k(0.92)}C${k(0.08)} ${k(0.32)} ${k(0.4)} ${k(0.06)} ${k(0.94)} ${k(0.06)}C${k(0.94)} ${k(0.6)} ${k(0.68)} ${k(0.92)} ${k(0.08)} ${k(0.92)}Z" />`) + `<path d="M${k(0.14)} ${k(0.86)}L${k(0.7)} ${k(0.3)}" fill="none" stroke="${g}" stroke-width="${fmt(sw)}" />`),
  def('crescent', 'nature', (k) => filled(`<path d="M${k(0.62)} ${k(0.04)}A${k(0.46)} ${k(0.46)} 0 1 0 ${k(0.96)} ${k(0.66)}A${k(0.36)} ${k(0.36)} 0 1 1 ${k(0.62)} ${k(0.04)}Z" />`)),
  def('mountain', 'nature', (k, s, sw) => stroke(Math.max(sw, s * 0.05), `<path d="M${k(0.02)} ${k(0.86)}L${k(0.36)} ${k(0.3)}L${k(0.54)} ${k(0.58)}L${k(0.68)} ${k(0.4)}L${k(0.98)} ${k(0.86)}Z" />`) + filled(`<circle cx="${k(0.78)}" cy="${k(0.16)}" r="${k(0.08)}" />`)),
  def('flame', 'nature', (k) => filled(`<path d="M${k(0.5)} 0C${k(0.6)} ${k(0.24)} ${k(0.88)} ${k(0.38)} ${k(0.88)} ${k(0.64)}C${k(0.88)} ${k(0.86)} ${k(0.7)} ${k(1)} ${k(0.5)} ${k(1)}C${k(0.3)} ${k(1)} ${k(0.12)} ${k(0.86)} ${k(0.12)} ${k(0.64)}C${k(0.12)} ${k(0.44)} ${k(0.3)} ${k(0.38)} ${k(0.34)} ${k(0.2)}C${k(0.42)} ${k(0.3)} ${k(0.46)} ${k(0.18)} ${k(0.5)} 0Z" />`)),
  def('droplet', 'nature', (k, _s, sw) => stroke(sw, `<path d="M${k(0.5)} ${k(0.03)}C${k(0.94)} ${k(0.56)} ${k(0.84)} ${k(0.97)} ${k(0.5)} ${k(0.97)}C${k(0.16)} ${k(0.97)} ${k(0.06)} ${k(0.56)} ${k(0.5)} ${k(0.03)}Z" />`) + filled(`<circle cx="${k(0.4)}" cy="${k(0.68)}" r="${k(0.08)}" />`)),
  def('seed', 'nature', (k, _s, sw) => stroke(sw, `<ellipse cx="${k(0.5)}" cy="${k(0.5)}" rx="${k(0.26)}" ry="${k(0.46)}" /><path d="M${k(0.5)} ${k(0.1)}V${k(0.9)}" />`) + filled([0.3, 0.5, 0.7].map((y) => `<circle cx="${k(0.38)}" cy="${k(y)}" r="${k(0.035)}" /><circle cx="${k(0.62)}" cy="${k(y)}" r="${k(0.035)}" />`).join(''))),
]

export const SYMBOL_FAMILIES: SymbolFamily[] = ['geometry', 'star', 'arrow', 'technical', 'nature']

/** Draws a symbol at (x, y) in an s×s box. */
export function drawSymbol(symbol: SymbolDef, x: number, y: number, s: number, sw: number, ground: string) {
  return `<g transform="translate(${fmt(x)} ${fmt(y)})" fill="currentColor">${symbol.draw(s, sw, ground)}</g>`
}

/**
 * Hands out symbols for one sheet, each at most once and spread across the families, so a sheet
 * never repeats a mark. Seeded by the sheet's rng.
 */
export function symbolDeck(next: () => number) {
  const byFamily = SYMBOL_FAMILIES.map((family) => {
    const list = SYMBOLS.filter((symbol) => symbol.family === family)
    for (let i = list.length - 1; i > 0; i -= 1) {
      const j = Math.floor(next() * (i + 1))
      ;[list[i], list[j]] = [list[j], list[i]]
    }
    return list
  })
  const order = [...SYMBOL_FAMILIES.keys()]
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1))
    ;[order[i], order[j]] = [order[j], order[i]]
  }
  let turn = 0
  let spares = 0
  return {
    /** Marks handed out again because the deck ran dry (a sheet should keep this at 0). */
    get repeats() {
      return spares
    },
    /** Any mark, when the families asked for are used up: counted as a repeat. */
    spare() {
      spares += 1
      return SYMBOLS[Math.floor(next() * SYMBOLS.length)]
    },
    /** The next unused symbol, from the next family in turn; optionally only from some families. */
    take(families?: SymbolFamily[]) {
      for (let tries = 0; tries < order.length * 2; tries += 1) {
        const f = order[turn % order.length]
        turn += 1
        if (families && !families.includes(SYMBOL_FAMILIES[f])) continue
        const symbol = byFamily[f].shift()
        if (symbol) return symbol
      }
      return undefined
    },
  }
}
