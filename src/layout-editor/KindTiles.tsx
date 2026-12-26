import { useEffect, useRef, type ReactNode } from 'react'

/** Kinds to choose from; on a phone one row, which starts where the chosen one is in sight. */
export function KindTiles({ children }: { children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const node = row.current
    const chosen = node?.querySelector('[aria-pressed="true"]')
    if (!node || !chosen) return
    const [seen, tile] = [node.getBoundingClientRect(), chosen.getBoundingClientRect()]
    node.scrollLeft += tile.left + tile.width / 2 - (seen.left + seen.width / 2)
  }, [])
  return (
    <div ref={row} className="library-grid library-grid--kinds">
      {children}
    </div>
  )
}
