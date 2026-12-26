import { createHash } from 'node:crypto'
import { watch, type FSWatcher } from 'node:fs'
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path'
import type { Plugin } from 'vite'
import { readVerdict, type StoredVerdict, type Verdict } from '../src/workspace/verdict'

/*
 * The local workspace: a folder of `*.axis.json` configurations served to the studio by the dev
 * server, under `/__axis/`. `npm run studio -- <folder>` adds this plugin; the production build
 * never does. Every path is relative to the folder and refused when it leaves it.
 */

export interface WorkspaceEntry {
  /** POSIX path relative to the folder. */
  path: string
  mtime: number
  /** The configuration's tool, when the file reads as axis/1. */
  tool?: string
  /** It is a page (axis/2). */
  page?: true
  /** What was said of this version; a verdict on one an agent has replaced since does not count. */
  verdict?: Verdict
  /** Why the file cannot be read as a configuration. */
  error?: string
}

const CONFIG_SUFFIX = '.axis.json'
/** Beside a configuration: the last version of it that the studio did not write. */
export const ORIGINALS = '.axis'
const IMAGE_TYPES: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif' }
// webm: the loop export's fallback where the browser cannot encode MP4.
const OUT_TYPES = new Set(['png', 'svg', 'mp4', 'webm', 'plate-ink.png', 'plate-accent.png', 'plate-secondary.png'])

export class Refused extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const toPosix = (path: string) => path.split(sep).join('/')

/** Skipped while listing and watching: exports, dependencies and hidden folders. */
function skipped(path: string) {
  return path.split('/').some((part, index, parts) => part.startsWith('.') || part === 'node_modules' || (part === 'out' && index < parts.length - 1))
}

function inside(root: string, path: string | null) {
  if (!path) throw new Refused(400, 'path is required')
  const absolute = resolve(root, path)
  const rel = relative(root, absolute)
  if (!rel || rel.startsWith('..') || resolve(root, rel) !== absolute) throw new Refused(403, `${path} is outside the workspace`)
  return { absolute, rel: toPosix(rel) }
}

export function configPath(root: string, path: string | null) {
  const target = inside(root, path)
  if (!target.rel.endsWith(CONFIG_SUFFIX) || skipped(target.rel)) throw new Refused(403, `${path} is not a configuration`)
  return target
}

function imagePath(root: string, path: string | null) {
  const target = inside(root, path)
  const type = IMAGE_TYPES[extname(target.rel).toLowerCase()]
  if (!type || skipped(target.rel)) throw new Refused(403, `${path} is not an image`)
  return { ...target, type }
}

function describe(text: string): Pick<WorkspaceEntry, 'tool' | 'page' | 'error'> {
  try {
    const raw = JSON.parse(text) as unknown
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { error: 'not a JSON object' }
    const { format, tool } = raw as Record<string, unknown>
    if (format === 'axis/2') return Array.isArray((raw as { elements?: unknown }).elements) ? { page: true } : { error: 'elements: needs a list of elements' }
    if (format !== 'axis/1') return { error: `format must be "axis/1" or "axis/2", got ${JSON.stringify(format)}` }
    if (typeof tool !== 'string' || !tool) return { error: 'tool is required' }
    return { tool }
  } catch (error) {
    return { error: `not valid JSON (${(error as Error).message})` }
  }
}

/** The configurations under a folder, as paths in it: what the studio lists. */
export const configNames = async (root: string) => (await readdir(root, { recursive: true })).map(toPosix).filter((name) => name.endsWith(CONFIG_SUFFIX) && !skipped(name))

async function list(root: string): Promise<WorkspaceEntry[]> {
  const names = await configNames(root)
  const entries = await Promise.all(
    names.map(async (path): Promise<WorkspaceEntry | undefined> => {
      // One unreadable entry (a dangling link, no permission, gone since readdir) is a tile with its error, not a failed list.
      try {
        const info = await stat(join(root, path))
        if (!info.isFile()) return undefined
        const text = await readFile(join(root, path), 'utf8')
        const said = await verdictOf(join(root, path), text)
        return { path, mtime: info.mtimeMs, ...describe(text), ...(said?.current ? { verdict: said.verdict } : {}) }
      } catch (error) {
        return { path, mtime: 0, error: (error as Error).message }
      }
    }),
  )
  return entries.filter((entry): entry is WorkspaceEntry => !!entry).sort((a, b) => b.mtime - a.mtime || a.path.localeCompare(b.path))
}

