import type { ResolvedConfig } from '../src/config/types'
import { separate, type PlateRole, type SeparationOptions } from '../src/separation/separate'
import { buildToolRequest } from '../src/tools/request'
import { evaluateTimeline } from '../src/tools/timeline'
import type { EffectPass } from '../src/effects/shader'
import type { PageBack, RenderSession } from './browser'

/**
 * Separation options for the picture at loop position `t`, at `scale` raster px per canvas px; null when
 * separation is off. The palette is the one at `t` (it may be animated); the seed is the configuration's own.
 */
export function separationOptions(resolved: ResolvedConfig, scale: number, t = resolved.t): SeparationOptions | null {
  const settings = resolved.output.separation
  if (!settings) return null
  const { parameters } = evaluateTimeline(resolved.tool, resolved.timeline, { seed: resolved.seed, parameters: resolved.parameters }, t)
  // The configuration's own seed: a loop's misregistration and grain stay put in every frame.
  const { palette } = buildToolRequest(resolved.tool, { seed: resolved.seed, parameters })
  return { palette, settings, seed: resolved.seed, scale }
}

/** The overprint preview and one plate per used role, as PNG bytes, drawn at `width × height`. */
export async function separatedPngs(
  svg: string,
  width: number,
  height: number,
  options: SeparationOptions,
  session: Pick<RenderSession, 'pixels' | 'encodePng'>,
  withPlates = true,
): Promise<{ preview: Uint8Array; plates: [PlateRole, Uint8Array][] }> {
  const { plates, preview } = separate(await session.pixels(svg, width, height), options)
  // One at a time: the session's page holds one raster while it encodes.
  const pngs: [PlateRole, Uint8Array][] = []
  if (withPlates) for (const { role, raster } of plates) pngs.push([role, await session.encodePng(raster)])
  return { preview: await session.encodePng(preview), plates: pngs }
}

/** A page as its plates print it, under its effects, as PNG bytes; with the plates when they are asked for. */
export async function printedPage(svg: string, width: number, height: number, options: SeparationOptions, session: RenderSession, effects: EffectPass | undefined, back: PageBack | undefined, withPlates = true) {
  const { preview, plates } = await separatedPngs(svg, width, height, options, session, withPlates)
  if (!effects) return { png: preview, plates }
  const held = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><image href="data:image/png;base64,${Buffer.from(preview).toString('base64')}" width="${width}" height="${height}" /></svg>`
  return { png: await session.rasterize(held, width, height, effects, back), plates }
}
