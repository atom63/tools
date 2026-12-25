import type { ToolAssetLoader } from '../types'

/*
 * What a character is made of: components drawn for this tool (`public/lettering/components.txt`), put together as the
 * character's description says (`decompositions.json`). A component is strokes on a grid of columns and rows, so the
 * solver can give every stroke of a character one weight and every gap one width.
 */

/** A coordinate: columns or rows, or in a frame a place written as `e`, `m` or `h.3` (see components.txt). */
export type Coordinate = number | string
export type Bone = { kind: 'stroke' | 'dot'; points: [x: Coordinate, y: Coordinate][] } | { kind: 'stub'; x: Coordinate }

export interface Component {
  name: string
  /** The bands a frame keeps on the left, top, right and bottom of what it holds; none on a plain component. */
  room?: [left: number, top: number, right: number, bottom: number]
  columns: number
  rows: number
  bones: Bone[]
}

/** A character as a tree: a component, parts side by side (`row`) or stacked (`stack`), or a frame round a part. */
export type Tree = { kind: 'leaf'; component: Component } | { kind: 'row'; parts: Tree[] } | { kind: 'stack'; parts: Tree[] } | { kind: 'frame'; component: Component; inside: Tree }

interface Library {
  components: Map<string, Component>
  descriptions: Map<string, string>
  /** Characters this tool describes in its own way. */
  own: Map<string, string>
}

const HOLDS: Record<string, number> = { '⿰': 2, '⿱': 2, '⿲': 3, '⿳': 3, '⿴': 2, '⿵': 2, '⿶': 2, '⿷': 2, '⿸': 2, '⿹': 2, '⿺': 2 }

let library: Library | undefined
let loading: Promise<void> | undefined

export function loadBones(loadAsset: ToolAssetLoader): Promise<void> {
  loading ??= Promise.all([loadAsset('lettering/components.txt'), loadAsset('lettering/decompositions.json')]).then(
    ([components, descriptions]) => {
      const text = new TextDecoder()
      library = readLibrary(text.decode(components), JSON.parse(text.decode(descriptions)) as Record<string, string>)
    },
    (error: unknown) => {
      loading = undefined
      throw error
    },
  )
  return loading
}

function readLibrary(lines: string, descriptions: Record<string, string>): Library {
  const read: Library = { components: new Map(), descriptions: new Map(Object.entries(descriptions)), own: new Map() }
  for (const line of lines.split('\n')) {
    if (!line.trim() || line.startsWith('#')) continue
    if (line.startsWith('= ')) {
      const [, character, description] = line.split(' ')
      read.own.set(character, description)
      continue
    }
    const at = line.indexOf('|')
    const [name, ...sizes] = line.slice(0, at).trim().split(/\s+/)
    const framed = sizes[0] === 'F'
    const numbers = sizes.slice(framed ? 1 : 0).map(Number)
    const coordinate = (value: string): Coordinate => (framed && !Number.isFinite(Number(value)) ? value : Number(value))
    const bones = line.slice(at + 1).split(';').map((part): Bone => {
      const bone = part.trim()
      if (bone[0] === '^') return { kind: 'stub', x: coordinate(bone.slice(1)) }
      const points = bone.replace(/^\*/, '').trim().split(/\s+/).map((point): [Coordinate, Coordinate] => {
        const [x, y] = point.split(',')
        return [coordinate(x), coordinate(y)]
      })
      return { kind: bone[0] === '*' ? 'dot' : 'stroke', points }
    })
    read.components.set(name, framed ? { name, room: numbers as Component['room'], columns: 0, rows: 0, bones } : opened({ name, columns: numbers[0], rows: numbers[1], bones }))
  }
  return read
}

/** A component turned half round. */
function turned(component: Component): Component {
  const { columns, rows } = component
  const bones = component.bones.map((bone): Bone => (bone.kind === 'stub' ? { ...bone, x: columns - Number(bone.x) } : { ...bone, points: bone.points.map(([x, y]) => [columns - Number(x), rows - Number(y)]) }))
  return { ...component, bones }
}

/** A component opened up from both ends alike: opened from one alone, a stroke drawn in the middle would end up beside it. */
export function opened(component: Component): Component {
  const one = relaxed(component)
  const two = turned(relaxed(turned(component)))
  const [columns, rows] = [Math.max(one.columns, two.columns), Math.max(one.rows, two.rows)]
  const middle = (a: Coordinate, b: Coordinate, k: 'columns' | 'rows', most: number) => ((Number(a) / one[k] + Number(b) / two[k]) * most) / 2 || 0
  const bones = one.bones.map((bone, i): Bone => {
    const other = two.bones[i]
    if (bone.kind === 'stub' || other.kind === 'stub') return bone.kind === 'stub' && other.kind === 'stub' ? { ...bone, x: middle(bone.x, other.x, 'columns', columns) } : bone
    return { ...bone, points: bone.points.map(([x, y], n) => [middle(x, other.points[n][0], 'columns', columns), middle(y, other.points[n][1], 'rows', rows)]) }
  })
  return { ...component, columns, rows, bones }
}

