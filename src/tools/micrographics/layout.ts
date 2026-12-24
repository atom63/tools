import { occupancyIn, stampRect, type Occupancy } from '../occupancy'
import type { Point } from './facts'
import { accent } from './marks'
import { calloutBlock, calloutText, FLAVOR_MODULES, makeModule, type Block, type ModuleContext, type ModuleKind } from './modules'

export type Layout = 'corners' | 'strip' | 'both'

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** A block placed on the canvas. `order` is its place in the boot sequence. */
export interface Placed extends Rect {
  block: Block
  zone: string
  /** The size tier: the sheet's one hero, a cluster's lead module, or a small module. */
  tier?: 'hero' | 'lead' | 'small'
}

export interface Leader {
  /** Polyline from the measured point to the label. */
  points: Point[]
  at: Point
  label: Placed
}

export interface Arrangement {
  placed: Placed[]
  leaders: Leader[]
  /** Hairlines between the modules of a cluster or a strip (label flavour). */
  rules: { x1: number; y1: number; x2: number; y2: number; zone: string }[]
  zones: number
  /** Where the subject goes. */
  subjectArea: Rect
}

function fmt(value: number) {
  return Number(value.toFixed(2)).toString()
}

const overlaps = (a: Rect, b: Rect, pad: number) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad

/** Modules that read alike (a row of marks, a ring with a reading): a sheet shows one of each pair. */
const LOOKALIKES: Partial<Record<ModuleKind, ModuleKind[]>> = {
  icons: ['symbols'],
  symbols: ['icons'],
  gauge: ['emblem'],
  emblem: ['gauge'],
  sign: ['vertical'],
  vertical: ['sign'],
}

/** How many modules on a sheet repeat another or look like one already there (a poster should show 0). */
export function sheetRepeats(kinds: ModuleKind[]) {
  const twins = kinds.length - new Set(kinds).size
  const alike = kinds.filter((kind) => (LOOKALIKES[kind] ?? []).some((other) => kinds.includes(other))).length / 2
  return twins + alike
}

/**
 * Hands out modules for one sheet, each kind at most once: a poster should never show the same
 * text group or mark twice. Anchors (title, big number, maker or gauge) open clusters; the rest
 * come from the flavour's modules in a seeded order. A module that does not fit where it is
 * tried stays available for the next place.
 */
export function modulePicker(ctx: ModuleContext) {
  const { anchors, fill } = FLAVOR_MODULES[ctx.flavor]
  const deck = [...fill]
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = Math.floor(ctx.rng.next() * (i + 1))
    ;[deck[i], deck[j]] = [deck[j], deck[i]]
  }
  const used = new Set<ModuleKind>()
  const mark = (kind: ModuleKind) => {
    used.add(kind)
    for (const sibling of LOOKALIKES[kind] ?? []) used.add(sibling)
  }
  const first = (list: ModuleKind[], fits: (kind: ModuleKind) => Block | undefined) => {
    for (const kind of list) {
      if (used.has(kind)) continue
      const block = fits(kind)
      if (block) {
        mark(kind)
        return block
      }
    }
    return undefined
  }
  return {
    /** The first unused anchor that fits; else the first unused module. */
    anchor: (fits: (kind: ModuleKind) => Block | undefined) => first(anchors, fits) ?? first(deck, fits),
    fill: (fits: (kind: ModuleKind) => Block | undefined) => first(deck, fits),
    /** A specific kind, if it is still unused and fits. */
    kind: (kind: ModuleKind, fits: (kind: ModuleKind) => Block | undefined) => first([kind], fits),
    take: (kind: ModuleKind) => mark(kind),
    left: () => deck.filter((kind) => !used.has(kind)).length,
  }
}

/** How a corner cluster is built. Each corner of a sheet gets a different one. */
type ClusterStyle = 'ruled' | 'framed' | 'rail' | 'row'
const CLUSTER_STYLES: ClusterStyle[] = ['ruled', 'framed', 'rail', 'row']

