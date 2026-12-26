import { toast } from '@atom63/ui-react'
import { useState } from 'react'
import { useKeptPages } from '../hooks/useKeptPages'
import { useI18n } from '../i18n/context'
import { keptPage, latestPage, newPageId, pagePicture, removePage, writePage, writePagePicture } from '../lib/keptPages'
import { pageHref } from '../lib/routes'
import type { AxisConfig } from '../config/types'
import type { AxisPage } from '../page/types'
import { readOpenedFile } from './openFile'
import type { PageActions } from './pageActions'
import { keepPhotos, takePhotos } from './photoFiles'
import { RenameDialog } from './RenameDialog'
import { addPage, configPage, namePage, ownName, pageContent } from './storage'

/**
 * The pages this browser keeps, and what can be done with them, for the editor and the home page. `open` is
 * the page on the editor's canvas: it may not be kept yet, and a copy or a restored page opens in its place.
 * On the home page they join the list instead. `dialog` asks for a page's new name.
 */
export function usePages(open?: { id: string; page: AxisPage }) {
  const { t, tool } = useI18n()
  const pages = useKeptPages()
  const [renaming, setRenaming] = useState<string>()

  const show = (id: string) => {
    window.location.assign(pageHref(id))
  }
  const contentOf = (id: string) => {
    if (id === open?.id) return open.page
    const kept = pages.find((item) => item.id === id)
    return kept && pageContent(kept)
  }
  const nameOf = (id: string) => {
    const content = contentOf(id)
    return pages.find((item) => item.id === id)?.name ?? (content && ownName(content, (source) => tool(source).name)) ?? t('page.untitled')
  }
  const refuse = () => {
    toast.error(t('page.notKept'), { id: 'not-kept' })
  }

  /** Keeps something as a page of its own, with the picture it already has. Undefined when the browser would not keep it. */
  function keep(page: AxisPage, name?: string, picture?: string) {
    const added = addPage(page, name)
    if (!added) refuse()
    else if (picture) writePagePicture(added, picture)
    return added
  }

  /** Keeps something as a page of its own and opens it; the open page stays as it is. */
  function openNew(page: AxisPage, name?: string, picture?: string) {
    const added = keep(page, name, picture)
    if (added) show(added)
    return !!added
  }

  const actions: PageActions = {
    create: () => show(newPageId()),
    show,
    rename: setRenaming,
    copy: (id) => {
      const content = contentOf(id)
      if (content) (open ? openNew : keep)(content, t('page.copyName', { name: nameOf(id) }), pagePicture(id))
    },
    remove: (id) => {
      const kept = keptPage(id)
      const name = nameOf(id)
      const picture = pagePicture(id)
      removePage(id)
      if (id === open?.id) show(latestPage()?.id ?? newPageId())
      if (!kept) return
      toast(t('page.deleted', { name }), {
        action: {
          label: t('page.undo'),
          onClick: () => {
            if (!writePage(id, { name: kept.name, made: kept.made, at: kept.at, page: kept.page })) return
            if (picture) writePagePicture(id, picture)
            if (open) show(id)
          },
        },
      })
    },
  }

  /** Opens a page that carries its photos as a page of its own; `picture` shows it until it is drawn. */
  async function openPage(carried: AxisPage, name?: string, picture?: string) {
    const { page, photos, missing } = await takePhotos(carried)
    const added = keep(page, name, picture)
    if (!added) return
    await keepPhotos(photos)
    if (missing.length) toast.warning(t('page.photosMissing', { photos: missing.join(', ') }))
    show(added)
  }

  /**
   * Opens a file as a page of its own. A tool's configuration without type is a picture: the editor takes it
   * onto its page (`onPicture`, false when it cannot be drawn), the home page opens a new page with it.
   */
  async function openFile(file: File, onPicture?: (config: AxisConfig) => boolean) {
    const opened = await readOpenedFile(file)
    if (opened?.kind === 'page') return openPage(opened.page, opened.name)
    if (opened?.kind === 'typed') {
      toast.loading(t('page.typed.opening'), { id: 'page-typed' })
      if (!openNew(await opened.arrange())) {
        toast.dismiss('page-typed')
        return
      }
      if (opened.lostUpload) toast.warning(t('sidecar.lostUpload'))
      toast.info(t(opened.stilled ? 'page.typed.still' : 'page.typed.opened'), { id: 'page-typed' })
      return
    }
    if (opened && onPicture?.(opened.config)) {
      if (opened.lostUpload) toast.warning(t('sidecar.lostUpload'))
      return
    }
    const page = opened && !onPicture ? configPage(opened.config, opened.carried) : undefined
    if (!opened || !page) {
      toast.error(t('page.openFailed', { name: file.name }))
      return
    }
    if (!openNew(page)) return
    if (opened.lostUpload) toast.warning(t('sidecar.lostUpload'))
    if (opened.stilled) toast.info(t('page.stilled'))
  }

  const dialog = (
    <RenameDialog
      name={renaming && nameOf(renaming)}
      onClose={() => setRenaming(undefined)}
      onName={(next) => {
        const content = renaming && contentOf(renaming)
        if (content && !namePage(renaming, next, content)) refuse()
      }}
    />
  )
  return { pages, nameOf, openNew, openFile, openPage, actions, dialog }
}
