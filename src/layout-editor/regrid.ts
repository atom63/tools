import { pageGrid } from '../page/grid'
import type { AxisPage, Frame, PageGridSettings } from '../page/types'
import { tools } from '../tools'
import type { RatioId } from '../tools/ratios'
import { isGraphic, refitFrames } from './document'

/** The page on another canvas or grid; as it was when the margins and gutters leave no room for the cells. */
export function regrid(canvas: RatioId, settings: PageGridSettings | undefined) {
  return (page: AxisPage): AxisPage => {
    const grid = pageGrid(canvas, settings)
    if (!grid) return page
    const before = pageGrid(page.canvas ?? '4:5', page.grid)?.area
    const next = refitFrames({ ...page, canvas, grid: settings }, grid)
    if (!before) return next
    // A piece that lay on the page with one margin all round still does.
    const filled = (frame: Frame | undefined) => !!frame && 'x' in frame && (['x', 'y', 'w', 'h'] as const).every((side) => Math.abs(frame[side] - before[side]) < 1)
    const pieces = new Set(page.elements.filter((element) => isGraphic(element) && !!tools.find(({ id }) => id === element.tool)?.piece).map(({ id }) => id))
    const refit = <T extends { frame?: Frame }>(id: string, was: T | undefined, now: T): T => (pieces.has(id) && filled(was?.frame) ? { ...now, frame: { ...grid.area } } : now)
    return {
      ...next,
      elements: next.elements.map((element, at) => refit(element.id, page.elements[at], element)),
      ...(next.overrides ? { overrides: Object.fromEntries(Object.entries(next.overrides).map(([id, value]) => [id, refit(id, page.overrides?.[id], value)])) } : {}),
    }
  }
}
