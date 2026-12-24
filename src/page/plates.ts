import type { SeparationOptions } from '../separation/separate'
import { paperColour } from '../separation/settings'
import type { ResolvedPage } from './types'

/** One seed for every page: its misregistration and grain are the same in the editor, a still and each frame of a film. */
const SEED = 1

/**
 * How the page is split into one plate for each colour of its palette, at `scale` raster px per canvas px; null when
 * separation is off. The plates are of the page as it is drawn, flat and without its effects and its paper; those go
 * over the overprint preview.
 */
export function pageSeparation({ palette, output: { separation } }: Pick<ResolvedPage, 'palette' | 'output'>, scale: number): SeparationOptions | null {
  return separation ? { palette: palette.roles, settings: separation, seed: SEED, scale } : null
}

/** The colour the bare sheet has: the palette's ground, or the paper the plates are printed on. */
export const sheetColour = ({ palette, output: { separation } }: Pick<ResolvedPage, 'palette' | 'output'>) => (separation ? paperColour(separation.paper, palette.roles) : palette.roles.background)
