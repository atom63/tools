import { isCjk } from '../tools/layout/typeset'
import { MANNERS, NOTES, Page, type DenseArt, type DenseChart, type DensePanel, type DensePictures, type DenseText, type Roles, type Size } from './densePage'
import { SKELETONS, type DenseKind } from './denseSkeletons'
import type { DenseWords } from './denseWords'
import type { Rect } from '../page/grid'

/*
 * Posters that say a lot: a title and a second one, a picture, rows drawn as a structure, and every other word in a
 * group of its own. Each arrangement is a skeleton of the page (denseSkeletons.ts) in one manner of speaking; type is
 * fitted to it by its ink (densePage.ts). An arrangement whose small type meets the picture, the rows or other type,
 * or does not read on a scene, is none.
 */

export { DENSE_FACES } from './densePage'
export { denseWords } from './denseWords'

export interface DensePoster {
  kind: DenseKind
  texts: DenseText[]
  /** Flat areas under the type, back to front, over a scene. */
  panels: DensePanel[]
  chart?: DenseChart
  art?: DenseArt
  /** Where the ink of the small pieces stands, by their place in the list; one without room has none. */
  pieces: { index: number; ink: Rect }[]
}

/** A picture that looks smaller than this share of the page is an afterthought. */
const SMALL_PICTURE = 0.24
/** One that stands among the rows may be smaller: they are about it. */
const AMONG = 0.18

/** Rows with type under this, px of a page 1600 wide, read only from close by. */
const SMALL_ROWS = 38

/** The skeletons that suit what there is to show, the most fitting first. */
function kindsFor({ main, scene, pieces }: DensePictures): DenseKind[] {
  if (scene) return ['ground', 'halves', 'columns', 'axis', 'ledger', 'spine', 'corners', 'hanging', 'masthead']
  if (!main) return ['wall', 'plates', 'halves', 'bands', 'columns', 'axis', 'ledger', 'hanging', 'spine', 'corners', 'masthead', 'hung', 'giant', 'stacked']
  const flat = main.r - main.l > 1.4 * (main.b - main.t)
  const first: DenseKind[] = pieces?.length ? ['axis'] : []
  const kinds: DenseKind[] = flat ? ['columns', 'bands', 'plates', 'axis', 'masthead', 'halves', 'giant', 'ledger', 'spine', 'hanging', 'hung', 'corners', 'stacked'] : ['stacked', 'through', 'hung', 'bands', 'plates', 'halves', 'giant', 'columns', 'axis', 'spine', 'masthead', 'hanging', 'corners', 'ledger']
  return [...new Set([...first, ...kinds])]
}

/** Every dense arrangement of the words that holds, and why the others do not. */
export function densePosters(words: DenseWords, size: Size, margin: number, roles: Roles, pictures: DensePictures = {}, most = Infinity): { posters: DensePoster[]; faults: string[] } {
  const faults: string[] = []
  // Notes that would fill a quarter of the paper leave no room for the rest, and trying takes long.
  const said = [...words.notes.map((note) => note.body).join('')].reduce((sum, char) => sum + (isCjk(char) ? 1 : 0.5), 0)
  if (said * NOTES.at(-1)! ** 2 * 1.5 > size.width * size.height * 0.25) return { posters: [], faults: ['the body is too long'] }
  // Two of them are little else than their rows.
  const kinds = kindsFor(pictures).filter((kind) => words.rows.trim() || (kind !== 'hanging' && kind !== 'ledger' && kind !== 'through'))
  const posters: DensePoster[] = []
  // A kind that comes again waits until the others had their first, and one with little room for the picture or the rows a turn longer.
  const waits = new Map<DensePoster, number>()
  // One kind after another, each in the next manner, so that the first few differ in both.
  for (let turn = 0; turn < MANNERS.length && posters.length < most; turn += 1) {
    kinds.forEach((kind, i) => {
      const manner = MANNERS[(turn + i) % MANNERS.length]
      let fault: string | undefined
      let best: { poster: DensePoster; type: number; looks: number } | undefined
      for (let tight = 0; tight < NOTES.length; tight += 1) {
        const page = new Page(manner, words, pictures, size, roles, tight)
        SKELETONS[kind](page, margin, tight)
        const wrong = page.finish()
        // The largest notes that hold are taken, unless smaller ones leave the rows room to be read.
        if (wrong || (best && page.rowType < best.type * 1.15)) {
          fault = wrong ?? fault
          continue
        }
        const poster = { kind, texts: page.texts, panels: page.panels, chart: page.chart, art: page.art, pieces: page.scatter(margin) }
        best = { poster, type: page.rowType, looks: page.looks() }
        if (page.rowType >= SMALL_ROWS) break
      }
      if (best) {
        const { poster, type, looks } = best
        waits.set(poster, posters.filter((one) => one.kind === kind).length + (looks < (kind === 'through' ? AMONG : SMALL_PICTURE) ? 1 : 0) + (type < SMALL_ROWS ? 1 : 0))
        posters.push(poster)
        return
      }
      faults.push(`${kind}/${manner.id}: ${fault}`)
    })
  }
  return { posters: posters.sort((a, b) => waits.get(a)! - waits.get(b)!), faults }
}
