import type { ParameterValue } from '../engine/parameterSchema'
import { cropKey } from '../tools/image/crop'
import { keptUploadKeys } from './keptUploads'
import { getToolImageInfo } from '../tools/image/store'
import { defaultToolInputs, defaultToolParameters } from '../tools/request'
import { CAMERA_TRACK, emptyTimeline, SEED_TRACK, type Timeline } from '../tools/timeline'
import type { ToolDefinition } from '../tools/types'

/** A tool's picture as a whole: everything the stage shows and plays (an opened configuration). */
export interface Version {
  inputs: Record<string, string>
  parameters: Record<string, ParameterValue>
  seed: number
  timeline: Timeline
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * A stored version made safe for the tool as it is now: unknown parameters and tracks dropped,
 * missing ones back at their defaults, and a photo this browser no longer holds (an upload it
 * did not keep) back to the tool's own sample, uncropped. A kept upload stays: it decodes again
 * after a reload (`keptUploads.ts`).
 */
export function sanitizeVersion(tool: ToolDefinition, raw: unknown): Version | undefined {
  if (!isRecord(raw)) return undefined
  const inputs: Record<string, string> = { ...defaultToolInputs(tool) }
  if (isRecord(raw.inputs)) {
    for (const [id, value] of Object.entries(raw.inputs)) if (typeof value === 'string') inputs[id] = value
  }
  const kept = keptUploadKeys()
  for (const input of tool.inputs) {
    if (input.kind !== 'image' || getToolImageInfo(inputs[input.id]) || kept.includes(inputs[input.id])) continue
    inputs[input.id] = input.defaultValue
    inputs[cropKey(input.id)] = ''
  }
  const parameters = defaultToolParameters(tool) as Record<string, ParameterValue>
  if (isRecord(raw.parameters)) {
    for (const [id, value] of Object.entries(raw.parameters)) {
      if (id in parameters && typeof value === typeof parameters[id]) parameters[id] = value as ParameterValue
    }
  }
  const seed = typeof raw.seed === 'number' && Number.isFinite(raw.seed) ? Math.max(1, Math.round(raw.seed)) : 1
  const targets = new Set([SEED_TRACK, CAMERA_TRACK, ...tool.parameters.map((parameter) => parameter.id)])
  const stored = raw.timeline
  const timeline: Timeline =
    isRecord(stored) && typeof stored.seconds === 'number' && stored.seconds > 0 && typeof stored.fps === 'number' && stored.fps > 0 && Array.isArray(stored.tracks)
      ? {
          seconds: stored.seconds,
          fps: stored.fps,
          tracks: stored.tracks.filter((track): track is Timeline['tracks'][number] => isRecord(track) && typeof track.target === 'string' && targets.has(track.target) && Array.isArray(track.keys)),
        }
      : emptyTimeline()
  return { inputs, parameters, seed, timeline }
}
