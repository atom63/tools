import type { ImageRef } from '../config/types'
import { plainPhoto, takePhotos } from '../layout-editor/photoFiles'
import { readPage } from '../layout-editor/storage'
import { uploadFile } from '../lib/keptUploads'
import { freePhotoName, mapPhotos, pagePhotos } from '../page/photos'
import { resolvePage } from '../page/resolve'
import type { AxisPage } from '../page/types'
import { tools } from '../tools'
import { besideConfig, onWorkspaceChange, readConfig, relativeTo, WorkspaceConflict, writeConfig, writeFile, writeOut } from './api'
import { decodePhoto, renderUpstream } from './load'

/*
 * A page (axis/2) of the workspace folder in the layout editor. On disk its photos are files beside it, in the
 * editor they are keys: a photo read from the folder keeps the name it had there when the page is written back.
 */

const SAVE_DELAY = 600
const OUT = /\.(plate-[a-z]+\.png|png|svg|mp4|webm)$/

/** A photo as the file names it, and the files it is drawn from. */
interface PhotoSource {
  ref: ImageRef
  deps: string[]
}

/** A page read from the folder, as the editor takes it. */
export interface ReadPageFile {
  page: AxisPage
  text: string
  mtime: string
  /** What the file calls each photo, by its key and the name the editor has for it. */
  sources: Map<string, PhotoSource>
  /** Photos it names that are not in the folder; the sample stands in. */
  missing: string[]
}

const asText = (page: unknown) => `${JSON.stringify(page, null, 2)}\n`
const sourceKey = (ref: { upload: string; file?: string }) => `${ref.upload}|${ref.file ?? ''}`

/** A photo of the folder, or another configuration's still, on stage. */
async function drawSource(path: string, ref: ImageRef, beside: string) {
  return 'from' in ref ? renderUpstream(beside, [path]) : { key: await decodePhoto(beside), deps: [beside] }
}

export async function readPageFile(path: string): Promise<ReadPageFile> {
  const { text, mtime } = await readConfig(path)
  return { ...(await readPageText(path, text)), mtime }
}

/** The page that `text` would be as the file at `path`. */
export async function readPageText(path: string, text: string): Promise<Omit<ReadPageFile, 'mtime'>> {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (error) {
    throw new Error(`not valid JSON (${(error as Error).message})`, { cause: error })
  }
  const read = readPage(raw)
  if (!read) throw new Error(resolvePage(raw, tools).issues.filter(({ level }) => level === 'error').map((issue) => `${issue.path || '(file)'}: ${issue.message}`).join('; '))
  const carried = await takePhotos(read)
  const sources = new Map<string, PhotoSource>()
  const named = new Map<ImageRef, ImageRef>()
  const missing = new Set<string>()
  for (const ref of pagePhotos(carried.page)) {
    if ('sample' in ref || ('upload' in ref && carried.photos.some(({ key }) => key === ref.upload))) continue
    const name = 'from' in ref ? ref.from : ref.file
    if (!name) {
      missing.add('upload' in ref ? ref.upload : '')
      continue
    }
    const beside = besideConfig(path, name)
    try {
      const { key, deps } = await drawSource(path, ref, beside)
      const inEditor = { upload: key, file: name }
      sources.set(sourceKey(inEditor), { ref, deps })
      named.set(ref, inEditor)
    } catch (error) {
      if ('from' in ref) throw error
      missing.add(beside)
    }
  }
  return { page: mapPhotos(carried.page, (ref) => named.get(ref) ?? ref), text, sources, missing: [...missing] }
}

export interface PageFileEvents {
  /** The file changed on disk: this is the page now. */
  onPage: (read: ReadPageFile) => void
  /** Only a photo in it did: `change` puts the new one in the page. */
  onPhotos: (change: (page: AxisPage) => AxisPage) => void
  onDeleted: () => void
  onOpenFailed: (error: Error) => void
  onSaveFailed: (error: Error) => void
  /** The studio wrote the file. */
  onSaved: (mtime: number) => void
}

/**
 * One page file while the editor has it open. It is written 600 ms after the last change, never by opening it;
 * the disk wins over a change still waiting, which the editor's undo brings back.
 */
