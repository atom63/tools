import { noteMissing } from '../missing'
import type { TextFace } from '../layout/face'

function fmt(value: number) {
  return Number(value.toFixed(2)).toString()
}

/** A box (x, y, w, h) in canvas px. */
export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** One piece of text set inside a container, recorded for the visual QA check. */
export interface QaRecord {
  what: string
  container: Box
  ink: Box
  /** Which axes must be centred: both, or only the vertical one (text aligned to a side). */
  axes: 'both' | 'y'
}

/** The smallest box holding all of the boxes. */
export function union(boxes: Box[]): Box {
  const x0 = Math.min(...boxes.map((b) => b.x))
  const y0 = Math.min(...boxes.map((b) => b.y))
  const x1 = Math.max(...boxes.map((b) => b.x + b.w))
  const y1 = Math.max(...boxes.map((b) => b.y + b.h))
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

export interface TextOptions {
  bold?: boolean
  /** The light weight, for notes beside a bold lead (ignored with `bold`). */
  light?: boolean
  anchor?: 'start' | 'middle' | 'end'
  /** Extra space between characters, in ems. */
  tracking?: number
  fill?: string
  /** Typing progress 0..1: only the first share of the characters is drawn (the boot animation). */
  progress?: number
}

/** The faces a TextKit sets with, by script and size. */
export interface LabelFaces {
  /** Latin, digits, kana and punctuation: the monospaced label face (M PLUS 1 Code). */
  regular: TextFace
  bold: TextFace
  light: TextFace
  /** Han at display size (signs, seals, titles, monograms): 黑体 Black or a heavy Song. */
  hanDisplay: TextFace
  /** Han at label size, the same weight as the mono beside it. Optional: without it, small Han falls back to `hanDisplay`. */
  hanText?: TextFace
  hanTextBold?: TextFace
  hanTextLight?: TextFace
  /** From this size (canvas px) up, Han and kana are set in `hanDisplay`. */
  displayFrom: number
}

const HAN = /[\u3400-\u9fff\uf900-\ufaff]/u
const KANA = /[\u3040-\u30ff]/u

/**
 * Sets label text as paths that keep the fonts' advances, so columns line up like a printed spec
 * sheet, and picks the face per character: Latin, digits and kana in the monospaced label face;
 * Han in a 黑体 or Song display face at display sizes, and in a sans of the label's own weight at
 * label sizes (kana join the display face at display sizes, where it has them). Every glyph is
 * defined once and placed with `<use>`, which keeps a sheet of a few hundred labels small. Sizes
 * are canvas px.
 */
export class TextKit {
  private readonly glyphs = new Map<string, string>()
  private readonly faces: LabelFaces
  /** When set, every `fit` call records its container and the text's ink box here (the visual QA check reads it). */
  qa?: QaRecord[]
  constructor(faces: LabelFaces) {
    this.faces = faces
  }

  /** The glyph a character is drawn with at this size and weight, from the first face in its chain that has it. */
  private glyph(char: string, size: number, weight: { bold?: boolean; light?: boolean }) {
    const { regular, bold, light, hanDisplay, hanText, hanTextBold, hanTextLight, displayFrom } = this.faces
    const mono = weight.bold ? bold : weight.light ? light : regular
    const text = weight.bold ? hanTextBold : weight.light ? (hanTextLight ?? hanText) : hanText
    // Display Han is the heavy face, so light text keeps its light sans at any size.
    const display = size >= displayFrom && !(weight.light && !weight.bold)
    const chain = HAN.test(char) ? (display ? [hanDisplay, mono] : [text ?? hanDisplay, hanDisplay, mono]) : KANA.test(char) && display ? [hanDisplay, mono] : [mono]
    for (const face of chain) {
      const glyph = face.glyph(char)
      if (glyph) return glyph
    }
    noteMissing(char)
    return undefined
  }

  /** The characters of `text` no face in their chain has at this size and weight (drawn as nothing). */
  missing(text: string, size: number, options: { bold?: boolean; light?: boolean } = {}): string[] {
    return Array.from(new Set(Array.from(text).filter((char) => !/\s/u.test(char) && !this.glyph(char, size, options))))
  }

  width(text: string, size: number, options: { bold?: boolean; light?: boolean; tracking?: number } = {}) {
    const chars = Array.from(text)
    const sum = chars.reduce((total, char) => total + (this.glyph(char, size, options)?.advance ?? (char === ' ' ? 500 : 0)), 0)
    return (sum * size) / 1000 + Math.max(0, chars.length - 1) * size * (options.tracking ?? 0)
  }

  draw(text: string, x: number, y: number, size: number, options: TextOptions = {}) {
    const chars = Array.from(text)
    const shown = options.progress === undefined ? chars.length : Math.ceil(chars.length * Math.min(1, Math.max(0, options.progress)))
    if (shown <= 0) return ''
    const width = this.width(text, size, options)
    let cursor = options.anchor === 'end' ? x - width : options.anchor === 'middle' ? x - width / 2 : x
    const k = size / 1000
    const gap = size * (options.tracking ?? 0)
    const uses: string[] = []
    for (const char of chars.slice(0, shown)) {
      const glyph = this.glyph(char, size, options)
      if (glyph?.d) {
        const id = `mgt-${glyph.key}`
        if (!this.glyphs.has(id)) this.glyphs.set(id, glyph.d)
        uses.push(`<use href="#${id}" transform="translate(${fmt(cursor)} ${fmt(y)}) scale(${k.toFixed(5)})" />`)
      }
      cursor += (glyph?.advance ?? (char === ' ' ? 500 : 0)) * k + gap
    }
    const fill = options.fill ? ` fill="${options.fill}"` : ''
    return `<g${fill}>${uses.join('')}</g>`
  }

  /**
   * The ink box of a run of text drawn at (x, baseline y) with these options: where the glyphs'
   * outlines actually reach, not their advances. Used to centre text optically in a container.
   */
  ink(text: string, x: number, y: number, size: number, options: TextOptions = {}): Box {
    const k = size / 1000
    const width = this.width(text, size, options)
    let cursor = options.anchor === 'end' ? x - width : options.anchor === 'middle' ? x - width / 2 : x
    const gap = size * (options.tracking ?? 0)
    let x0 = Infinity
    let x1 = -Infinity
    let y0 = Infinity
    let y1 = -Infinity
    for (const char of Array.from(text)) {
      const glyph = this.glyph(char, size, options)
      if (glyph?.bounds) {
        x0 = Math.min(x0, cursor + glyph.bounds.x0 * k)
        x1 = Math.max(x1, cursor + glyph.bounds.x1 * k)
        y0 = Math.min(y0, y + glyph.bounds.y0 * k)
        y1 = Math.max(y1, y + glyph.bounds.y1 * k)
      }
      cursor += (glyph?.advance ?? (char === ' ' ? 500 : 0)) * k + gap
    }
    if (x0 === Infinity) return { x, y, w: 0, h: 0 }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
  }

  /**
   * Draws text with its ink centred in a container box (both axes, or only `axis`), and records
   * the pair for the visual QA check. `align: 'start'` keeps the ink's left edge at `inset`
   * from the container's left instead of centring across.
   */
  fit(text: string, container: Box, size: number, options: TextOptions & { what?: string; align?: 'center' | 'start' | 'end'; inset?: number } = {}) {
    const { what, align, inset, ...rest } = options
    const probe = this.ink(text, 0, 0, size, { ...rest, anchor: 'start' })
    const x =
      align === 'start'
        ? container.x + (inset ?? 0) - probe.x
        : align === 'end'
          ? container.x + container.w - (inset ?? 0) - probe.w - probe.x
          : container.x + (container.w - probe.w) / 2 - probe.x
    const y = container.y + (container.h - probe.h) / 2 - probe.y
    if (this.qa && what) this.qa.push({ what, container, ink: { x: probe.x + x, y: probe.y + y, w: probe.w, h: probe.h }, axes: align && align !== 'center' ? 'y' : 'both' })
    return this.draw(text, x, y, size, { ...rest, anchor: 'start' })
  }

  /** Where `fit` would put the ink of this text, without drawing it. */
  fitBox(text: string, container: Box, size: number, options: TextOptions = {}): Box {
    const probe = this.ink(text, 0, 0, size, { ...options, anchor: 'start' })
    return { x: container.x + (container.w - probe.w) / 2, y: container.y + (container.h - probe.h) / 2, w: probe.w, h: probe.h }
  }

  /** Records a container and an ink box placed by hand, for the visual QA check. */
  record(what: string, container: Box, ink: Box, axes: 'both' | 'y' = 'both') {
    if (this.qa) this.qa.push({ what, container, ink, axes })
  }

  /** Glyph units to canvas px at a size: divide a stroke width by it to stroke a glyph outline at that width. */
  unitScale(size: number) {
    return size / 1000
  }

  /** Characters are stacked top to bottom, centred on x (CJK labels set vertically). */
  drawVertical(text: string, x: number, y: number, size: number, options: TextOptions = {}) {
    const chars = Array.from(text)
    const shown = options.progress === undefined ? chars.length : Math.ceil(chars.length * Math.min(1, Math.max(0, options.progress)))
    return chars
      .slice(0, shown)
      .map((char, i) => this.draw(char, x, y + size * (i + 0.88) * 1.08, size, { ...options, progress: undefined, anchor: 'middle' }))
      .join('')
  }

  defs() {
    return [...this.glyphs].map(([id, d]) => `<path id="${id}" d="${d}" />`).join('')
  }

  get glyphCount() {
    return this.glyphs.size
  }
}
