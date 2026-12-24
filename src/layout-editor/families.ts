import type { FaceName } from '../tools/layout/face'

/** The weights a family can have, lightest first. */
export const WEIGHTS = ['light', 'regular', 'medium', 'bold', 'black'] as const
export type Weight = (typeof WEIGHTS)[number]

export interface Family {
  id: string
  /** Its name; the families named by a word of the interface have a message instead. */
  name?: string
  faces: Partial<Record<Weight, FaceName>>
  /** It has Chinese characters. */
  han?: true
}

const latin = (id: 'poppins' | 'montserrat' | 'outfit' | 'redHat' | 'host', name: string): Family => ({ id, name, faces: { light: `${id}Light`, medium: `${id}Medium`, bold: `${id}Bold` } })

/** The page's faces as typefaces with weights; every face is in one of them (`verify:properties`). */
export const FAMILIES: Family[] = [
  { id: 'han', han: true, faces: { light: 'hanTextLight', regular: 'hanText', bold: 'hanTextBold', black: 'hanSans' } },
  { id: 'song', han: true, faces: { light: 'hanSongLight', black: 'hanSong' } },
  { id: 'hanNarrow', han: true, faces: { bold: 'hanNarrow' } },
  { id: 'hanWide', han: true, faces: { bold: 'hanWide' } },
  { id: 'hanDin', han: true, faces: { bold: 'hanDin' } },
  { id: 'hanGlow', han: true, faces: { black: 'hanGlow' } },
  { id: 'hanFlex', han: true, faces: { bold: 'hanFlex' } },
  { id: 'kaiChill', han: true, faces: { regular: 'kaiChill' } },
  { id: 'kaiTW', han: true, faces: { regular: 'kaiTW' } },
  { id: 'kaiUming', han: true, faces: { regular: 'kaiUming' } },
  { id: 'qiji', han: true, faces: { regular: 'qiji' } },
  { id: 'mono', faces: { light: 'monoLight', regular: 'mono', bold: 'monoBold' } },
  { id: 'grotesk', name: 'Geist', han: true, faces: { regular: 'grotesk' } },
  latin('poppins', 'Poppins'),
  latin('montserrat', 'Montserrat'),
  latin('outfit', 'Outfit'),
  latin('redHat', 'Red Hat Display'),
  latin('host', 'Host Grotesk'),
  { id: 'italic', faces: { regular: 'italic' } },
  { id: 'interTight', name: 'Inter Tight', faces: { regular: 'interTight', bold: 'interTightBold' } },
  { id: 'instrumentSans', name: 'Instrument Sans', faces: { regular: 'instrumentSans', bold: 'instrumentSansBold' } },
  { id: 'funnel', name: 'Funnel Display', faces: { regular: 'funnel', bold: 'funnelBold' } },
  { id: 'mattone', name: 'Mattone', faces: { regular: 'mattone', black: 'mattoneBlack' } },
  { id: 'zalandoWide', name: 'Zalando Sans Expanded', faces: { regular: 'zalandoWide', bold: 'zalandoWideBold' } },
  { id: 'gothicWide', name: 'Special Gothic Expanded', faces: { bold: 'gothicWide' } },
  { id: 'bartle', name: 'BBH Bartle', faces: { black: 'bartle' } },
  { id: 'bebas', name: 'Bebas Neue', faces: { bold: 'bebas' } },
  { id: 'instrumentSerif', name: 'Instrument Serif', faces: { regular: 'instrumentSerif' } },
  { id: 'newsreader', name: 'Newsreader', faces: { medium: 'newsreader' } },
  { id: 'youngSerif', name: 'Young Serif', faces: { regular: 'youngSerif' } },
  { id: 'gupter', name: 'Gupter', faces: { regular: 'gupter', bold: 'gupterBold' } },
  { id: 'specialElite', name: 'Special Elite', faces: { regular: 'specialElite' } },
  { id: 'libertinusMono', name: 'Libertinus Mono', faces: { regular: 'libertinusMono' } },
  { id: 'plexMono', name: 'IBM Plex Mono', faces: { regular: 'plexMono', medium: 'plexMonoMedium' } },
  { id: 'spaceMono', name: 'Space Mono', faces: { regular: 'spaceMono', bold: 'spaceMonoBold' } },
]

export const weightsOf = ({ faces }: Family) => WEIGHTS.filter((weight) => faces[weight])

export function familyOf(face: FaceName): { family: Family; weight: Weight } {
  for (const family of FAMILIES) {
    const weight = weightsOf(family).find((item) => family.faces[item] === face)
    if (weight) return { family, weight }
  }
  return { family: FAMILIES[0], weight: 'regular' }
}

/** The family's face nearest in weight; the lighter of two as near. */
export function faceIn(family: Family, weight: Weight): FaceName {
  const from = WEIGHTS.indexOf(weight)
  const far = (item: Weight) => Math.abs(WEIGHTS.indexOf(item) - from)
  return family.faces[weightsOf(family).reduce((nearest, item) => (far(item) < far(nearest) ? item : nearest))]!
}
