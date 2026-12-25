import type { ToolDefinition } from './types'

/**
 * The tools in order: a number and the parameter swing its preview loop plays. Order is shipping order, so numbers never change when tools are added.
 */
export interface ToolCatalogEntry {
  toolId: string
  number: number
  /** Preview loop: swing this range parameter to `to` and back. Absent = a still. */
  preview?: { parameterId: string; to: number }
  /** What the tool starts from, on its tile and on a new page: one of its presets with these photos and words. Absent = its first preset. */
  start?: { preset: string; inputs: Record<string, string> }
}

export const TOOL_CATALOG: ToolCatalogEntry[] = [
  { toolId: 'glyph-fill', number: 1, preview: { parameterId: 'glyph.detail', to: 16 } },
  { toolId: 'subject-mask', number: 2, start: { preset: 'cutout', inputs: { subject: 'sample:tulip' } } },
  { toolId: 'image-stretch', number: 3, preview: { parameterId: 'stretch.reach', to: 0.1 }, start: { preset: 'chair', inputs: { subject: 'sample:horse' } } },
  { toolId: 'photo-glyph', number: 4, preview: { parameterId: 'photo.detail', to: 16 }, start: { preset: 'lamp-tone', inputs: { subject: 'sample:long-coat', fill: '等' } } },
  { toolId: 'photo-slice', number: 5, preview: { parameterId: 'slice.shift', to: 0 }, start: { preset: 'chair-echo', inputs: { subject: 'sample:runner' } } },
  { toolId: 'contour', number: 6, preview: { parameterId: 'contour.relief', to: 0.9 }, start: { preset: 'pendant-bands', inputs: { subject: 'sample:tulip', peaks: '' } } },
  { toolId: 'sign-wall', number: 7, preview: { parameterId: 'sign.skew', to: 0.1 }, start: { preset: 'chair-front', inputs: { subject: 'sample:phone-off' } } },
  { toolId: 'region-pattern', number: 8, preview: { parameterId: 'region.flow', to: 1 }, start: { preset: 'side-table-pixel', inputs: { subject: 'sample:horse' } } },
  { toolId: 'micrographics', number: 9, preview: { parameterId: 'micro.boot', to: 0 }, start: { preset: 'lamp-label', inputs: { subject: 'sample:tulip' } } },
  { toolId: 'photo-print', number: 10, preview: { parameterId: 'print.tone', to: -0.6 } },
  { toolId: 'tape', number: 11, preview: { parameterId: 'tape.length', to: 6 } },
  { toolId: 'sticker', number: 12, preview: { parameterId: 'sticker.peel', to: 0 } },
  { toolId: 'overlay-sheet', number: 13, preview: { parameterId: 'sheet.cover', to: 0.3 } },
  { toolId: 'object', number: 14 },
  { toolId: 'type-rings', number: 15, preview: { parameterId: 'rings.push', to: 2 } },
  { toolId: 'type-cone', number: 16, preview: { parameterId: 'cone.turn', to: 1 } },
  { toolId: 'type-flake', number: 17, preview: { parameterId: 'flake.turn', to: 3 } },
  { toolId: 'cut-card', number: 18, preview: { parameterId: 'card.clear', to: 0 } },
  { toolId: 'data-chart', number: 19, preview: { parameterId: 'chart.grow', to: 0 } },
  { toolId: 'ribbed-glass', number: 20, preview: { parameterId: 'glass.bend', to: 0.1 } },
  { toolId: 'photo-tiles', number: 21, preview: { parameterId: 'tiles.change', to: 0 } },
  { toolId: 'construction', number: 22, preview: { parameterId: 'lines.reach', to: 0 } },
  { toolId: 'pattern-ground', number: 23, preview: { parameterId: 'pattern.shift', to: 1 } },
  { toolId: 'drawing', number: 24 },
  { toolId: 'merged-outline', number: 25, preview: { parameterId: 'merge.push', to: 1 } },
  { toolId: 'lettering', number: 26, preview: { parameterId: 'lettering.lean', to: 0.3 } },
  { toolId: 'type-void', number: 27, preview: { parameterId: 'void.orbit', to: 1 } },
]

export function catalogEntry(toolId: string) {
  return TOOL_CATALOG.find((entry) => entry.toolId === toolId)
}

/** The preset a tool starts from, and what is put in it instead of the preset's own photo and words. */
export function startOf(tool: ToolDefinition) {
  const start = catalogEntry(tool.id)?.start
  return { preset: tool.presets.find(({ id }) => id === start?.preset) ?? tool.presets[0], inputs: start?.inputs }
}
