import { MediaTile, type MediaTileProps } from '@atom63/ui-react'
import { SlidersHorizontal } from 'lucide-react'
import { use, useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useI18n } from '../i18n/context'
import { KindLayerContext } from './kindLayer'

interface KindTilesProps {
  /** The chosen kind has settings. */
  settled?: boolean
  children: ReactNode
}

/** Kinds to choose from; on a phone one row, which starts where the chosen one is in sight. */
export function KindTiles({ settled = false, children }: KindTilesProps) {
  const row = useRef<HTMLDivElement>(null)
  const layer = use(KindLayerContext)
  useEffect(() => {
    const node = row.current
    const chosen = node?.querySelector('[aria-pressed="true"]')
    if (!node || !chosen) return
    const [seen, tile] = [node.getBoundingClientRect(), chosen.getBoundingClientRect()]
    node.scrollLeft += tile.left + tile.width / 2 - (seen.left + seen.width / 2)
  }, [])
  // A step back can take the settings away from under the hand.
  const lost = layer?.at === 'settings' && !settled ? layer.close : undefined
  useEffect(() => lost?.(), [lost])
  return (
    <div ref={row} className="library-grid library-grid--kinds" hidden={layer?.at === 'settings'}>
      {children}
    </div>
  )
}

/** One kind. Where its settings are a layer of their own, the chosen one says that it has some and opens them. */
export function KindTile({ settled, media, onPressedChange, ...props }: Omit<MediaTileProps, 'size'> & { settled?: boolean }) {
  const { t } = useI18n()
  const layer = use(KindLayerContext)
  const opens = layer && props.pressed && settled
  return (
    <MediaTile
      {...props}
      size="sm"
      aria-description={opens ? t('phone.settings.open') : undefined}
      media={
        opens ? (
          <span className="kind-tile">
            {media}
            <span className="kind-tile__more" aria-hidden>
              <SlidersHorizontal />
            </span>
          </span>
        ) : (
          media
        )
      }
      onPressedChange={opens ? layer.open : onPressedChange}
    />
  )
}

/** The settings of the chosen kind. `main` is the one that a phone has under the page while the kinds are on show. */
export function KindSettings({ main, children }: { main?: ReactNode; children: ReactNode }) {
  const layer = use(KindLayerContext)
  if (layer?.at !== 'kinds') return children
  return main && layer.slot ? createPortal(main, layer.slot) : null
}
