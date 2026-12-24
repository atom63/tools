import type { MessageKey } from '../i18n/messages/zh'
import type { TextElement } from '../page/types'

/** A way to set text that the library offers. */
export interface TextStyle {
  id: string
  label: MessageKey
  words: MessageKey
  set: Pick<TextElement, 'face' | 'size' | 'leading' | 'tracking' | 'vertical'>
  /** Columns and rows it takes on the page. */
  span: [number, number]
  /** Its size in the library, CSS px: the steps between the styles stay, closer together. */
  shown: number
}

/** Only faces with both Han and Latin letters: the words are typed over in either. */
export const TEXT_STYLES: TextStyle[] = [
  { id: 'title-sans', label: 'page.style.titleSans', words: 'page.generate.title', set: { face: 'hanSans', size: 260, leading: 1.1 }, span: [8, 3], shown: 40 },
  { id: 'title-song', label: 'page.style.titleSong', words: 'page.generate.title', set: { face: 'hanSongLight', size: 260, leading: 1.1 }, span: [8, 3], shown: 40 },
  { id: 'title-vertical', label: 'page.style.titleVertical', words: 'page.generate.title', set: { face: 'hanSongLight', size: 260, leading: 1.1, vertical: true }, span: [3, 7], shown: 32 },
  { id: 'subtitle', label: 'page.generate.subtitle', words: 'page.generate.subtitle', set: { face: 'hanText', size: 96, leading: 1.2 }, span: [6, 2], shown: 24 },
  { id: 'body', label: 'page.generate.body', words: 'page.sample.body', set: { face: 'hanText', size: 36, leading: 1.6 }, span: [5, 4], shown: 10 },
  { id: 'meta', label: 'page.generate.meta', words: 'page.generate.meta', set: { face: 'hanText', size: 28, leading: 1.4, tracking: 40 }, span: [4, 1], shown: 12 },
]
