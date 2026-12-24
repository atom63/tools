import { useState } from 'react'

function read(key: string, fallback: boolean) {
  try {
    const raw = window.localStorage.getItem(key)
    return raw === null ? fallback : raw === 'true'
  } catch {
    return fallback
  }
}

/** A yes / no UI choice this browser remembers (a folded panel, say); storage that fails just forgets. */
export function useRememberedFlag(key: string, fallback: boolean) {
  const [value, setValue] = useState(() => read(key, fallback))
  function set(next: boolean) {
    setValue(next)
    try {
      window.localStorage.setItem(key, String(next))
    } catch {
      // Private windows and blocked storage: the choice lasts for this page only.
    }
  }
  return [value, set] as const
}