/** Modules that can carry a sheet at hero size, by flavour, in the order they are tried. */
const HERO_KINDS: Record<ModuleContext['flavor'], ModuleKind[]> = {
  label: ['bignum', 'monogram', 'sign', 'barcode', 'emblem'],
  hud: ['bignum', 'sign', 'emblem', 'gauge', 'monogram'],
}
/** Scales tried for the hero, largest first, and for a cluster's lead module. */
const HERO_SCALES = [4.2, 3.6, 3, 2.6, 2.2, 1.8]
const LEAD_SCALE = 1.5

/** The context scaled by k. */
function variant(ctx: ModuleContext, k: number): ModuleContext {
  return { ...ctx, u: ctx.u * k }
}

/** The part of the content box the subject gets, after the strip takes the bottom. */
export function subjectArea(content: Rect, layout: Layout, u: number): Rect {
  if (layout === 'corners') return content
  const strip = stripHeight(u)
  return { x: content.x, y: content.y, w: content.w, h: content.h - strip - 24 * u }
}

function stripHeight(u: number) {
  return 150 * u
}

/**
 * Lays out the sheet: clusters packed into the corners of the content box (stacked from the
 * corner inwards, each module kept off the subject), a strip of two module rows along the
 * bottom, and callouts with leaders from measured points of the subject.
 */
