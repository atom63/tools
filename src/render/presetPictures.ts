import { makeToolCanvas } from '../tools/canvas'
import { buildToolRequest, defaultToolParameters } from '../tools/request'
import type { ToolDefinition, ToolPreset } from '../tools/types'
import { rasterise } from './rasterise'
import { renderOutput } from './outputs'

/** The canvas a preset is drawn on for its thumbnail: small enough to draw fast, large enough to keep the tool's proportions. */
const DRAWN = 480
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
  const full = tool.canvas ?? { width: 1600, height: 1600, marginRatio: 0.08 }
  // A piece is small and whole, so it is drawn at the card's own shape and never cut by it.
  const ratio = tool.piece ? CARD : full.height / full.width
  const canvas = makeToolCanvas(DRAWN, Math.round(DRAWN * ratio), full.marginRatio ?? 0.08)
  const parameters = { ...defaultToolParameters(tool), ...preset.parameters }
  const { svg } = await renderOutput(tool.id, buildToolRequest(tool, { seed: 1, inputs: preset.inputs, parameters, canvas }), { lane: 2, signal })
  const drawn = await rasterise(svg, SHOWN, Math.round(SHOWN * ratio))
  const href = drawn.toDataURL('image/webp', 0.85)
  pictures.set(key, href)
  return href
}
