/** A finished poster in the library. Its files are in `public/library/<set>/`, put there by `npm run library:add`. */
export interface Poster {
  /** Its name in small letters: the files are called by it, and what is shown is read from it. */
  id: string
  /** Its Chinese name, when it has one. */
  zh?: string
  width: number
  height: number
  /** Its page is there too, so it can be opened and changed. */
  page?: true
}

/** Posters made together. */
export interface PosterSet {
  id: string
  name: string
  zh: string
  /** The day it was finished, `YYYY-MM-DD`. */
  made: string
  posters: Poster[]
}