export function openPageFile(path: string, first: ReadPageFile, events: PageFileEvents) {
  let disk = first
  /** The text last read or handed to a save: the file with this text is no news. */
  let known = first.text
  /** The page last read or handed to a save. */
  let last: AxisPage | undefined = first.page
  let state: 'open' | 'reloading' | 'deleted' | 'closed' = 'open'
  /** Counts what the disk did: a save or a reload begun before it is dropped. */
  let turn = 0
  let waiting: AxisPage | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  /** Saves run one after another, each based on the time the one before it wrote. */
  let writing: Promise<void> = Promise.resolve()
  const sources = new Map(first.sources)
  // `state` changes while something is awaited, which the compiler does not see.
  const is = (name: typeof state) => state === name

  /** The page with the photos named as files; one that is new here is stored beside it. */
  async function toFile(page: AxisPage): Promise<AxisPage> {
    const files = new Map<string, ImageRef>()
    for (const [name, { ref }] of sources) if ('file' in ref) files.set(name.slice(0, name.indexOf('|')), ref)
    for (const ref of pagePhotos(page)) {
      if (!('upload' in ref) || sources.has(sourceKey(ref)) || files.has(ref.upload)) continue
      const kept = await uploadFile(ref.upload)
      if (!kept) continue
      const bytes = await plainPhoto(kept)
      const stored = await writeFile(besideConfig(path, freePhotoName(ref.file ?? '', bytes.type, () => false)), bytes)
      const file = { file: relativeTo(path, stored.path) }
      files.set(ref.upload, file)
      sources.set(sourceKey(ref), { ref: file, deps: [stored.path] })
    }
    return mapPhotos(page, (ref) => ('upload' in ref ? (sources.get(sourceKey(ref))?.ref ?? files.get(ref.upload) ?? ref) : ref))
  }

  function write(page: AxisPage, options: { keepalive?: boolean } = {}) {
    clearTimeout(timer)
    waiting = undefined
    last = page
    const mine = turn
    writing = writing.then(async () => {
      if (mine !== turn) return
      const before = known
      try {
        const text = asText(await toFile(page))
        // A photo that became another one under the same name leaves the file as it is.
        if (mine !== turn || text === asText(JSON.parse(known))) return
        known = text
        const { mtime } = await writeConfig(path, text, disk.mtime, options)
        disk = { ...disk, text, mtime }
        events.onSaved(Number(mtime))
      } catch (error) {
        if (mine !== turn) return
        known = before
        last = undefined
        if (error instanceof WorkspaceConflict) void look(page)
        else events.onSaveFailed(error instanceof Error ? error : new Error(String(error)))
      }
    })
  }

  /** The disk did something: what was waiting to be saved was made to an older version. */
  function diskMoved(next: typeof state) {
    clearTimeout(timer)
    waiting = undefined
    state = next
    turn += 1
    return turn
  }

  async function reload() {
    const mine = diskMoved('reloading')
    try {
      const read = await readPageFile(path)
      if (mine !== turn) return
      disk = read
      known = read.text
      last = read.page
      // A photo of the page before this one may not be that file any more: undone, it is stored again.
      for (const [name, { ref }] of sources) if ('file' in ref) sources.delete(name)
      for (const [name, source] of read.sources) sources.set(name, source)
      state = 'open'
      events.onPage(read)
    } catch (error) {
      if (mine !== turn) return
      state = 'open'
      events.onOpenFailed(error instanceof Error ? error : new Error(String(error)))
    }
  }

  function deleted() {
    if (is('deleted') || is('closed')) return
    diskMoved('deleted')
    events.onDeleted()
  }

  /**
   * Reads the file again when its text is not what this editor read or wrote last. When it is, the file was only
   * written again as it was (a touch, a sync): the next save is made to that time, and `refused` is saved now.
   */
  const look = (refused?: AxisPage) =>
    readConfig(path).then(
      ({ text, mtime }) => {
        if (is('closed')) return
        if (!is('open') || text !== known) return void reload()
        disk = { ...disk, mtime }
        if (refused && !waiting) write(refused)
      },
      () => deleted(),
    )

  let refreshing: Promise<void> = Promise.resolve()
  /** Something a photo is drawn from changed: the page has the new picture, and the file stays as it is. */
  function refresh(changed: string) {
    refreshing = refreshing.then(async () => {
      for (const [name, source] of [...sources]) {
        if (!source.deps.includes(changed) || is('closed')) continue
        const mine = turn
        const { ref } = source
        const file = ('from' in ref ? ref.from : 'file' in ref && ref.file) || ''
        try {
          const { key, deps } = await drawSource(path, ref, besideConfig(path, file))
          if (mine !== turn) return
          const next = { upload: key, file }
          if ('file' in ref) sources.delete(name)
          sources.set(sourceKey(next), { ref, deps })
          if (sourceKey(next) !== name) events.onPhotos((page) => mapPhotos(page, (photo) => ('upload' in photo && sourceKey(photo) === name ? next : photo)))
        } catch (error) {
          if (mine === turn) events.onOpenFailed(error instanceof Error ? error : new Error(String(error)))
        }
      }
    })
  }

  const stop = onWorkspaceChange((change) => {
    if (change.path === path) {
      if (change.kind === 'unlink') deleted()
      else void look()
    } else if (disk.missing.includes(change.path)) {
      flush()
      void writing.then(() => reload())
    } else if ([...sources.values()].some(({ deps }) => deps.includes(change.path))) {
      if (is('reloading')) void reload()
      else refresh(change.path)
    }
  })

  const flush = (options?: { keepalive?: boolean }) => {
    if (waiting && state === 'open') write(waiting, options)
  }
  const onHide = () => flush({ keepalive: true })
  window.addEventListener('pagehide', onHide)
  // What was written while the page was being read.
  void look()

  return {
    /** Takes a change of the editor's; the page as it is on disk is none. */
    save(page: AxisPage) {
      clearTimeout(timer)
      waiting = undefined
      if (state !== 'open' || page === last) return
      waiting = page
      timer = setTimeout(() => write(page), SAVE_DELAY)
    },
    /** Writes what still waits; done once the file has it. */
    settle() {
      flush()
      return writing
    },
    /** Stores an export in `out/`, named after the page's file whatever name it comes with; gives its path. */
    async writeOut(filename: string, bytes: Blob) {
      const extension = OUT.exec(filename)?.[1]
      return extension && (await writeOut(path, extension as Parameters<typeof writeOut>[1], bytes)).path
    },
    close() {
      // The change still waiting is saved; nothing on disk is news from here on.
      flush()
      state = 'closed'
      stop()
      window.removeEventListener('pagehide', onHide)
    },
  }
}

export type PageFile = ReturnType<typeof openPageFile>
