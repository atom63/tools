import { createHash } from 'node:crypto'
import { access, readFile, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { generateFaces, generateLayout, mixed, readLayoutFrom, type Refusal } from '../src/layout-editor/generate'
import { generateSeries } from '../src/layout-editor/series'
import { isGraphic } from '../src/layout-editor/document'
import { changeText, diffPages, fields, type PageChange } from '../src/page/diff'
import { hasBack } from '../src/page/effects'
import type { Rect } from '../src/page/grid'
import { composePage, renderPage, sideOf, type Layer, type Picture } from '../src/page/render'
import { resolvePage } from '../src/page/resolve'
import type { AxisPage, ResolvedPage } from '../src/page/types'
import { readToolAsset } from '../scripts/toolAssets'
import { tools } from '../src/tools'
import { loadFaces } from '../src/tools/layout/face'
import { contrastRatio } from '../src/tools/layout/layer'
import { loadPhrases } from '../src/tools/layout/phrases'
import { RATIO_SIZES } from '../src/tools/ratios'
import type { RenderSession } from './browser'
import { formatIssues } from './load'
import { drawnPictures, noticeText, readPageFile } from './page'
import { configNames, ORIGINALS, verdictOf } from './workspace'

/*
 * The agent's side of the loop: what a hand changed in a page (`axis diff`), other arrangements of it
 * (`axis generate`) and what is wrong with one before anybody is shown it (`axis inspect`).
 */

interface ReadPage {
  page: AxisPage
  resolved: ResolvedPage
}

async function read(path: string): Promise<ReadPage> {
  const page = await readPageFile(path)
  const resolved = resolvePage(page, tools)
  if (!('elements' in resolved)) throw new Error(formatIssues(basename(path), resolved.issues).trimEnd())
  return { page, resolved }
}

/** What differs between two files of one kind: pages, or configurations of a tool field by field. */
async function compare(from: string, to: string): Promise<PageChange[]> {
  const [a, b] = (await Promise.all([from, to].map((path) => readFile(path, 'utf8')))).map((text) => JSON.parse(text) as { format?: unknown })
  if (a.format === 'axis/1' && b.format === 'axis/1') return fields(a, b)
  return diffPages(await read(from), await read(to))
}

export interface HandChanges {
  /** `studio`: the last version was saved in the studio, over an agent's. `none`: no hand has saved over it. `file`: compared with a file that was named. */
  by: 'studio' | 'none' | 'file'
  changes: PageChange[]
}

/** What the studio's saves changed in the file at `path` since an agent wrote it; or what differs from the file `than`. */
export async function pageChanges(path: string, than?: string): Promise<HandChanges> {
  if (than) return { by: 'file', changes: await compare(than, path) }
  const originals = join(dirname(path), ORIGINALS)
  const name = basename(path)
  const saved = await readFile(join(originals, name.replace(/\.axis\.json$/, '.saved')), 'utf8').catch(() => undefined)
  const text = await readFile(path, 'utf8')
  // Written by someone else since the studio's last save: this version has not been in a hand.
  if (saved !== createHash('sha256').update(text).digest('hex')) {
    await compare(path, path)
    return { by: 'none', changes: [] }
  }
  return { by: 'studio', changes: await compare(join(originals, name), path) }
}

export function changesText(file: string, { by, changes }: HandChanges, than?: string): string {
  if (by === 'none') return `${file}: not changed by hand (the studio has not saved over this version)\n`
  const since = by === 'studio' ? 'by hand' : `from ${than}`
  if (!changes.length) return `${file}: saved, with nothing changed ${since}\n`
  return `${file}: ${changes.length} ${changes.length === 1 ? 'change' : 'changes'} ${since}\n${changes.map((change) => `  ${changeText(change)}\n`).join('')}`
}

const REFUSED: Record<Refusal, string> = {
  title: 'it has no title: write one as a text element or in "layout": { "title": … }',
  lockedTitle: 'its title is locked; unlock it to arrange the page again',
  missing: 'the faces have no',
  dense: 'no dense poster holds; shorten the words, unlock what stays, take away text of your own and a second chart, or write "style": "plain"',
  look: 'the "look" has nothing to lie on: tiles need a framed, upright picture made from a photo, glass a picture or a large title',
  room: 'nothing fits; shorten the words, or unlock or move what stays',
}

export interface Arranged {
  path: string
  pick: number
}

/** The page at `path` as the engine takes it, its pictures drawn and the faces it may use loaded. */
async function toArrange(path: string, session: () => Promise<RenderSession>) {
  const { page, resolved } = await read(path)
  const drawn = await drawnPictures(sideOf(resolved, 'front'), path, session, resolved.photos)
  const front = sideOf(resolved, 'front')
  const { layers } = composePage(front, drawn.pictures)
  const layout = resolved.layout ?? readLayoutFrom(front, layers)
  const graphic = page.elements.find((element) => element.id === layout.picture && isGraphic(element)) && layout.picture !== undefined ? drawn.pictures[layout.picture] : undefined
  const pixels = graphic && { ...(await (await session()).pixels(graphic.svg, graphic.width, graphic.height)), background: graphic.background }
  await loadFaces(generateFaces({ ...page, layout }), readToolAsset, Object.values(layout).filter((value) => typeof value === 'string').join(''))
  await loadPhrases()
  return { source: { ...page, layout }, page: { ...resolved, layout }, layers, pixels }
}

/** Writes pages beside their sources. All or nothing: half a round is no round. */
async function writeAll(pages: { path: string; page: AxisPage }[], force?: boolean) {
  for (const { path } of pages) if (!force && (await access(path).then(() => true, () => false))) throw new Error(`${basename(path)} exists; add --force to replace it`)
  for (const { path, page } of pages) await writeFile(path, `${JSON.stringify(page, null, 2)}\n`)
}

const beside = (path: string, name: string | number) => path.replace(/(\.axis)?\.json$/, `-${name}.axis.json`)

/**
 * Writes arrangements of the page at `path` by the layout engine, each as `<name>-<pick>.axis.json` beside it.
 * Locked elements, and those the layout does not name, stay where they are. `of` is how many there are.
 */
export async function generatePages(path: string, options: { pick?: number; count?: number; force?: boolean }, session: () => Promise<RenderSession>): Promise<{ written: Arranged[]; of: number }> {
  const { source, page, layers, pixels } = await toArrange(path, session)
  const arrange = (pick: number) => {
    const made = generateLayout(source, page, layers, pick, pixels)
    if ('refused' in made) throw new Error(`${basename(path)}: ${REFUSED[made.refused]}${made.missing ? ` ${made.missing}` : ''}`)
    return made
  }
  const first = arrange(options.pick ?? 1)
  if (options.pick !== undefined && options.pick > first.count) throw new Error(`${basename(path)}: there are ${first.count} arrangements, no ${options.pick}`)
  const from = options.pick ?? 1
  const all = Array.from({ length: Math.min(options.count ?? 1, first.count - from + 1) }, (_, i) => (i ? arrange(from + i) : first))
  const written = all.map(({ pick, page: made }) => ({ path: beside(path, pick), pick, page: made }))
  await writeAll(written, options.force)
  return { written: written.map(({ path: target, pick }) => ({ path: target, pick })), of: first.count }
}

/** Writes the pages at `paths` as one series for every arrangement they all have, each as `<name>-<arrangement>.axis.json`. */
export async function generateSeriesPages(paths: string[], options: { force?: boolean }, session: () => Promise<RenderSession>): Promise<{ kind: string; paths: string[] }[]> {
  const pages: Awaited<ReturnType<typeof toArrange>>[] = []
  for (const path of paths) pages.push(await toArrange(path, session))
  if (pages.some(({ page }) => page.canvas !== pages[0].page.canvas || page.grid.margin !== pages[0].page.grid.margin)) throw new Error('the pages of a series share one canvas and one margin')
  const all = generateSeries(pages)
  if (!all.length) throw new Error('no arrangement fits every one of these pages; give each a title, a subtitle in Latin and small text, and a picture to all or to none')
  await writeAll(all.flatMap(({ kind, pages: made }) => made.map((page, i) => ({ path: beside(paths[i], kind), page }))), options.force)
  return all.map(({ kind }) => ({ kind, paths: paths.map((path) => beside(path, kind)) }))
}

export interface Inspection {
  /** What has to be put right before the page is shown. */
  problems: string[]
  /** What was measured, for a judgement that is not a rule. */
  facts: string[]
}

const right = ({ x, w }: Rect) => x + w
const bottom = ({ y, h }: Rect) => y + h
const across = (a: Rect, b: Rect) => Math.max(b.x - right(a), a.x - right(b))
const along = (a: Rect, b: Rect) => Math.max(b.y - bottom(a), a.y - bottom(b))
/** Px between two boxes, along the axis they are apart on; negative by how far one is in the other. */
const gap = (a: Rect, b: Rect) => Math.max(across(a, b), along(a, b))

/** A layer's ink box as it lies: turned about its frame's centre. */
function lying({ box, frame, rotate, clipped }: Layer): Rect {
  const seen = clipped ? { x: Math.max(box.x, frame.x), y: Math.max(box.y, frame.y), w: Math.min(right(box), right(frame)) - Math.max(box.x, frame.x), h: Math.min(bottom(box), bottom(frame)) - Math.max(box.y, frame.y) } : box
  if (!rotate) return seen
  const [cx, cy, turn] = [frame.x + frame.w / 2, frame.y + frame.h / 2, (rotate * Math.PI) / 180]
  const corners = [seen.x, right(seen)].flatMap((x) => [seen.y, bottom(seen)].map((y) => [cx + (x - cx) * Math.cos(turn) - (y - cy) * Math.sin(turn), cy + (x - cx) * Math.sin(turn) + (y - cy) * Math.cos(turn)]))
  const [xs, ys] = [corners.map(([x]) => x), corners.map(([, y]) => y)]
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }
}