/** The component opened up until strokes that face each other are at least one band apart. */
function relaxed(component: Component): Component {
  let bones = component.bones as { kind: Bone['kind']; points?: [number, number][]; x?: number }[]
  const size: [number, number] = [component.columns, component.rows]
  for (const axis of [1, 0] as const) {
    const other = axis === 1 ? 0 : 1
    const segments = bones.flatMap(({ kind, points }) => (kind === 'stroke' && points ? points.slice(1).map((to, i) => [points[i], to] as const) : []))
    const dots = bones.flatMap(({ kind, points }) => (kind === 'dot' && points ? [points[0]] : []))
    const bars = [
      ...segments.filter(([a, b]) => Math.abs(a[axis] - b[axis]) < 0.02 && Math.abs(a[other] - b[other]) > 0.02).map(([a, b]) => ({ at: a[axis], from: Math.min(a[other], b[other]), to: Math.max(a[other], b[other]), needs: 1 })),
      ...dots.map((dot) => ({ at: dot[axis], from: dot[other] - 0.25, to: dot[other] + 0.25, needs: 0.9 })),
    ]
    const levels = [...new Set([...segments.flat().map((point) => point[axis]), ...dots.map((dot) => dot[axis]), 0, size[axis]])].sort((a, b) => a - b)
    const place = new Map<number, number>([[levels[0], levels[0]]])
    levels.slice(1).forEach((level, i) => {
      let value = place.get(levels[i])! + level - levels[i]
      for (const bar of bars) {
        if (bar.at !== level) continue
        for (const before of bars) {
          if (before.at < bar.at - 0.02 && Math.min(bar.to, before.to) - Math.max(bar.from, before.from) > 0.04) value = Math.max(value, place.get(before.at)! + Math.min(bar.needs, before.needs))
        }
      }
      place.set(level, value)
    })
    const to = (level: number) => Math.round(place.get(level)! * 1000) / 1000
    bones = bones.map((bone) => {
      if (bone.points) return { ...bone, points: bone.points.map(([x, y]): [number, number] => (axis ? [x, to(y)] : [to(x), y])) }
      if (axis === 1) return bone
      const near = levels.reduce((best, level) => (Math.abs(level - bone.x!) < Math.abs(best - bone.x!) ? level : best))
      return { ...bone, x: to(near) + bone.x! - near }
    })
    size[axis] = to(size[axis])
  }
  return { ...component, columns: size[0], rows: size[1], bones: bones as Bone[] }
}

type Description = string | { holds: string; parts: Description[] }

/** Reads a description; an `x` after a character names another form of it. */
function parse(description: string): Description {
  const tokens = [...description].reduce<string[]>((all, char) => (char === 'x' && all.length ? [...all.slice(0, -1), `${all[all.length - 1]}x`] : [...all, char]), [])
  let at = 0
  const next = (): Description => {
    const token = tokens[at]
    at += 1
    return HOLDS[token] ? { holds: token, parts: Array.from({ length: HOLDS[token] }, next) } : token
  }
  return next()
}

const joined = (kind: 'row' | 'stack', parts: Tree[]): Tree => ({ kind, parts: parts.flatMap((part) => (part.kind === kind ? part.parts : [part])) })
const isFrame = (tree: Tree) => tree.kind === 'leaf' && !!tree.component.room

const trees = new Map<string, Tree | undefined>()

/** A character's tree; undefined when nobody has described it or drawn what it is made of. */
export function treeOf(character: string): Tree | undefined {
  if (!library) return undefined
  if (!trees.has(character)) trees.set(character, grow(library, character, '.', []))
  return trees.get(character)
}

/** `place` is where it stands, which picks its form: `<` on the left, `^` on top, `.` alone. */
function grow(from: Library, name: string, place: string, above: string[]): Tree | undefined {
  const drawn = from.components.get(name + place) ?? (from.own.has(name) ? undefined : from.components.get(name))
  // Its own description goes before a component, but not before the form for this very place.
  if (drawn && (place === '.' || !from.own.has(name))) return { kind: 'leaf', component: drawn }
  const description = from.own.get(name) ?? from.descriptions.get(name)
  if (!description || /[？⿻]/.test(description) || above.includes(name)) return undefined
  return build(from, parse(description), place === '.' ? '' : place, [...above, name])
}

function build(from: Library, description: Description, place: string, above: string[]): Tree | undefined {
  if (typeof description === 'string') return grow(from, description, place, above)
  const { holds, parts } = description
  const grown = (places: string[]) => {
    const all = parts.map((part, i) => build(from, part, places[i], above))
    return all.every((part) => part !== undefined) ? all : undefined
  }
  if (holds === '⿰' || holds === '⿲') {
    const all = grown(parts.map((_, i) => (i < parts.length - 1 ? '<' : '')))
    return all && joined('row', all)
  }
  if (holds === '⿱' || holds === '⿳') {
    const all = grown(parts.map((_, i) => (i < parts.length - 1 ? '^' : '')))
    if (!all) return undefined
    // A cover written on top is a frame round what follows.
    const cover = all.slice(0, -1).findIndex(isFrame)
    if (cover < 0) return joined('stack', all)
    const { component } = all[cover] as Extract<Tree, { kind: 'leaf' }>
    const rest = all.slice(cover + 1)
    const framed: Tree = { kind: 'frame', component, inside: rest.length > 1 ? joined('stack', rest) : rest[0] }
    return cover ? joined('stack', [...all.slice(0, cover), framed]) : framed
  }
  const outer = build(from, holds === '⿵' && parts[0] === '几' ? '几x' : parts[0], '', above)
  const inner = build(from, parts[1], '', above)
  if (!outer || !inner) return undefined
  if (outer.kind === 'leaf' && outer.component.room) return { kind: 'frame', component: outer.component, inside: inner }
  if (outer.kind === 'frame') return { ...outer, inside: joined('⿸⿵⿹'.includes(holds) ? 'stack' : 'row', [outer.inside, inner]) }
  return joined(holds === '⿺' || holds === '⿶' ? 'row' : 'stack', [outer, inner])
}
