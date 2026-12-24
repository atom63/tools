const RELOADED_AT_KEY = 'axis-studio:stale-chunk-reload'
/** The shortest time between two reloads: a page that is really broken shows its error instead of looping. */
const COOLDOWN_MS = 10_000

function mayReload(now = Date.now()) {
  try {
    const last = Number(window.sessionStorage.getItem(RELOADED_AT_KEY) ?? Number.NaN)
    if (now - last < COOLDOWN_MS) return false
    window.sessionStorage.setItem(RELOADED_AT_KEY, String(now))
    return true
  } catch {
    // Without storage a reload could not be told from the first load, so it could loop.
    return false
  }
}

/**
 * Loads a route's page. A tab opened before a deploy asks for a file the new deploy no longer has:
 * reload once, on the address already open, and stay pending until then so no error is painted.
 * Only a page load does this. A chunk the editor asks for while someone works must never reload it.
 */
export async function loadPage<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load()
  } catch (error) {
    if (!mayReload()) throw error
    window.location.reload()
    return new Promise<T>(() => {})
  }
}
