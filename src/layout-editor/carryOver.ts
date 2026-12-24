import type { ImportedSidecar } from '../config/sidecar'
import { innerRange, innerTarget, setTimeline } from '../page/motion'
import type { AxisPage } from '../page/types'
import { writeSeparation } from '../separation/settings'
import { SEED_TRACK, type Track } from '../tools/timeline'
import type { ToolDefinition } from '../tools/types'

/** What a tool's file holds beside its picture. */
export type Carried = Pick<ImportedSidecar, 'tool' | 'separation'> & { timeline: ImportedSidecar['version']['timeline'] }

/** A tool's track as one inside its picture on a page; undefined for what a page cannot key: the camera, a choice, a switch. */
function innerTrack(id: string, tool: ToolDefinition, track: Track): Track | undefined {
  const inner = track.target === SEED_TRACK ? { id } : { id, parameter: track.target }
  const range = innerRange(inner, tool)
  if (!range) return undefined
  const fit = (value: number) => Math.min(range[1], Math.max(range[0], inner.parameter === undefined ? Math.round(value) : value))
  return { ...track, target: innerTarget(inner), keys: track.keys.map((key) => ({ ...key, value: fit(Number(key.value)) })) }
}

/** The page of a tool's file with the file's animation, on the picture `id`, and its spot separation. */
export function carryOver(page: AxisPage, id: string, { tool, timeline, separation }: Carried): AxisPage {
  const tracks = timeline.tracks.flatMap((track) => innerTrack(id, tool, track) ?? [])
  const moving = tracks.length ? setTimeline(page, { ...timeline, tracks }) : page
  return separation ? { ...moving, output: { ...moving.output, separation: writeSeparation(separation) } } : moving
}

/** Whether something moves in the file that a page cannot move. */
export const leavesMotion = ({ tool, timeline }: Pick<Carried, 'tool' | 'timeline'>) => timeline.tracks.some((track) => !track.muted && !innerTrack('picture', tool, track))
