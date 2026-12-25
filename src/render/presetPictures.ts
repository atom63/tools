import { uncaptioned } from '../tools/annotation'
import { buildToolRequest, defaultToolParameters } from '../tools/request'
import type { ToolDefinition, ToolPreset } from '../tools/types'
import { renderOutput } from './outputs'
import { previewCanvas } from './previewCanvas'
import { rasterise } from './rasterise'

/** The thumbnail's own width in px: twice what it shows at. */
const SHOWN = 200
/** A card's height by its width, as in tool-studio.css. */
const CARD = 5 / 4

const pictures = new Map<string, string>()

const pictureKey = (tool: ToolDefinition, preset: ToolPreset) => `${tool.id}/${preset.id}`

/** A preset's thumbnail that is already drawn. */
export const shownPresetPicture = (tool: ToolDefinition, preset: ToolPreset) => pictures.get(pictureKey(tool, preset))

/** Draws a preset with its own inputs at the first seed, behind everything else the workers do; kept for the visit. */
export async function presetPicture(tool: ToolDefinition, preset: ToolPreset, signal: AbortSignal): Promise<string> {
  const key = pictureKey(tool, preset)
  // A piece is small and whole, so it is drawn at the card's own shape and never cut by it.
  const canvas = previewCanvas(tool, tool.piece ? CARD : undefined)
  const parameters = { ...defaultToolParameters(tool), ...preset.parameters }
  const { svg } = await renderOutput(tool.id, buildToolRequest(tool, { seed: 1, inputs: uncaptioned(tool, preset.inputs), parameters, canvas }), { lane: 2, signal })
  const drawn = await rasterise(svg, SHOWN, Math.round((SHOWN * canvas.height) / canvas.width))
  const href = drawn.toDataURL('image/webp', 0.85)
  pictures.set(key, href)
  return href
}
