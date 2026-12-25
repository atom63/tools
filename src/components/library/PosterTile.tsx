import type { MouseEvent } from 'react'
import { posterHref } from '../../lib/routes'
import type { LibraryPoster } from '../../library'
import { HomeTile } from '../home/HomeTile'

interface PosterTileProps {
  poster: LibraryPoster
  note?: string
  onOpen: (from: HTMLElement) => void
}

/** A poster of the library as a tile. A click shows it large here; its address does the same in a new tab. */
export function PosterTile({ poster, note, onOpen }: PosterTileProps) {
  const open = (event: MouseEvent<HTMLElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    onOpen(event.currentTarget.querySelector('img') ?? event.currentTarget)
  }
  return (
    <HomeTile
      href={posterHref(poster.key)}
      name={poster.name}
      note={note}
      onFollow={open}
      picture={() => <img data-poster={poster.key} src={poster.tile} width={poster.width} height={poster.height} alt="" loading="lazy" decoding="async" draggable={false} />}
    />
  )
}
