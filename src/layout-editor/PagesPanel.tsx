import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, MediaTile } from '@atom63/ui-react'
import { Ellipsis, Plus } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useKeptPages } from '../hooks/useKeptPages'
import { useI18n } from '../i18n/context'
import { pagePicture } from '../lib/keptPages'
import type { AxisPage } from '../page/types'
import type { PageActions } from './pageActions'
import { ownName, pageContent } from './storage'

/** Every page this browser keeps, as pictures: a click opens one, and its menu names, copies or deletes it. A file of the workspace on the canvas is none of them (`kept` is false). */
export function PagesPanel({ id, page, actions, kept: listed }: { id: string; page: AxisPage; actions: PageActions; kept: boolean }) {
  const { t, tool } = useI18n()
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    list.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [id])
  const kept = useKeptPages().flatMap((record) => {
    const content = record.id === id ? page : pageContent(record)
    return content ? [{ ...record, content }] : []
  })
  // A page nobody has changed yet is not kept, but it is the one on the canvas.
  const pages = !listed || kept.some((item) => item.id === id) ? kept : [{ id, name: undefined, content: page }, ...kept]
  return (
    <div className="library-panel">
      <Button variant="secondary" size="sm" onClick={actions.create}>
        <Plus aria-hidden />
        {t('page.new')}
      </Button>
      <div className="library-pages" ref={list}>
        {pages.map(({ id: item, name, content }) => {
          const label = name ?? ownName(content, (source) => tool(source).name) ?? t('page.untitled')
          const picture = pagePicture(item)
          return (
            <MediaTile
              key={item}
              size="sm"
              aspectRatio={4 / 5}
              label={label}
              pressed={item === id}
              onPressedChange={() => actions.show(item)}
              media={picture ? <img className="library-page__picture" src={picture} alt="" draggable={false} /> : <span className="library-page__blank" />}
              actions={
                <DropdownMenu>
                  <DropdownMenuTrigger render={<Button variant="ghost" tone="muted" size="icon-xs" aria-label={t('page.more', { name: label })} />}>
                    <Ellipsis aria-hidden />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => actions.rename(item)}>{t('page.rename')}</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => actions.copy(item)}>{t('page.duplicatePage')}</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => actions.remove(item)}>{t('page.deletePage')}</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              }
            />
          )
        })}
      </div>
      <p className="library-note">{t('page.keptHere')}</p>
    </div>
  )
}
