import { pageGrid } from '../page/grid'
import type { AxisPage, PageGridSettings } from '../page/types'
import type { RatioId } from '../tools/ratios'
import { refitFrames } from './document'

/** The page on another canvas or grid; as it was when the margins and gutters leave no room for the cells. */
export function regrid(canvas: RatioId, settings: PageGridSettings | undefined) {
  return (page: AxisPage): AxisPage => {
    const grid = pageGrid(canvas, settings)
    return grid ? refitFrames({ ...page, canvas, grid: settings }, grid) : page
  }
}