export function body(req: IncomingMessage): Promise<Buffer> {
  return new Promise((done, fail) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => done(Buffer.concat(chunks)))
    req.on('error', fail)
  })
}

/** Writes `bytes` whole or not at all: a reader (the page, an agent) never sees half a file. */
export async function writeWhole(absolute: string, bytes: string | Buffer) {
  await mkdir(dirname(absolute), { recursive: true })
  const temporary = join(dirname(absolute), `.${basename(absolute)}.${process.pid}.${Date.now()}.tmp`)
  await writeFile(temporary, bytes)
  await rename(temporary, absolute)
}

function json(res: ServerResponse, value: unknown) {
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(value))
}

/** A free name for new bytes at `rel`: the name itself when free or already holding these bytes, else `<stem>-2<ext>`, `-3`… */
async function freeName(root: string, rel: string, bytes: Buffer) {
  const ext = extname(rel)
  const stem = rel.slice(0, rel.length - ext.length)
  for (let n = 1; ; n += 1) {
    const candidate = n === 1 ? rel : `${stem}-${n}${ext}`
    const existing = await readFile(join(root, candidate)).catch(() => undefined)
    if (!existing || existing.equals(bytes)) return candidate
  }
}

const hash = (text: string) => createHash('sha256').update(text).digest('hex')

/**
 * Before the studio writes `text` over a configuration, keeps the version it found there in `.axis/` beside it,
 * unless the studio wrote that one itself: `.axis/<name>.axis.json` is then always the last version an agent
 * (or anyone else) made, untouched, and what a hand changed since is the difference to it.
 */
async function keepOriginal(absolute: string, text: string) {
  const before = await readFile(absolute, 'utf8').catch(() => undefined)
  const folder = join(dirname(absolute), ORIGINALS)
  const saved = join(folder, `${basename(absolute, CONFIG_SUFFIX)}.saved`)
  if (before !== undefined && hash(before) !== (await readFile(saved, 'utf8').catch(() => undefined))) await writeWhole(join(folder, basename(absolute)), before)
  // Written before the configuration: cut short between the two, the next save finds the same original again.
  await writeWhole(saved, hash(text))
}

const besideFile = (absolute: string, ending: string) => join(dirname(absolute), ORIGINALS, `${basename(absolute, CONFIG_SUFFIX)}.${ending}`)

/** The version a file's text comes from, as the SHA-256 of it: the text itself, or the one a hand has changed since. */
async function madeFrom(absolute: string, text: string): Promise<string> {
  const now = hash(text)
  if ((await readFile(besideFile(absolute, 'saved'), 'utf8').catch(() => undefined)) !== now) return now
  return readFile(besideFile(absolute, 'axis.json'), 'utf8').then(hash, () => now)
}

/** What was said of a file whose text is `text`; not `current` once an agent wrote another version, but still after a change by hand. */
export async function verdictOf(absolute: string, text: string): Promise<{ verdict: Verdict; current: boolean } | undefined> {
  const stored = await readFile(besideFile(absolute, 'verdict.json'), 'utf8').then((raw) => JSON.parse(raw) as StoredVerdict).catch(() => undefined)
  const verdict = readVerdict(stored)
  return verdict && { verdict, current: stored!.of === (await madeFrom(absolute, text)) }
}

type Listener = (event: { path: string; kind: 'change' | 'add' | 'unlink' }) => void

/**
 * Calls `onPath` with the folder-relative path of every entry that changes under `root`.
 * macOS and Windows watch the tree natively. On Linux, Node's recursive watch follows each
 * file's inode, so a file replaced by a rename (how this server writes) is never seen again:
 * watch every folder instead, which reports its entries by name.
 */
function watchTree(root: string, onPath: (path: string) => void): { close: () => void } {
  if (process.platform !== 'linux') {
    const tree = watch(root, { recursive: true }, (_event, name) => name && onPath(toPosix(name.toString())))
    return { close: () => tree.close() }
  }
  const folders = new Map<string, FSWatcher>()
  const add = (folder: string) => {
    if (folders.has(folder) || (folder && skipped(folder))) return
    try {
      folders.set(
        folder,
        watch(join(root, folder), (_event, name) => {
          if (!name) return
          const path = folder ? `${folder}/${name.toString()}` : name.toString()
          onPath(path)
          // A new folder is watched as it appears; a removed one closes on its own.
          void stat(join(root, path)).then(
            (info) => info.isDirectory() && add(path),
            () => {
              folders.get(path)?.close()
              folders.delete(path)
            },
          )
        }),
      )
    } catch {
      // Gone before it could be watched.
    }
  }
  add('')
  void readdir(root, { recursive: true, withFileTypes: true }).then((entries) => {
    for (const entry of entries) if (entry.isDirectory()) add(toPosix(relative(root, join(entry.parentPath, entry.name))))
  })
  return {
    close: () => {
      for (const folder of folders.values()) folder.close()
      folders.clear()
    },
  }
}

