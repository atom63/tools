import { Button, toast } from '@atom63/ui-react'
import { MediaLightbox, useMediaLightbox, type MediaLightboxItem } from '@atom63/ui-react/media'
import { PencilRuler } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useI18n } from '../../i18n/context'
import { posterTitle, type LibraryPoster } from '../../library'
import { fetchPosterPage } from '../../library/fetchPage'
import type { usePages } from '../../layout-editor/usePages'

/**
 * Shows posters large, one after another, and opens the one on screen as a page of its own to change.
 * `asked` is the poster the address names: the viewer follows it, and `onShow` puts the poster on screen there,
 * undefined once none is. The first one is a step in the history, so the back button closes the viewer.
 */
export function usePosterViewer(posters: readonly LibraryPoster[], openPage: ReturnType<typeof usePages>['openPage'], asked: string | undefined, onShow: (poster: string | undefined, push?: boolean) => void) {
  const { t, locale } = useI18n()
  const [opening, setOpening] = useState<string>()
  const tileOf = (index: number) => document.querySelector<HTMLElement>(`[data-poster="${posters[index]?.key}"]`)
  const { index, isOpen, origin, transition, openAt, close, setIndex } = useMediaLightbox(posters.length, { getOrigin: tileOf })
  const items = useMemo<MediaLightboxItem[]>(() => posters.map((poster) => ({ id: poster.key, src: poster.picture, thumbSrc: poster.tile, alt: posterTitle(poster, locale), title: posterTitle(poster, locale) })), [posters, locale])

  /** The poster on screen, and the ones put in the address that it has not come back with yet. */
  const current = useRef<string>(undefined)
  const sent = useRef(new Set<string | undefined>())
  /** The viewer was opened here, so the entry before this one in the history is the library without it. */
  const pushed = useRef(false)

  function put(poster: string | undefined, push?: boolean) {
    // Leaving a poster gives up opening it.
    setOpening(undefined)
    current.current = poster
    sent.current.add(poster)
    if (push) pushed.current = true
    if (!poster && pushed.current) {
      pushed.current = false
      window.history.back()
    } else onShow(poster, push)
  }

  function show(at: number, from?: HTMLElement | null) {
    openAt(at, from ?? tileOf(at))
    put(posters[at].key, true)
  }

  // The address changed by itself: a link was opened, or a step taken in the history.
  useEffect(() => {
    if (asked === current.current) return sent.current.clear()
    if (sent.current.has(asked)) return
    const at = posters.findIndex(({ key }) => key === asked)
    current.current = asked
    pushed.current = false
    if (at < 0) return close()
    tileOf(at)?.scrollIntoView({ block: 'center' })
    openAt(at, tileOf(at))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the address counts
  }, [asked])
  useEffect(
    () => () => {
      current.current = undefined
    },
    [],
  )

  async function remix(poster: LibraryPoster) {
    setOpening(poster.key)
    try {
      const page = await fetchPosterPage(poster)
      if (current.current === poster.key) await openPage(page, posterTitle(poster, locale), poster.picture)
    } catch {
      if (current.current === poster.key) toast.error(t('page.openFailed', { name: posterTitle(poster, locale) }))
    } finally {
      setOpening((now) => (now === poster.key ? undefined : now))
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
        if (posters[next]?.key !== current.current) put(posters[next]?.key)
      }}
      onOpenChange={(open) => {
        if (open) return
        close()
        put(undefined)
      }}
      actions={(_, at) => {
        const poster = posters[at]
        return poster?.page ? (
          <Button variant="overlay" loading={opening === poster.key} onClick={() => void remix(poster)}>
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
        position: (at, total) => t('library.viewer.position', { at: at + 1, total }),
        zoomIn: (title) => t('library.viewer.zoomIn', { title }),
        zoomOut: (title) => t('library.viewer.zoomOut', { title }),
        imageError: t('library.viewer.failed'),
        retry: t('library.viewer.retry'),
      }}
    />
  )
  return { show, viewer }
}
