import type { MouseEvent } from 'react'
import { useI18n } from '../../i18n/context'
import { posterHref } from '../../lib/routes'
import { posterTitle, type LibraryPoster } from '../../library'
import { HomeTile } from '../home/HomeTile'

interface PosterTileProps {
  poster: LibraryPoster
  note?: string
  /** Shows it large on this page; without it the tile leads to the library. */
  onOpen?: (from: HTMLElement) => void
}

/** A poster of the library as a tile. */
export function PosterTile({ poster, note, onOpen }: PosterTileProps) {
  const { locale } = useI18n()
  const open = (event: MouseEvent<HTMLElement>) => {
    if (!onOpen || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    onOpen(event.currentTarget.querySelector('img') ?? event.currentTarget)
  }
  return (
    <HomeTile
      href={posterHref(poster.key)}
      name={posterTitle(poster, locale)}
      note={note}
      onFollow={open}
      picture={() => <img data-poster={poster.key} src={poster.tile} width={poster.width} height={poster.height} alt="" loading="lazy" decoding="async" draggable={false} />}
    />
  )
}
