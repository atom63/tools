import { exportConfig, readConfigFile } from '../config/sidecar'
import type { AxisConfig } from '../config/types'
import type { AxisPage } from '../page/types'
import { tools } from '../tools'
import { emptyTimeline } from '../tools/timeline'
import { leavesMotion, type Carried } from './carryOver'
import { readPage } from './storage'
import { laysType } from './typedConfig'

/** What a file holds: a page, a tool's configuration with type (a page once it is arranged), or one without. */
export type OpenedFile =
  | { kind: 'page'; page: AxisPage; name?: string }
  | { kind: 'typed'; arrange: () => Promise<AxisPage>; lostUpload: boolean; stilled: boolean }
  | { kind: 'config'; config: AxisConfig; carried?: Carried; lostUpload: boolean; stilled: boolean }

/** Reads a page file or a tool's configuration; undefined for anything else. */
export async function readOpenedFile(file: File): Promise<OpenedFile | undefined> {
  const text = await file.text()
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return undefined
  }
  const page = readPage(raw)
  if (page) {
    const name = file.name.replace(/(\.axis)?\.json$/i, '')
    return { kind: 'page', page, ...(name === 'page' ? {} : { name }) }
  }
  const typed = readConfigFile(text, tools)
  const carried = typed && { tool: typed.tool, timeline: typed.version.timeline, separation: typed.separation }
  const stilled = !!carried && leavesMotion(carried)
  if (typed && laysType(typed.version.parameters)) return { kind: 'typed', arrange: async () => (await import('./openTyped')).arrangeTyped(typed), lostUpload: typed.lostUpload, stilled }
  if (typeof raw === 'object' && raw !== null && (raw as { format?: unknown }).format === 'axis/1') return { kind: 'config', config: raw as AxisConfig, carried, lostUpload: !!typed?.lostUpload, stilled }
  // An export from before the axis/1 files.
  if (!typed) return undefined
  const { tool, version, ratio, lostUpload } = typed
  return { kind: 'config', config: exportConfig(tool, { ...version, t: 0, timeline: emptyTimeline(), ratio }, { output: {} }), carried, lostUpload, stilled }
}
