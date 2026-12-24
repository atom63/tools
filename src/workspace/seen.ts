/*
 * Which version of each configuration the user has looked at, per folder, in this browser: home marks a
 * file changed while its modified time is newer. Nothing is written to the folder.
 */

const storageKey = (root: string) => `axis-studio:workspace-seen:${root}`

function read(root: string): Record<string, number> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(storageKey(root)) ?? '{}')
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, number>) : {}
  } catch {
    return {}
  }
}

export function seenMtime(root: string, path: string): number | undefined {
  return read(root)[path]
}

export function markSeen(root: string, path: string, mtime: number): void {
  try {
    localStorage.setItem(storageKey(root), JSON.stringify({ ...read(root), [path]: mtime }))
  } catch {
    // Storage full or blocked: the mark is lost, nothing else.
  }
}