/** Measures the open page at rest: its text as it is set, its pictures by the box of their ink. */
export async function inspectPage(path: string, session: () => Promise<RenderSession>): Promise<Inspection> {
  const { resolved } = await read(path)
  const front = await inspectSide(resolved, 'front', path, session)
  front.problems.unshift(...resolved.issues.map((issue) => `${issue.path || '(file)'}: ${issue.message}`))
  if (!hasBack(resolved)) return front
  const back = await inspectSide(resolved, 'back', path, session)
  return { problems: [...front.problems, ...back.problems], facts: [...front.facts, ...back.facts.map((fact) => `back, ${fact}`)] }
}

/** Px a page is drawn wide to see whether its text shows. */
const SEEN_AT = 800
/** Under this contrast with what lies there without it, a stroke is not seen. */
const UNSEEN = 1.5
/** The share of a text that may be lost, as where a letter crosses an edge. */
const LOST = 0.2
/** Under this share of the page's width a text is small, and needs 4.5:1; from it on 3:1 does. */
const SMALL = 0.06

const hex = (data: ArrayLike<number>, i: number) => `#${[0, 1, 2].map((c) => data[i + c].toString(16).padStart(2, '0')).join('')}`

/** The share of the text `id` that does not show on the drawn page: over a ground of its colour, or under something. */
async function lostShare(page: ResolvedPage, pictures: Record<string, Picture>, id: string, session: () => Promise<RenderSession>): Promise<number> {
  const { width, height } = RATIO_SIZES[page.canvas]
  const size = [SEEN_AT, Math.round((SEEN_AT * height) / width)] as const
  const without = (hidden: (other: string) => boolean) => ({ ...page, overrides: Object.fromEntries(page.elements.map((element) => [element.id, { ...page.overrides[element.id], hidden: page.overrides[element.id]?.hidden || hidden(element.id) }])) })
  const drawn = async (shown: ResolvedPage) => (await (await session()).pixels(renderPage(shown, pictures).print, ...size)).data
  const [whole, ground, alone, blank] = await Promise.all([drawn(page), drawn(without((other) => other === id)), drawn(without((other) => other !== id)), drawn(without(() => true))])
  // How far each stroke is from the paper by itself; its soft edges are left out.
  const far = (i: number) => Math.abs(alone[i] - blank[i]) + Math.abs(alone[i + 1] - blank[i + 1]) + Math.abs(alone[i + 2] - blank[i + 2])
  let most = 0
  for (let i = 0; i < alone.length; i += 4) most = Math.max(most, far(i))
  let strokes = 0
  let lost = 0
  if (most) for (let i = 0; i < alone.length; i += 4) {
    if (far(i) < most * 0.8) continue
    strokes += 1
    if ((contrastRatio(hex(whole, i), hex(ground, i)) ?? 21) < UNSEEN) lost += 1
  }
  return strokes ? lost / strokes : 0
}