/** How often the folder is swept for changes the native watch did not report. */
const SWEEP_MS = 600

/**
 * One watch per folder tree, shared by every open event stream. The native watch reports changes
 * at once, but it can drop or hold events (macOS FSEvents on an external volume or a busy
 * machine), so a sweep of the folder's modified times every `SWEEP_MS` catches what it missed.
 * Each path's state (modified time and size) is kept, so a change reported by both, or a save
 * reported as several events, reaches the listeners once.
 */
function watcher(root: string) {
  const listeners = new Set<Listener>()
  /** State of every relevant file the listeners know about: `mtimeMs:size`. */
  const seen = new Map<string, string>()
  const pending = new Map<string, NodeJS.Timeout>()
  let fsWatcher: { close: () => void } | undefined
  let sweeper: NodeJS.Timeout | undefined
  let sweeping = false
  const relevant = (path: string) => !skipped(path) && (path.endsWith(CONFIG_SUFFIX) || !!IMAGE_TYPES[extname(path).toLowerCase()])
  const state = (info: { mtimeMs: number; size: number }) => `${info.mtimeMs}:${info.size}`
  const report = (path: string) => {
    clearTimeout(pending.get(path))
    // Editors and the OS report one save as several events: the last one, 50 ms later, says what happened.
    pending.set(
      path,
      setTimeout(() => {
        pending.delete(path)
        void stat(join(root, path)).then(
          (info) => {
            const before = seen.get(path)
            const now = state(info)
            if (before === now) return
            seen.set(path, now)
            const kind = before === undefined ? 'add' : 'change'
            for (const listener of listeners) listener({ path, kind })
          },
          () => {
            if (!seen.delete(path)) return
            for (const listener of listeners) listener({ path, kind: 'unlink' })
          },
        )
      }, 50),
    )
  }
  /** Every relevant file under the folder with its state. */
  const scan = async () => {
    const found = new Map<string, string>()
    for (const name of (await readdir(root, { recursive: true })).map(toPosix)) {
      if (!relevant(name)) continue
      const info = await stat(join(root, name)).catch(() => undefined)
      if (info?.isFile()) found.set(name, state(info))
    }
    return found
  }
  const sweep = async () => {
    if (sweeping) return
    sweeping = true
    try {
      const found = await scan()
      for (const [path, now] of found) if (seen.get(path) !== now) report(path)
      for (const path of seen.keys()) if (!found.has(path)) report(path)
    } catch {
      // The folder is briefly unreadable (being moved or remounted): the next sweep tries again.
    } finally {
      sweeping = false
    }
  }
  return {
    /**
     * A configuration the server just read: it is on disk, so a deletion that follows is news even when the
     * watch has not reported the file yet (a native watch coalesces a create and a delete into one event, and
     * the sweep never sees a file that comes and goes between two sweeps).
     */
    read(path: string, info: { mtimeMs: number; size: number }) {
      if (!fsWatcher || seen.has(path)) return
      seen.set(path, state(info))
      for (const listener of listeners) listener({ path, kind: 'add' })
    },
    async subscribe(listener: Listener) {
      listeners.add(listener)
      if (!fsWatcher) {
        for (const [path, now] of await scan()) seen.set(path, now)
        fsWatcher = process.env.AXIS_WATCH === 'sweep' ? { close: () => undefined } : watchTree(root, (path) => relevant(path) && report(path))
        sweeper = setInterval(() => void sweep(), SWEEP_MS)
      }
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0) {
          fsWatcher?.close()
          fsWatcher = undefined
          clearInterval(sweeper)
          sweeper = undefined
          seen.clear()
        }
      }
    },
  }
}

