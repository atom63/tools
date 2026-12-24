import type { I18n } from '../i18n/context'
import type { Locale } from '../i18n/locale'
import type { PageSample } from '../lib/pageSamples'
import type { AxisPage } from '../page/types'
import { samplePage } from './document'
import { foldedPage } from './foldedPage'
import { sheetsPage } from './sheetsPage'

export const SAMPLE_WIDTH = 480
/** Where in its loop a sample's picture is taken: the folded sheet half open, where its folds can be seen. */
export const SAMPLE_AT: Partial<Record<PageSample, number>> = { folded: 0.3 }

/** A sample's picture on the home page, drawn by `npm run render:samples`. */
export const samplePicture = (id: PageSample, locale: Locale) => `pages/${id}-${locale}.webp`

/** A sample with its words in the interface's language. */
export function pageSample(id: PageSample, t: I18n['t']): AxisPage {
  if (id === 'lamp') return samplePage({ title: t('page.sample.title'), name: t('page.sample.name'), body: t('page.sample.body') })
  if (id === 'sheets') return sheetsPage()
  const word = (name: 'title' | 'latin' | 'dates' | 'time' | 'kind' | 'programme' | 'line' | 'more' | 'place' | 'when') => t(`page.folded.${name}`)
  return foldedPage({ title: word('title'), latin: word('latin'), dates: word('dates'), time: word('time'), kind: word('kind'), programme: word('programme'), line: word('line'), more: word('more'), place: word('place'), when: word('when') })
}
