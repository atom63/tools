import type { ImageRef } from '../config/types'
import { SHAPE_IDS, type ShapeId } from './shapeStyles'
import { TEXT_STYLES } from './textStyles'

/** What the library puts on a page: a tool's preset, maybe with a photo of its own, a shape, or text in one of the styles. */
export type LibraryItem = { kind: 'graphic'; tool: string; preset: string; inputs?: Record<string, ImageRef> } | { kind: 'shape'; shape: ShapeId } | { kind: 'text'; style: string }

const TYPE = 'application/x-axis-library'

export function carryItem(transfer: DataTransfer, item: LibraryItem) {
  transfer.setData(TYPE, JSON.stringify(item))
  transfer.effectAllowed = 'copy'
}

/** True while something from the library is dragged over: its content can only be read on the drop. */
export const carriesItem = (transfer: DataTransfer | null) => Array.from(transfer?.types ?? []).includes(TYPE)

/** What was dropped; undefined for anything this editor did not start. */
export function carriedItem(transfer: DataTransfer): LibraryItem | undefined {
  try {
    const item = JSON.parse(transfer.getData(TYPE)) as LibraryItem
    if (item.kind === 'shape') return SHAPE_IDS.includes(item.shape) ? item : undefined
    return item.kind === 'graphic' || TEXT_STYLES.some(({ id }) => id === item.style) ? item : undefined
  } catch {
    return undefined
  }
}
