import { noteMissing } from '../missing'
import { parsePath, writePath, type PathPoint, type Segment } from '../../shape/path'
import { getFace, loadFaces, type FaceName } from '../layout/face'
import type { ToolAssetLoader } from '../types'

/* Type bent round a form: a letter's outline in a place 1 by 1, cut into short pieces, each point then put where it goes. */

/** The faces to pick from. The first draws every script, and what another lacks. */
export const FACES = { heavy: 'hanSans', narrow: 'bebas', wide: 'bartle', black: 'mattoneBlack', hanWide: 'hanWide' } as const satisfies Record<string, FaceName>
export type TypeFace = keyof typeof FACES
export const FACE_LABELS: Record<TypeFace, string> = { heavy: '粗黑 Heavy', narrow: '窄体 Narrow', wide: '宽体 Wide', black: '特粗 Black', hanWide: '中文宽体 Wide Han' }

export const faceOf = (value: unknown): TypeFace => (Object.keys(FACES) as TypeFace[]).find((face) => face === value) ?? 'heavy'

export const loadTypeFace = (face: TypeFace, loadAsset: ToolAssetLoader, text: string) => loadFaces([...new Set<FaceName>([FACES.heavy, FACES[face]])], loadAsset, text)

const between = (a: PathPoint, b: PathPoint, t: number): PathPoint => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })

/** The same outline in shorter pieces, so that a bend shows along a straight line too. */
export function finer(segments: Segment[], pieces: number): Segment[] {
  let at: PathPoint = { x: 0, y: 0 }
  let start = at
  return segments.flatMap((segment): Segment[] => {
    const from = at
    if (segment.to === 'Z') {
      at = start
      // The closing side is as long as any other.
      return [...Array.from({ length: pieces - 1 }, (_, i): Segment => ({ to: 'L', points: [between(from, start, (i + 1) / pieces)] })), segment]
    }
    at = segment.points[segment.points.length - 1]
    if (segment.to === 'M') start = at
    if (segment.to === 'M') return [segment]
    if (segment.to !== 'C') return Array.from({ length: pieces }, (_, i): Segment => ({ to: 'L', points: [between(from, at, (i + 1) / pieces)] }))
    // Halved: a curve bends enough by itself.
    const [one, two, to] = segment.points
    const [a, b, c] = [between(from, one, 0.5), between(one, two, 0.5), between(two, to, 0.5)]
    const [d, e] = [between(a, b, 0.5), between(b, c, 0.5)]
    return [{ to: 'C', points: [a, d, between(d, e, 0.5)] }, { to: 'C', points: [e, c, to] }]
  })
}

/** The outline as straight pieces that never leave it by more than `off`: for a wide pen, which costs by the piece. */
export function plainer(segments: Segment[], off: number): PathPoint[][] {
  const loops: PathPoint[][] = []
  for (const { to, points } of segments) {
    const loop = loops[loops.length - 1]
    if (to === 'M') loops.push([points[0]])
    else if (to === 'L') loop.push(points[0])
    else if (to === 'C') {
      const [a, [b, c, d]] = [loop[loop.length - 1], points]
      for (let i = 1; i <= 8; i += 1) {
        const [t, s] = [i / 8, 1 - i / 8]
        const at = (key: 'x' | 'y') => s ** 3 * a[key] + 3 * s * s * t * b[key] + 3 * s * t * t * c[key] + t ** 3 * d[key]
        loop.push({ x: at('x'), y: at('y') })
      }
    }
  }
  const thin = (loop: PathPoint[]): PathPoint[] => {
    if (loop.length < 3) return loop
    const [from, to] = [loop[0], loop[loop.length - 1]]
    const long = Math.hypot(to.x - from.x, to.y - from.y)
    let [far, at] = [0, 0]
    for (let i = 1; i < loop.length - 1; i += 1) {
      const away = long < 1e-9 ? Math.hypot(loop[i].x - from.x, loop[i].y - from.y) : Math.abs((to.x - from.x) * (loop[i].y - from.y) - (to.y - from.y) * (loop[i].x - from.x)) / long
      if (away > far) [far, at] = [away, i]
    }
    return far <= off ? [from, to] : [...thin(loop.slice(0, at + 1)).slice(0, -1), ...thin(loop.slice(at))]
  }
  return loops.map((loop) => thin([...loop, loop[0]]))
}

/** The outline with every point put elsewhere. */
export const moved = (segments: Segment[], to: (point: PathPoint) => PathPoint) => segments.map((segment) => ({ to: segment.to, points: segment.points.map(to) }) as Segment)
export const bent = (segments: Segment[], to: (point: PathPoint) => PathPoint) => writePath(moved(segments, to))

/** A character's outline from edge to edge of a place 1 by 1, and how wide it is drawn for its height. */
export const letterOf = (char: string, face: TypeFace) => letterIn(char, FACES[face])

/** Whether one of these faces has the character; where none does, it is named as missing. */
export function hasLetter(char: string, faces: FaceName[]): boolean {
  const has = faces.some((face) => getFace(face)?.glyph(char)?.bounds)
  if (!has) noteMissing(char)
  return has
}

/** The same in any face of the library, with the one that stands behind it for what it lacks. A mere stroke, an I or a mark, is narrow next to
 *  its own face's H: an E of a narrow face is not one. */
export function letterIn(char: string, face: FaceName, behind: FaceName = FACES.heavy): { outline: Segment[]; wide: number; stroke: boolean } | undefined {
  const own = getFace(face)
  const font = own?.glyph(char) ? own : getFace(behind)
  const glyph = font?.glyph(char)
  const outline = glyph?.bounds && parsePath(glyph.d)
  if (!glyph?.bounds || !outline) {
    noteMissing(char)
    return undefined
  }
  const { x0, x1, y0, y1 } = glyph.bounds
  // Marks keep their height on the line; letters and characters fill it.
  const tall = font?.glyph('H')?.bounds ?? glyph.bounds
  const [top, foot] = y1 - y0 > (tall.y1 - tall.y0) * 0.6 ? [y0, y1] : [Math.min(y0, tall.y0), Math.max(y1, tall.y1)]
  return { outline: moved(outline, ({ x, y }) => ({ x: (x - x0) / Math.max(1, x1 - x0), y: (y - top) / (foot - top) })), wide: (x1 - x0) / (foot - top), stroke: x1 - x0 < (tall.x1 - tall.x0) * 0.55 }
}
