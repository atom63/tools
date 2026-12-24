const KEY = 'axis-studio:library-closed'

/** Whether the library was left closed, so a page opens the way the last one was used. */
export function readLibraryClosed() {
  try {
    return window.localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

export function rememberLibraryClosed(closed: boolean) {
  try {
    if (closed) window.localStorage.setItem(KEY, '1')
    else window.localStorage.removeItem(KEY)
  } catch {
    // Private windows may refuse storage; the library then opens with every visit.
  }
}
