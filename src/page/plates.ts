import type { SeparationOptions } from '../separation/separate'
import { paperColour } from '../separation/settings'
import type { ResolvedPage } from './types'

/** One seed for every page: its misregistration and grain are the same in the editor, a still and each frame of a film. */
const SEED = 1

/** How overprinted ink mixes: it takes light away, unless the page is printed in ink paler than its ground, which adds light. */
export function inkMix({ ink, background }: { ink: string; background: string }): 'multiply' | 'screen' {
  const light = (hex: string) => 0.3 * parseInt(hex.slice(1, 3), 16) + 0.59 * parseInt(hex.slice(3, 5), 16) + 0.11 * parseInt(hex.slice(5, 7), 16)
  return light(ink) > light(background) ? 'screen' : 'multiply'
}

/**
 * How the page is split into one plate for each colour of its palette, at `scale` raster px per canvas px; null when
 * separation is off. The plates are of the page as it is drawn, flat and without its effects and its paper; those go
 * over the overprint preview.
 */
export function pageSeparation({ palette, elements, output: { separation } }: Pick<ResolvedPage, 'palette' | 'elements' | 'output'>, scale: number): SeparationOptions | null {
  if (!separation) return null
  const over = elements.some((element) => element.overprint) ? inkMix(palette.roles) : undefined
  return { palette: palette.roles, settings: separation, seed: SEED, scale, ...(over ? { over } : {}) }
}

/** The colour the bare sheet has: the palette's ground, or the paper the plates are printed on. */
export const sheetColour = ({ palette, output: { separation } }: Pick<ResolvedPage, 'palette' | 'output'>) => (separation ? paperColour(separation.paper, palette.roles) : palette.roles.background)