/** Whether `line` is thin and runs along the words in `ink`, neither over nor under them. */
function strikes(line: Rect, ink: Rect): boolean {
  const middle = (line.y + line.h / 2 - ink.y) / ink.h
  const along = Math.min(right(line), right(ink)) - Math.max(line.x, ink.x)
  return line.h < ink.h / 3 && middle > 0.1 && middle < 0.9 && along > ink.w / 3
}

async function inspectSide(resolved: ResolvedPage, side: 'front' | 'back', path: string, session: () => Promise<RenderSession>): Promise<Inspection> {
  const page = sideOf(resolved, side)
  const { pictures, warnings } = await drawnPictures(page, path, session, resolved.photos)
  const { layers, notices } = composePage(page, pictures)
  const { width, height } = RATIO_SIZES[page.canvas]
  const { roles } = page.palette
  const problems = [...warnings.split('\n').filter(Boolean).map((line) => line.replace(/^.*?: warning /, '')), ...notices.map((notice) => `${notice.id}: ${noticeText(notice)}`)]
  const facts: string[] = []
  /** A text's colour as its opacity leaves it on the page. */
  const shown = ({ color, opacity }: { color: string; opacity: number }) => mixed(roles.background, color, opacity)
  const placed = layers.map((layer) => ({ layer, ink: lying(layer) }))
  const sheet = { x: 0, y: 0, w: width, h: height }
  /** Two texts may share a place where they are told apart: by a colour of the crossing, or by 3:1 between their own. */
  const apart = (under: Layer, over: Layer) => under.kind === 'text' && over.kind === 'text' && (under.textOver !== undefined || (contrastRatio(shown(under), shown(over)) ?? 0) >= 3)
  // A text that is the ground of another may be quiet: how quiet is for the eye.
  const partOf = (id: string) => page.layout?.made?.[id] ?? id
  const grounds = new Set(placed.flatMap(({ layer, ink }, i) => (placed.slice(i + 1).some((item) => apart(layer, item.layer) && gap(ink, item.ink) < 0) ? [partOf(layer.id)] : [])))
  for (const [i, { layer, ink }] of placed.entries()) {
    const { id } = layer
    const off = Math.round(Math.max(-ink.x, -ink.y, right(ink) - width, bottom(ink) - height))
    const outside = gap(ink, sheet) >= 0
    if (outside) problems.push(`${id}: is off the page`)
    else if (off > 0 && layer.kind === 'text') problems.push(`${id}: runs ${off} px off the page`)
    if (layer.kind !== 'text') continue
    for (const { layer: other, ink: at } of placed.slice(i + 1)) if (other.kind === 'text' && gap(ink, at) < 0 && !apart(layer, other)) problems.push(`${id}: lies on ${other.id} (${Math.round(-gap(ink, at))} px)`)
    // Over a picture or a shape its ground is not the page's: that is for the eye.
    const over = placed.slice(0, i).some(({ layer: under, ink: at }) => under.kind !== 'text' && gap(ink, at) < 0)
    const contrast = contrastRatio(layer.color, roles.background)
    if (!over && contrast !== undefined && contrast < 3) (grounds.has(partOf(id)) ? facts : problems).push(`${id}: contrast ${contrast.toFixed(1)} on the page, under 3`)
    const element = page.elements.find((item) => item.id === id)
    if (!over && contrast !== undefined && contrast >= 3 && Number(contrast.toFixed(1)) < 4.5 && element?.kind === 'text' && element.text.size < width * SMALL && !grounds.has(partOf(id))) problems.push(`${id}: contrast ${contrast.toFixed(1)} on the page, under 4.5 for text this small`)
    // A rule through the middle of small words strikes them out, whatever their contrast.
    const struck = placed.find(({ layer: other, ink: at }) => other.kind !== 'text' && strikes(at, ink))
    if (struck && element?.kind === 'text' && element.text.size < width * SMALL) problems.push(`${id}: ${struck.layer.id} runs through it like a line through words`)
    if (placed.some(({ layer: other, ink: at }) => other.kind !== 'text' && gap(ink, at) < 0)) {
      const lost = await lostShare(page, pictures, id, session)
      if (lost > LOST) problems.push(`${id}: ${Math.round(lost * 100)}% of it cannot be seen against what it lies on or under`)
    }
  }
  const seen = placed.filter(({ ink }) => gap(ink, sheet) < 0)
  const share = ({ ink }: (typeof placed)[number]) => ((Math.min(right(ink), width) - Math.max(ink.x, 0)) * (Math.min(bottom(ink), height) - Math.max(ink.y, 0))) / (width * height)
  const [largest] = [...seen].sort((a, b) => share(b) - share(a))
  if (largest) facts.push(`largest: ${largest.layer.id}, ${Math.round(share(largest) * 100)}% of the page (the box of its ink)`)
  const sizes = page.elements.flatMap((element) => (element.kind === 'text' && placed.some(({ layer }) => layer.id === element.id) ? [element.text.size] : []))
  if (sizes.length) facts.push(`text sizes: ${[...new Set(sizes)].sort((a, b) => b - a).join(', ')} px`)
  for (const { layer, ink } of seen) {
    const covers = layer.kind === 'text' ? seen.slice(seen.findIndex((item) => item.layer === layer) + 1).filter((item) => item.layer.kind !== 'text' && gap(ink, item.ink) < 0) : []
    const sides = { left: ink.x, right: width - right(ink), top: ink.y, bottom: height - bottom(ink) }
    const near = seen.filter((item) => item.layer !== layer).map((item) => ({ id: item.layer.id, px: Math.round(gap(ink, item.ink)) })).sort((a, b) => a.px - b.px)[0]
    facts.push(`${layer.id}: ${Object.entries(sides).map(([side, px]) => `${side} ${Math.round(px)}`).join(', ')}${near ? `; ${near.px < 0 ? `overlaps ${near.id}` : `${near.px} px to ${near.id}`}` : ''}${covers.length ? `; behind ${covers.map((item) => item.layer.id).join(', ')}: look whether it can be read` : ''}`)
  }
  return { problems, facts }
}

/** What was said of each version, one line each. A folder stands for all the studio lists when it is opened on it. */
export async function verdictLines(path: string, shown: string): Promise<string> {
  const folder = (await stat(path)).isDirectory()
  const files = folder ? (await configNames(path)).sort(new Intl.Collator('en', { numeric: true }).compare) : ['']
  const lines = await Promise.all(files.map(async (name) => {
    const at = join(path, name)
    const said = await verdictOf(at, await readFile(at, 'utf8'))
    const { verdict, reasons } = said?.verdict ?? {}
    const answer = verdict ? `${verdict}${reasons ? ` (${reasons.join(', ')})` : ''}` : undefined
    return `${folder ? join(shown, name) : shown}: ${said?.current ? answer : answer ? `not judged; the version before it: ${answer}` : 'not judged'}\n`
  }))
  return lines.join('') || `${shown}: no .axis.json files\n`
}
