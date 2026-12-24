import { bodyHeight, bodyMeasure, bodyMinWidth, bodyWidth, contentBox, headSet, headShapes, hitsPhoto, overlaps, photoAspectRange, presentRoles, roleSizes, sizesFor } from './geometry'
import type { Layout, LayoutProblem, Role } from './types'

const ROLES: Role[] = ['photo', 'head', 'body', 'meta']
const TOL = 0.5

/** Hard constraints; [] = passes. */
export function violations(p: LayoutProblem, layout: Layout): string[] {
  const out: string[] = []
  const c = contentBox(p)
  const r = roleSizes(p)
  const z = sizesFor(p, layout)
  const present = presentRoles(p)
  const roles = ROLES.filter((role) => layout.boxes[role])
  for (const role of ROLES) if (present[role] && !layout.boxes[role]) out.push(`${role} missing`)
  for (const role of roles) {
    // Fixed art may reach past the margins: only the text is held to them.
    if (role === 'photo' && p.art) continue
    const b = layout.boxes[role]!
    if (b.x < c.x - TOL || b.y < c.y - TOL || b.x + b.w > c.x + c.w + TOL || b.y + b.h > c.y + c.h + TOL || b.w <= 0 || b.h <= 0) {
      out.push(`${role} outside margin`)
    }
  }
  for (let i = 0; i < roles.length; i += 1) {
    for (let j = i + 1; j < roles.length; j += 1) {
      const a = layout.boxes[roles[i]]!
      const b = layout.boxes[roles[j]]!
      const hit = roles[i] === 'photo' ? hitsPhoto(p, b, a, r.space, r.gutter) : overlaps(a, b, r.space, r.gutter)
      if (hit) out.push(`overlap ${roles[i]}/${roles[j]}`)
    }
  }
  const photo = layout.boxes.photo
  if (photo && !p.art) {
    const a = photo.w / photo.h
    const [lo, hi] = photoAspectRange(p)
    if (a < 0.5 * p.photoAspect * (1 - 1e-6) || a > 2 * p.photoAspect * (1 + 1e-6)) out.push(`photo aspect ${a.toFixed(3)}`)
    else if (a < lo * (1 - 1e-6) || a > hi * (1 + 1e-6)) out.push(`photo crops subject ${a.toFixed(3)}`)
  }
  const body = layout.boxes.body
  if (body && body.w > bodyMeasure(p) + TOL) out.push('body too wide')
  if (body && body.w < bodyMinWidth(p, z.body) - TOL) out.push('body too narrow')
  if (body && (bodyHeight(p, body.w, z.body) > body.h + TOL || bodyWidth(p, body.w, z.body) > body.w + TOL)) out.push('body overflows')
  const head = layout.boxes.head
  if (head) {
    const shape = layout.head ?? 'line'
    if (!headShapes(p).includes(shape)) out.push(`head shape ${shape}`)
    const set = headSet(p, shape, layout.titleSize, head.w, z.subtitle)
    if (p.text.title) {
      const s = layout.titleSize
      const title = set.pieces.filter((piece) => piece.role === 'title')
      if (s < r.titleMin - 1e-6 || s > r.titleMax + 1e-6 || title.some((piece) => piece.x + piece.w > head.w + TOL)) {
        out.push(`title size ${s.toFixed(1)}`)
      }
    }
    if (set.pieces.some((piece) => piece.role === 'subtitle' && piece.x + piece.w > head.w + TOL)) out.push('subtitle too wide')
    if (head.h + TOL < set.h) out.push('head height')
  }
  // Title first: the body never starts above the head, nor beside it on the left.
  if (head && body) {
    const beside = body.y < head.y + head.h && head.y < body.y + body.h
    if (body.y < head.y - TOL || (beside && body.x < head.x - TOL)) out.push('body before head')
  }
  const meta = layout.boxes.meta
  if (meta && p.measure.width(p.text.meta, z.meta, false) > meta.w + TOL) out.push('meta too wide')
  if (meta && Math.abs(meta.y - c.y) > TOL && Math.abs(meta.y + meta.h - (c.y + c.h)) > TOL) out.push('meta off edge')
  return out
}
