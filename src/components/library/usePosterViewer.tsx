import { Button, toast } from '@atom63/ui-react'
import { MediaLightbox, useMediaLightbox, type MediaLightboxItem } from '@atom63/ui-react/media'
import { PencilRuler } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useI18n } from '../../i18n/context'
import type { LibraryPoster } from '../../library'
import { fetchPosterPage } from '../../library/fetchPage'
import type { usePages } from '../../layout-editor/usePages'

/**
 * Shows posters large, one after another, and opens the one on screen as a page of its own to change.
 * `onShow` hears which poster is on screen, and undefined once none is.
 */
export function usePosterViewer(posters: readonly LibraryPoster[], openPage: ReturnType<typeof usePages>['openPage'], onShow?: (poster?: LibraryPoster) => void) {
  const { t } = useI18n()
  const [opening, setOpening] = useState<string>()
  const tileOf = (index: number) => document.querySelector<HTMLElement>(`[data-poster="${posters[index]?.key}"]`)
  const { index, isOpen, origin, transition, openAt, close, setIndex } = useMediaLightbox(posters.length, { getOrigin: tileOf })
  const items = useMemo<MediaLightboxItem[]>(
    () => posters.map(({ key, name, picture, tile }) => ({ id: key, src: picture, thumbSrc: tile, alt: name, title: name })),
    [posters],
  )

  function show(at: number, from?: HTMLElement | null) {
    if (at < 0) return
    openAt(at, from ?? tileOf(at))
    onShow?.(posters[at])
  }

  async function remix(poster: LibraryPoster) {
    if (opening) return
    setOpening(poster.key)
    try {
      await openPage(await fetchPosterPage(poster), poster.name)
    } catch {
      toast.error(t('page.openFailed', { name: poster.name }))
    } finally {
      setOpening(undefined)
    }
  }

  const viewer = (
    <MediaLightbox
      items={items}
      open={isOpen}
      index={index}
      origin={origin}
      transition={transition}
      onIndexChange={(next) => {
        setIndex(next)
        onShow?.(posters[next])
      }}
      onOpenChange={(open) => {
        if (open) return
        close()
        onShow?.()
      }}
      actions={(_, at) => {
        const poster = posters[at]
        return poster?.page ? (
          <Button variant="overlay" loading={opening === poster.key} disabled={!!opening} onClick={() => void remix(poster)}>
            <PencilRuler aria-hidden />
            {t('library.remix')}
          </Button>
        ) : (
          <Button variant="overlay" disabled>
            {t('library.lookOnly')}
          </Button>
        )
      }}
      labels={{
        close: t('library.viewer.close'),
        previous: t('library.viewer.previous'),
        next: t('library.viewer.next'),
        gallery: t('library.title'),
        carousel: t('library.viewer.carousel'),
        slide: t('library.viewer.slide'),
        view: (title) => t('library.viewer.view', { title }),
        position: (at, total) => t('library.viewer.position', { at, total }),
        zoomIn: (title) => t('library.viewer.zoomIn', { title }),
        zoomOut: (title) => t('library.viewer.zoomOut', { title }),
        imageError: t('library.viewer.failed'),
        retry: t('library.viewer.retry'),
      }}
    />
  )
  return { show, viewer }
}
