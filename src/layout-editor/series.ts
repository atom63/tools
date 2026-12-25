import type { Layer } from '../page/render'
import type { AxisPage, LayoutText, ResolvedPage } from '../page/types'
import { AROUND } from '../tools/layout/type/picture'
import { generateLayout, SERIES_KINDS, type Pixels, type SeriesKind, type SeriesRule } from './generate'

/** One page of a series, as `generateLayout` takes it. */
export interface SeriesPage {
  source: AxisPage
  page: ResolvedPage
  layers: Layer[]
  pixels?: Pixels
}

/** The sizes a part of the text has on a generated page, canvas px. */
const sizesOf = ({ elements, layout }: AxisPage, part: LayoutText) => elements.flatMap((element) => ('text' in element && layout?.made?.[element.id] === part && element.size ? [element.size] : []))

/**
 * The pages arranged as one series, once for every arrangement all of them have: the same arrangement, faces and
 * margin, one title size and, round a picture, one subtitle size, each that of the page with the least room for it.
 * The words, picture and palette stay each page's own. In type over type the subtitle is as large as its words let it be.
 */
export function generateSeries(pages: SeriesPage[]): { kind: SeriesKind; pages: AxisPage[] }[] {
  const [first] = pages
  if (!first || pages.some(({ page }) => page.canvas !== first.page.canvas || page.grid.margin !== first.page.grid.margin)) return []
  return SERIES_KINDS.flatMap((kind) => {
    const shared: LayoutText[] = kind in AROUND ? ['title', 'subtitle'] : ['title']
    const set = (most?: SeriesRule['most']) => {
      const made = pages.map(({ source, page, layers, pixels }) => generateLayout(source, page, layers, 1, pixels, { kind, most }))
      return made.every((item) => 'page' in item) ? made.map((item) => item.page) : undefined
    }
    // Smaller type can leave a page another arrangement of its lines, so the sizes are read again until they hold.
    let made = set()
    for (let turn = 0; made && turn < 4; turn += 1) {
      const sizes = (part: LayoutText) => made!.flatMap((page) => sizesOf(page, part))
      // A part that no page has is settled.
      if (shared.every((part) => !sizes(part).length || Math.max(...sizes(part)) - Math.min(...sizes(part)) < 1)) return [{ kind, pages: made }]
      made = set({ title: Math.min(...sizes('title')), latin: Math.min(...sizes('subtitle')) })
    }
    return []
  })
}
