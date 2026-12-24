import type { PlateRole } from '../separation/separate'
import type { Verdict } from './verdict'

/*
 * The page's side of the local workspace (`npm run studio -- <folder>`): the dev server's
 * `/__axis/` API, see `cli/workspace.ts`. On the public site `workspaceEnabled` is false and none
 * of this runs.
 */

export const workspaceEnabled: boolean = import.meta.env.AXIS_WORKSPACE

export interface WorkspaceEntry {
  /** POSIX path relative to the folder. */
  path: string
  mtime: number
  tool?: string
  /** It is a page (axis/2). */
  page?: true
  /** What was said of this version. */
  verdict?: Verdict
  error?: string
}

export interface WorkspaceChange {
  path: string
  kind: 'change' | 'add' | 'unlink'
}

// Folded away when the flag is false, so the public build carries no trace of the API.
const API = workspaceEnabled ? '/__axis' : ''
const at = (route: string, path: string, extra = '') => `${API}/${route}?path=${encodeURIComponent(path)}${extra}`

async function ok(response: Response) {
  if (!response.ok) throw new Error((await response.text()) || `${response.status} ${response.statusText}`)
  return response
}

export async function listConfigs(): Promise<{ root: string; configs: WorkspaceEntry[] }> {
  return (await ok(await fetch(`${API}/list`))).json() as Promise<{ root: string; configs: WorkspaceEntry[] }>
}

/** A configuration's text and the modified time it was read at (pass it back as `base` when writing). */
export async function readConfig(path: string): Promise<{ text: string; mtime: string }> {
  const response = await ok(await fetch(at('config', path), { cache: 'no-store' }))
  return { text: await response.text(), mtime: response.headers.get('x-axis-mtime') ?? '' }
}

/** The file moved on (or was deleted) since `base`: the write was refused and the disk wins. */
export class WorkspaceConflict extends Error {}

/** Writes a configuration that was read or written at `base`; a newer file on disk refuses it with `WorkspaceConflict`. */
export async function writeConfig(path: string, text: string, base: string, options: { keepalive?: boolean } = {}): Promise<{ mtime: string }> {
  // A browser refuses a `keepalive` request over 64 KB outright; a plain one may still get out.
  const keepalive = options.keepalive && new Blob([text]).size < 60_000
  const response = await fetch(at('config', path, `&base=${encodeURIComponent(base)}`), { method: 'PUT', body: text, keepalive })
  if (response.status === 409) throw new WorkspaceConflict(await response.text())
  const { mtime } = (await (await ok(response)).json()) as { mtime: number }
  return { mtime: String(mtime) }
}

/** Stores what was said of the version of a file written at `base`, or takes it back. */
export async function writeVerdict(path: string, base: number, verdict?: Verdict) {
  await ok(await fetch(at('verdict', path, `&base=${base}`), { method: 'PUT', body: JSON.stringify(verdict ?? null) }))
}

/** A photo in the folder, as a File the render pool can decode. */
export async function readFile(path: string): Promise<File> {
  const response = await ok(await fetch(at('file', path), { cache: 'no-store' }))
  return new File([await response.blob()], path.split('/').pop() ?? path, { type: response.headers.get('content-type') ?? '' })
}

/** Stores a photo in the folder; answers the name it got (the same one when those bytes are already there). */
export async function writeFile(path: string, bytes: Blob): Promise<{ path: string }> {
  return (await ok(await fetch(at('file', path), { method: 'PUT', body: bytes }))).json() as Promise<{ path: string }>
}

/** Writes an export to `out/` beside the configuration, named after it. */
export async function writeOut(configPath: string, ext: 'png' | 'svg' | 'mp4' | 'webm' | `plate-${PlateRole}.png`, bytes: Blob): Promise<{ path: string }> {
  return (await ok(await fetch(at('out', configPath, `&ext=${ext}`), { method: 'PUT', body: bytes }))).json() as Promise<{ path: string }>
}

const listeners = new Set<(change: WorkspaceChange) => void>()
let source: EventSource | undefined

/** Calls `listener` for every configuration or photo that changes in the folder; returns the unsubscribe. */
export function onWorkspaceChange(listener: (change: WorkspaceChange) => void): () => void {
  listeners.add(listener)
  if (!source) {
    source = new EventSource(`${API}/events`)
    source.onmessage = (message: MessageEvent<string>) => {
      const change = JSON.parse(message.data) as WorkspaceChange
      for (const each of listeners) each(change)
    }
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      source?.close()
      source = undefined
    }
  }
}

/** The folder path `file` names, relative to the configuration at `configPath`. */
export function besideConfig(configPath: string, file: string): string {
  const parts = configPath.split('/').slice(0, -1)
  for (const part of file.split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return parts.join('/')
}

/** `target` relative to the folder of the configuration at `configPath` (the inverse of `besideConfig`). */
export function relativeTo(configPath: string, target: string): string {
  const from = configPath.split('/').slice(0, -1)
  const to = target.split('/')
  let shared = 0
  while (shared < from.length && shared < to.length - 1 && from[shared] === to[shared]) shared += 1
  return [...from.slice(shared).map(() => '..'), ...to.slice(shared)].join('/')
}

/** A configuration's file name without `.axis.json`. */
export function configName(path: string): string {
  return (path.split('/').pop() ?? path).replace(/\.axis\.json$/, '')
}
