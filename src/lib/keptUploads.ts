import { keptPages } from './keptPages'
import { renderPool } from '../render/pool'
import { registerToolImageInfo, toolImageInfo } from '../tools/image/store'

/**
 * Uploads kept across reloads: the last few photos' original files, in this browser's IndexedDB.
 * An upload's key is a fingerprint of its pixels, so decoding the kept file again gives the
 * same key, and a version that names it finds it again.
 */

/** As many as the photo picker lists. */
export const KEPT_UPLOADS = 5

const DB = 'axis-studio'
const STORE = 'uploads'
/** The kept keys, newest first, readable without waiting for IndexedDB. */
const INDEX = 'axis-studio:uploads'

interface KeptUpload {
  key: string
  label: string
  file: Blob
  /** Newest is largest. */
  at: number
}

export interface RestoredUpload {
  key: string
  label: string
  href: string
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'key' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function done(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
    transaction.onabort = () => reject(transaction.error)
  })
}

async function readAll(db: IDBDatabase): Promise<KeptUpload[]> {
  const request = db.transaction(STORE).objectStore(STORE).getAll()
  const all = await new Promise<KeptUpload[]>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result as KeptUpload[])
    request.onerror = () => reject(request.error)
  })
  return all.sort((a, b) => b.at - a.at)
}

function writeIndex(keys: string[]) {
  try {
    window.localStorage.setItem(INDEX, JSON.stringify(keys))
  } catch {
    // Without storage the index is empty and a kept upload counts as gone until it is restored.
  }
}

/** Keys of the uploads this browser keeps, newest first (they may still be decoding). */
export function keptUploadKeys(): string[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(INDEX) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((key): key is string => typeof key === 'string') : []
  } catch {
    return []
  }
}

/** This visit's uploads as they came: IndexedDB may be unavailable, and it takes a moment. */
const visit = new Map<string, Blob>()

/** Has an upload's original file at hand for this visit. */
export function holdUpload(key: string, file: Blob) {
  visit.set(key, file)
}

/** An upload's original file; undefined when this browser does not have it. */
export async function uploadFile(key: string): Promise<Blob | undefined> {
  const held = visit.get(key)
  if (held) return held
  try {
    const db = await openDb()
    const kept = (await readAll(db)).find((item) => item.key === key)
    db.close()
    return kept?.file
  } catch {
    return undefined
  }
}

/** Keeps an upload's original file. The oldest beyond `KEPT_UPLOADS` is dropped, unless a kept page draws it. */
export async function keepUpload(key: string, label: string, file: Blob) {
  holdUpload(key, file)
  try {
    const db = await openDb()
    const all = (await readAll(db)).filter((item) => item.key !== key)
    const transaction = db.transaction(STORE, 'readwrite')
    const store = transaction.objectStore(STORE)
    store.put({ key, label, file, at: Date.now() } satisfies KeptUpload)
    const drawn = JSON.stringify(keptPages().map(({ page }) => page))
    all.slice(KEPT_UPLOADS - 1).forEach((item) => {
      if (!drawn.includes(JSON.stringify(item.key))) store.delete(item.key)
    })
    await done(transaction)
    writeIndex([key, ...all.slice(0, KEPT_UPLOADS - 1).map((item) => item.key)])
    db.close()
  } catch {
    // IndexedDB can be unavailable (private window): the upload then lasts for this visit only.
  }
}

let restoring: Promise<RestoredUpload[]> | undefined

/**
 * Decodes the kept uploads once per page load and tells the renderers and this thread about
 * them, oldest first so the newest ends up first in the render pool. One that no longer decodes
 * is dropped; the index then lists only what came back.
 */
export function restoreUploads(): Promise<RestoredUpload[]> {
  restoring ??= (async () => {
    if (keptUploadKeys().length === 0) return []
    let kept: KeptUpload[]
    try {
      const db = await openDb()
      kept = await readAll(db)
      db.close()
    } catch {
      writeIndex([])
      return []
    }
    const restored: RestoredUpload[] = []
    for (const item of kept.slice(0, KEPT_UPLOADS).reverse()) {
      try {
        const image = await renderPool().decode(new File([item.file], item.label, { type: item.file.type }))
        registerToolImageInfo(toolImageInfo(image))
        restored.unshift({ key: image.key, label: image.label, href: image.href })
      } catch {
        // A file that no longer decodes is left out.
      }
    }
    writeIndex(restored.map((item) => item.key))
    return restored
  })()
  return restoring
}

/**
 * Decodes the kept uploads a page's file names that the renderers do not hold: an older page can draw a
 * photo that is no longer among the last few.
 */
export async function restoreNamed(file: string) {
  if (!file.includes('"upload:')) return
  try {
    const db = await openDb()
    const all = await readAll(db)
    db.close()
    for (const item of all) {
      if (!file.includes(JSON.stringify(item.key)) || renderPool().holds(item.key)) continue
      const image = await renderPool().decode(new File([item.file], item.label, { type: item.file.type }))
      registerToolImageInfo(toolImageInfo(image))
    }
  } catch {
    // The page then shows the sample in the photo's place and says so.
  }
}
