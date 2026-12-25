import { Button, ScrollableList, SearchField, ToggleGroup, ToggleGroupItem } from '@atom63/ui-react'
import { AppView } from '@atom63/ui-react/layout'
import { useEffect, useRef, useState } from 'react'
import { Brand } from '../components/Brand'
import { PosterTile } from '../components/library/PosterTile'
import { usePosterViewer } from '../components/library/usePosterViewer'
import { TopBar } from '../components/TopBar'
import { useCompact } from '../hooks/useCompact'
import { useI18n } from '../i18n/context'
import { usePages } from '../layout-editor/usePages'
import { LIBRARY, POSTER_SETS } from '../library'

const ALL = 'all'

interface LibraryPageProps {
  /** The poster the address names, shown large. */
  poster?: string
  /** Puts the poster on screen in the address. */
  onShow: (poster?: string) => void
}

/** The library: every finished poster, by set with the newest first, to look at large and to open as a page of one's own. */
export function LibraryPage({ poster, onShow }: LibraryPageProps) {
  const compact = useCompact()
  const { t, locale } = useI18n()
  const [setId, setSetId] = useState(ALL)
  const [query, setQuery] = useState('')
  const { openPage } = usePages()

  const words = query.trim().toLowerCase().split(/\s+/)
  const shown = LIBRARY.filter(({ name, set }) => {
    if (setId !== ALL && set.id !== setId) return false
    const said = `${name} ${set.name} ${set.zh}`.toLowerCase()
    return words.every((word) => said.includes(word))
  })
  const { show, viewer } = usePosterViewer(shown, openPage, (next) => onShow(next?.key))

  // The address names a poster only on arrival; after that the viewer leads.
  const arrival = useRef(poster)
  useEffect(() => {
    const at = shown.findIndex(({ key }) => key === arrival.current)
    arrival.current = undefined
    if (at >= 0) show(at)
  })

  const content = (
    <div className="home__content">
      <div className="library__head">
        <div className="home__heading">
          <h2>{t('library.title')}</h2>
          <span className="home__count">{t('library.count', { count: LIBRARY.length })}</span>
        </div>
        <SearchField className="library__search" aria-label={t('library.search')} placeholder={t('library.search')} value={query} onValueChange={setQuery} />
        <ScrollableList className="library__sets" showChevrons={!compact}>
          <ToggleGroup aria-label={t('library.sets')} variant="pills" size="sm" value={[setId]} onValueChange={([next]) => next && setSetId(next)}>
            <ToggleGroupItem value={ALL}>{t('library.allSets')}</ToggleGroupItem>
            {POSTER_SETS.map((set) => (
              <ToggleGroupItem key={set.id} value={set.id}>
                {locale === 'zh' ? set.zh : set.name}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </ScrollableList>
      </div>
      {POSTER_SETS.map((set) => {
        const posters = shown.flatMap((item, at) => (item.set.id === set.id ? [{ item, at }] : []))
        if (!posters.length) return null
        return (
          <section key={set.id} className="home__section" aria-labelledby={`set-${set.id}`}>
            <div className="home__heading">
              <h3 id={`set-${set.id}`}>{locale === 'zh' ? set.zh : set.name}</h3>
              <span className="home__count">{posters.length}</span>
            </div>
            <ul className="home__tiles">
              {posters.map(({ item, at }) => (
                <PosterTile key={item.key} poster={item} onOpen={(from) => show(at, from)} />
              ))}
            </ul>
          </section>
        )
      })}
      {shown.length ? null : (
        <div className="library__none">
          <p>{t('library.none')}</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setQuery('')
              setSetId(ALL)
            }}
          >
            {t('library.clear')}
          </Button>
        </div>
      )}
      {viewer}
    </div>
  )

  if (compact)
    return (
      <AppView layout="phone" className="home home--phone">
        <header className="home__header">
          <Brand crumb={t('library.title')} heading={t('library.title')} />
        </header>
        {content}
      </AppView>
    )
  return (
    <AppView chrome="flush" className="studio-shell home" topBar={<TopBar heading={t('library.title')} crumb={t('library.title')} />}>
      {content}
    </AppView>
  )
}
