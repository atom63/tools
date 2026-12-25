import type { Locale } from '../i18n/locale'
import type { Poster, PosterSet } from './types'

/*
 * The library: finished posters to look at again and to start from. One file a set, so sets are added without
 * touching each other; `npm run library:add` writes them and the files in `public/library/`.
 */

export interface LibraryPoster extends Poster {
  set: PosterSet
  /** `<set>/<poster>`: its name in an address, and its files' path. */
  key: string
  name: string
  /** The picture, and the small one for a tile. */
  picture: string
  tile: string
}

const FOLDER = `${import.meta.env.BASE_URL}library`

const opens = ({ posters }: PosterSet) => posters.some(({ page }) => page)

/** A poster's name, from its id: `last-boat` is "Last boat". */
const posterName = (id: string) => (id.charAt(0).toUpperCase() + id.slice(1)).replaceAll('-', ' ')

/** The newest set first, and of one day those that open as pages. */
export const POSTER_SETS: PosterSet[] = Object.values(import.meta.glob<PosterSet>('./sets/*.json', { eager: true, import: 'default' })).sort(
  (a, b) => b.made.localeCompare(a.made) || Number(opens(b)) - Number(opens(a)) || a.name.localeCompare(b.name),
)

export const LIBRARY: LibraryPoster[] = POSTER_SETS.flatMap((set) =>
  set.posters.map((poster) => {
    const key = `${set.id}/${poster.id}`
    return { ...poster, set, key, name: posterName(poster.id), picture: `${FOLDER}/${key}.webp`, tile: `${FOLDER}/${key}-tile.webp` }
  }),
)

/** The first `count` posters that open as pages, taking one from each set in turn, and none that another set has a version of. */
export function libraryPicks(count: number): LibraryPoster[] {
  const picks = new Map<string, LibraryPoster>()
  const queues = POSTER_SETS.map(({ id }) => LIBRARY.filter(({ set, page }) => page && set.id === id))
  while (picks.size < count && queues.some((queue) => queue.length)) {
    for (const queue of queues) {
      let next = queue.shift()
      while (next && picks.has(next.id)) next = queue.shift()
      if (next && picks.size < count) picks.set(next.id, next)
    }
  }
  return [...picks.values()]
}

/** What a poster is called in a language: the Chinese name is the one printed on it, so not every poster has one. */
export const posterTitle = ({ name, zh }: LibraryPoster, locale: Locale) => (locale === 'zh' && zh) || name

export const posterPageUrl = ({ key }: LibraryPoster) => `${FOLDER}/${key}.axis.json`
export const posterPhotoUrl = (file: string) => `${FOLDER}/photos/${file}`