/** The `/__axis/` middleware for the folder at `root`; other requests go to `next`. */
export function workspaceHandler(root: string): (req: IncomingMessage, res: ServerResponse, next: () => void) => void {
  const folder = resolve(root)
  const changes = watcher(folder)
  const handle = async (req: IncomingMessage, res: ServerResponse, route: string, params: URLSearchParams) => {
    const path = params.get('path')
    if (route === 'list' && req.method === 'GET') return json(res, { root: basename(folder), configs: await list(folder) })
    if (route === 'config' && req.method === 'GET') {
      const target = configPath(folder, path)
      const text = await readFile(target.absolute, 'utf8').catch(() => {
        throw new Refused(404, `${path} not found`)
      })
      const info = await stat(target.absolute)
      changes.read(target.rel, info)
      res.setHeader('content-type', 'application/json; charset=utf-8')
      // The time this text was read at: a write based on it is refused once the file has moved on.
      res.setHeader('x-axis-mtime', String(info.mtimeMs))
      return res.end(text)
    }
    if (route === 'config' && req.method === 'PUT') {
      const target = configPath(folder, path)
      const text = (await body(req)).toString('utf8')
      const described = describe(text)
      if (described.error) throw new Refused(400, described.error)
      // `base`: the modified time the writer last read or wrote. The disk wins over a write based on an older one, or on a file since deleted.
      const base = params.get('base')
      if (base !== null) {
        const now = await stat(target.absolute).then((info) => String(info.mtimeMs), () => undefined)
        if (now !== base) throw new Refused(409, now === undefined ? `${path} was deleted` : `${path} changed on disk`)
      }
      await keepOriginal(target.absolute, text)
      await writeWhole(target.absolute, text)
      return json(res, { mtime: (await stat(target.absolute)).mtimeMs })
    }
    if (route === 'verdict' && req.method === 'PUT') {
      const target = configPath(folder, path)
      const said = JSON.parse((await body(req)).toString('utf8')) as unknown
      const verdict = readVerdict(said)
      if (!verdict && said !== null) throw new Refused(400, 'not a verdict')
      const text = await readFile(target.absolute, 'utf8').catch(() => {
        throw new Refused(404, `${path} not found`)
      })
      // It is said of the version on the screen.
      if (String((await stat(target.absolute)).mtimeMs) !== params.get('base')) throw new Refused(409, `${path} changed on disk`)
      const stored = besideFile(target.absolute, 'verdict.json')
      if (!verdict) await rm(stored, { force: true })
      else await writeWhole(stored, `${JSON.stringify({ ...verdict, at: new Date().toISOString(), of: await madeFrom(target.absolute, text) } satisfies StoredVerdict, null, 2)}\n`)
      return json(res, {})
    }
    if (route === 'file' && req.method === 'GET') {
      const target = imagePath(folder, path)
      const bytes = await readFile(target.absolute).catch(() => {
        throw new Refused(404, `${path} not found`)
      })
      res.setHeader('content-type', target.type)
      return res.end(bytes)
    }
    if (route === 'file' && req.method === 'PUT') {
      const target = imagePath(folder, path)
      const bytes = await body(req)
      const rel = await freeName(folder, target.rel, bytes)
      await writeWhole(join(folder, rel), bytes)
      return json(res, { path: rel })
    }
    if (route === 'out' && req.method === 'PUT') {
      const config = configPath(folder, path)
      const ext = params.get('ext') ?? ''
      if (!OUT_TYPES.has(ext)) throw new Refused(403, `${ext} is not an export type`)
      const rel = toPosix(join(dirname(config.rel), 'out', `${basename(config.rel, CONFIG_SUFFIX)}.${ext}`))
      await writeWhole(join(folder, rel), await body(req))
      return json(res, { path: rel })
    }
    if (route === 'events' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
      res.write(': connected\n\n')
      const stop = await changes.subscribe((event) => res.write(`data: ${JSON.stringify(event)}\n\n`))
      req.on('close', stop)
      return
    }
    throw new Refused(404, `no ${req.method} /__axis/${route}`)
  }
  return (req, res, next) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (!url.pathname.startsWith('/__axis/')) return next()
    handle(req, res, url.pathname.slice('/__axis/'.length), url.searchParams).catch((error: unknown) => {
      res.statusCode = error instanceof Refused ? error.status : 500
      res.end(error instanceof Error ? error.message : String(error))
    })
  }
}

/** The dev-server plugin `npm run studio` adds: the API above, and the flag the page reads. */
export function axisWorkspace(root: string): Plugin {
  return {
    name: 'axis-workspace',
    config: () => ({ define: { 'import.meta.env.AXIS_WORKSPACE': 'true' } }),
    configureServer(server) {
      server.middlewares.use(workspaceHandler(root))
    },
  }
}