export function arrange(ctx: ModuleContext, content: Rect, occupancy: Occupancy, options: { layout: Layout; density: number; callouts: number; titled: boolean }): Arrangement {
  const { u } = ctx
  const placed: Placed[] = []
  const rules: Arrangement['rules'] = []
  const pick = modulePicker(ctx)
  if (!options.titled) pick.take('title')
  /** The first hero kind, at the largest scale, that `fits` accepts; it is then used up for the sheet. */
  const heroBlock = (fits: (block: Block) => boolean) => {
    const kinds = [...HERO_KINDS[ctx.flavor]]
    for (let i = kinds.length - 1; i > 0; i -= 1) {
      const j = Math.floor(ctx.rng.next() * (i + 1))
      ;[kinds[i], kinds[j]] = [kinds[j], kinds[i]]
    }
    for (const kind of kinds) {
      for (const scale of HERO_SCALES) {
        const block = pick.kind(kind, () => {
          const candidate = makeModule(kind, variant(ctx, scale), kind === 'bignum')
          return fits(candidate) ? candidate : undefined
        })
        if (block) return { block, scale }
      }
    }
    return undefined
  }
  const gap = 14 * u
  const free = (rect: Rect) =>
    rect.x >= content.x - 0.5 &&
    rect.y >= content.y - 0.5 &&
    rect.x + rect.w <= content.x + content.w + 0.5 &&
    rect.y + rect.h <= content.y + content.h + 0.5 &&
    occupancyIn(occupancy, rect.x - gap, rect.y - gap, rect.w + gap * 2, rect.h + gap * 2) < 0.002 &&
    !placed.some((other) => overlaps(rect, other, gap))
  const commit = (rect: Rect, block: Block, zone: string, extra: Partial<Placed> = {}) => {
    placed.push({ ...rect, block, zone, tier: 'small', ...extra })
    stampRect(occupancy, rect.x, rect.y, rect.w, rect.h, 1)
  }

  let zones = 0
  const area = subjectArea(content, options.layout, u)

  // The strip: a rule along the top; the first row packs from the left with hairlines between
  // modules, the second packs from the right with open gaps, so the two rows do not repeat.
  if (options.layout !== 'corners') {
    zones += 1
    const h = stripHeight(u)
    const top = content.y + content.h - h
    rules.push({ x1: content.x, y1: top, x2: content.x + content.w, y2: top, zone: 'strip' })
    const rowGap = 18 * u
    const maxH = (h - rowGap * 3) / 2
    // On a strip-only sheet the hero opens the strip at its full height; the rows pack after it.
    let stripStart = content.x
    if (options.layout === 'strip') {
      const heroH = h - rowGap * 2
      const hero = heroBlock((block) => block.h <= heroH && block.w <= content.w * 0.4)
      if (hero) {
        commit({ x: content.x, y: top + rowGap + (heroH - hero.block.h) / 2, w: hero.block.w, h: hero.block.h }, hero.block, 'strip', { tier: 'hero' })
        stripStart = content.x + hero.block.w + gap * 3
        rules.push({ x1: stripStart - gap * 1.5, y1: top + rowGap, x2: stripStart - gap * 1.5, y2: top + h - rowGap, zone: 'strip' })
      }
    }
    let y = top + rowGap
    for (let row = 0; row < 2; row += 1) {
      let x = row === 0 ? stripStart : content.x + content.w
      const fits = (kind: ModuleKind) => {
        const block = makeModule(kind, ctx, kind === 'bignum')
        const room = row === 0 ? content.x + content.w - x : x - stripStart
        return block.h <= maxH && block.w <= room ? block : undefined
      }
      for (;;) {
        const block = row === 0 && x === stripStart && options.titled ? (pick.kind('title', fits) ?? pick.fill(fits)) : pick.fill(fits)
        if (!block) break
        const bx = row === 0 ? x : x - block.w
        if (row === 0 && x > stripStart) rules.push({ x1: x - gap * 1.2, y1: y, x2: x - gap * 1.2, y2: y + maxH, zone: 'strip' })
        commit({ x: bx, y: row === 0 ? y : y + maxH - block.h, w: block.w, h: block.h }, block, 'strip')
        x = row === 0 ? x + block.w + gap * 2.4 : bx - gap * 3.2
      }
      y += maxH + rowGap
    }
  }

  // Corner clusters: diagonal corners first, more corners as the density rises, and each corner
  // built a different way (ruled stack, framed stack, stack on a rail, a row along the edge).
  const corners = options.layout === 'strip' ? [] : options.layout === 'both' ? ['tl', 'tr'] : ['tl', 'br', 'tr', 'bl'].slice(0, options.density < 0.34 ? 2 : options.density < 0.67 ? 3 : 4)
  const styles = [...CLUSTER_STYLES]
  for (let i = styles.length - 1; i > 0; i -= 1) {
    const j = Math.floor(ctx.rng.next() * (i + 1))
    ;[styles[i], styles[j]] = [styles[j], styles[i]]
  }
  const perCluster = 2 + Math.round(options.density * 3)
  const maxW = content.w * 0.44
  const maxH = area.h * 0.42

  // The hero: one module at two to three times the size, alone in a corner of its own, so the
  // sheet reads big, middle, small instead of an even scatter of small parts.
  if (corners.length) {
    const heroCorner = corners.splice(ctx.rng.int(0, corners.length - 1), 1)[0]
    const left = heroCorner[1] === 'l'
    const topSide = heroCorner[0] === 't'
    const at = (block: Block) => ({ x: left ? content.x : content.x + content.w - block.w, y: topSide ? content.y : area.y + area.h - block.h, w: block.w, h: block.h })
    const hero = heroBlock((block) => block.w <= maxW * 1.15 && block.h <= maxH && free(at(block)))
    if (hero) {
      zones += 1
      commit(at(hero.block), hero.block, heroCorner, { tier: 'hero' })
    }
  }

  corners.forEach((corner, index) => {
    zones += 1
    const style = styles[index % styles.length]
    const left = corner[1] === 'l'
    const topSide = corner[0] === 't'
    const pad = style === 'framed' ? 12 * u : 0
    const indent = style === 'rail' ? 16 * u : 0
    const edgeX = left ? content.x + pad + indent : content.x + content.w - pad - indent
    const startY = (topSide ? content.y : area.y + area.h) + (topSide ? pad : -pad)
    const limit = topSide ? content.y + maxH : area.y + area.h - maxH
    const members: Placed[] = []
    // Stacks grow away from the corner; a row grows along the edge, wrapping once.
    let cursorY = startY
    let cursorX = edgeX
    let rowH = 0
    let rowsUsed = 1
    const place = (block: Block) => {
      if (style === 'row') {
        let x = left ? cursorX : cursorX - block.w
        let y = topSide ? cursorY : cursorY - block.h
        const overflow = left ? x + block.w > content.x + maxW : x < content.x + content.w - maxW
        if (overflow) {
          if (rowsUsed >= 2) return undefined
          rowsUsed += 1
          cursorY = topSide ? cursorY + rowH + gap * 1.4 : cursorY - rowH - gap * 1.4
          cursorX = edgeX
          rowH = 0
          x = left ? cursorX : cursorX - block.w
          y = topSide ? cursorY : cursorY - block.h
        }
        return { x, y, w: block.w, h: block.h }
      }
      const x = left ? edgeX : edgeX - block.w
      const y = topSide ? cursorY : cursorY - block.h
      if (topSide ? y + block.h > limit : y < limit) return undefined
      return { x, y, w: block.w, h: block.h }
    }
    // The cluster's lead module is drawn a size up; the rest stay small.
    let scale = LEAD_SCALE
    const fits = (kind: ModuleKind) => {
      const block = makeModule(kind, variant(ctx, scale), kind === 'bignum')
      if (block.w > maxW - pad * 2 - indent) return undefined
      const rect = place(block)
      return rect && free(rect) ? block : undefined
    }
    for (let i = 0; i < perCluster; i += 1) {
      scale = i === 0 ? LEAD_SCALE : 1
      let block = i === 0 ? pick.anchor(fits) : pick.fill(fits)
      if (!block && i === 0) {
        scale = 1
        block = pick.anchor(fits)
      }
      if (!block) break
      const rect = place(block)!
      commit(rect, block, corner, { tier: i === 0 && scale > 1 ? 'lead' : 'small' })
      members.push(placed[placed.length - 1])
      if (style === 'row') {
        cursorX = left ? rect.x + rect.w + gap * 2 : rect.x - gap * 2
        rowH = Math.max(rowH, rect.h)
      } else {
        cursorY = topSide ? rect.y + rect.h + gap * (style === 'ruled' ? 1.6 : 1.9) : rect.y - gap * (style === 'ruled' ? 1.6 : 1.9)
      }
    }
    if (!members.length) return
    const x0 = Math.min(...members.map((m) => m.x))
    const x1 = Math.max(...members.map((m) => m.x + m.w))
    const y0 = Math.min(...members.map((m) => m.y))
    const y1 = Math.max(...members.map((m) => m.y + m.h))
    if (style === 'ruled') {
      members.slice(1).forEach((member) => {
        const y = topSide ? member.y - gap * 0.8 : member.y + member.h + gap * 0.8
        rules.push({ x1: x0, y1: y, x2: x1, y2: y, zone: corner })
      })
    } else if (style === 'framed') {
      const fx0 = x0 - pad
      const fx1 = x1 + pad
      const fy0 = y0 - pad
      const fy1 = y1 + pad
      rules.push({ x1: fx0, y1: fy0, x2: fx1, y2: fy0, zone: corner }, { x1: fx1, y1: fy0, x2: fx1, y2: fy1, zone: corner }, { x1: fx1, y1: fy1, x2: fx0, y2: fy1, zone: corner }, { x1: fx0, y1: fy1, x2: fx0, y2: fy0, zone: corner })
      stampRect(occupancy, fx0, fy0, fx1 - fx0, fy1 - fy0, 1)
    } else if (style === 'rail') {
      const rx = left ? x0 - indent : x1 + indent
      rules.push({ x1: rx, y1: y0, x2: rx, y2: y1, zone: corner })
      for (const member of members) {
        const ty = member.y + Math.min(member.h / 2, 8 * u)
        rules.push({ x1: rx, y1: ty, x2: left ? rx + indent * 0.5 : rx - indent * 0.5, y2: ty, zone: corner })
      }
    } else if (members.length > 1) {
      // Row: a short tick between neighbours on the same line.
      members.slice(1).forEach((member, i) => {
        const prev = members[i]
        if (Math.abs(prev.y - member.y) > 1 && Math.abs(prev.y + prev.h - member.y - member.h) > 1) return
        const mx = left ? (prev.x + prev.w + member.x) / 2 : (member.x + member.w + prev.x) / 2
        const my = topSide ? member.y : member.y + member.h
        rules.push({ x1: mx, y1: my, x2: mx, y2: topSide ? my + 10 * u : my - 10 * u, zone: corner })
      })
    }
  })

  // Callouts: a leader from a measured point of the subject out to a two-line label beside it.
  const leaders: Leader[] = []
  const { facts } = ctx
  const which = (['top', 'right', 'bottom', 'left', 'centroid'] as const).slice()
  // Rotate the order by the seed, so sheets differ in which points they call out first.
  const shift = ctx.rng.int(0, which.length - 1)
  const order = [...which.slice(shift), ...which.slice(0, shift)]
  const centreX = facts.box.x + facts.box.w / 2
  for (const point of order) {
    if (leaders.length >= options.callouts) break
    const [heading, reading] = calloutText(ctx, point)
    const block = calloutBlock(ctx, heading, reading)
    const at = point === 'centroid' ? facts.centroid : facts[point]
    const right = point === 'right' || (point !== 'left' && (point === 'centroid' ? at.x >= centreX : ctx.rng.chance(0.5)))
    const reach = 36 * u
    const lx = right ? Math.max(facts.box.x + facts.box.w, at.x) + reach * 1.6 : Math.min(facts.box.x, at.x) - reach * 1.6 - block.w
    let done = false
    for (let step = 0; step < 40 && !done; step += 1) {
      const dy = (step % 2 === 0 ? 1 : -1) * Math.ceil(step / 2) * 10 * u
      const rect = { x: lx, y: at.y - block.h / 2 + dy, w: block.w, h: block.h }
      if (!free(rect)) continue
      const midY = rect.y + rect.h / 2
      const elbow = right ? rect.x - 10 * u : rect.x + rect.w + 10 * u
      const kneeX = right ? elbow - Math.min(reach, Math.abs(elbow - at.x) * 0.5) : elbow + Math.min(reach, Math.abs(elbow - at.x) * 0.5)
      commit(rect, block, 'callout')
      leaders.push({ points: [at, { x: kneeX, y: midY }, { x: elbow, y: midY }], at, label: placed[placed.length - 1] })
      done = true
    }
  }

  // Accents: a few small library marks (sparkles, stars, dots) in the free space beside the
  // subject, each a different mark, more as the density rises.
  const accents = Math.round(options.density * 2)
  const cx = facts.box.x + facts.box.w / 2
  const cy = facts.box.y + facts.box.h / 2
  let added = 0
  for (let tries = 0; tries < 60 && added < accents; tries += 1) {
    const size = ctx.rng.pick([14, 18, 24]) * u
    const angle = ctx.rng.float(0, Math.PI * 2)
    const out = ctx.rng.float(18, 70) * u
    const x = cx + Math.cos(angle) * (facts.box.w / 2 + out) - size / 2
    const y = cy + Math.sin(angle) * (facts.box.h / 2 + out) - size / 2
    const rect = { x, y, w: size, h: size }
    if (!free(rect)) continue
    commit(rect, accent(ctx, size), 'accent')
    added += 1
  }

  return { placed, leaders, rules, zones, subjectArea: area }
}

/** Boot progress of the i-th of n elements when the whole sheet is at progress `boot`. */
export function bootProgress(boot: number, index: number, count: number, window = 3) {
  if (boot >= 1) return 1
  return Math.min(1, Math.max(0, (boot * (count + window) - index) / window))
}

export function polyline(points: Point[]) {
  return points.map((p, i) => `${i ? 'L' : 'M'}${fmt(p.x)} ${fmt(p.y)}`).join('')
}

export function polylineLength(points: Point[]) {
  let sum = 0
  for (let i = 1; i < points.length; i += 1) sum += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y)
  return sum
}
