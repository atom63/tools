import { useEffect, useState } from 'react'
import { listConfigs, onWorkspaceChange, type WorkspaceEntry } from './api'

/** The configurations of the folder, newest first, as they change; the last list stays when one cannot be had. */
export function useFolder(): { root: string; configs: WorkspaceEntry[] } | undefined {
  const [listing, setListing] = useState<{ root: string; configs: WorkspaceEntry[] }>()
  useEffect(() => {
    let live = true
    let asked = 0
    const refresh = () => {
      const mine = ++asked
      listConfigs().then(
        (next) => {
          if (live && mine === asked) setListing(next)
        },
        () => undefined,
      )
    }
    refresh()
    const stop = onWorkspaceChange(({ path }) => {
      if (path.endsWith('.axis.json')) refresh()
    })
    return () => {
      live = false
      stop()
    }
  }, [])
  return listing
}
