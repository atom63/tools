import { Button, ScrollableList, SearchField, ToggleGroup, ToggleGroupItem } from '@atom63/ui-react'
import { AppView } from '@atom63/ui-react/layout'
import { useEffect, useRef, useState } from 'react'
import { Brand } from '../components/Brand'
import { HomeTabs } from '../components/home/HomeTabs'
import { PosterTile } from '../components/library/PosterTile'
import { usePosterViewer } from '../components/library/usePosterViewer'
import { TopBar } from '../components/TopBar'
import { useCompact } from '../hooks/useCompact'
import { useI18n } from '../i18n/context'
import { usePages } from '../layout-editor/usePages'
import type { LibrarySearch } from '../lib/routes'
import { LIBRARY, POSTER_SETS } from '../library'
import { workspaceEnabled } from '../workspace/api'

const ALL = 'all'

interface LibraryPageProps {
  /** What the address asks for: a poster shown large, one set, words to search for. */
  search: LibrarySearch
  /** Puts it in the address; `push` as a step the back button undoes. */
  onSearch: (search: LibrarySearch, push?: boolean) => void
}

/** The library: every finished poster, by set with the newest first, to look at large and to open as a page of one's own. */
export function LibraryPage({ search, onSearch }: LibraryPageProps) {
  const compact = useCompact()
  const { t, locale } = useI18n()
  const setId = POSTER_SETS.some(({ id }) => id === search.set) ? search.set! : ALL
  const [query, setQuery] = useState(search.q ?? '')
  const { openPage } = usePages()

  // The field leads while someone types; a link or a step in the history sets it.
  const stepped = useRef(false)
  useEffect(() => {
    const onStep = () => {
      stepped.current = true
    }
    window.addEventListener('popstate', onStep)
    return () => window.removeEventListener('popstate', onStep)
  }, [])
  useEffect(() => {
    if (stepped.current) setQuery(search.q ?? '')
    stepped.current = false
  }, [search.q])

  const words = query.trim().toLowerCase().split(/\s+/)
  const shown = LIBRARY.filter(({ name, zh, set }) => {
    if (setId !== ALL && set.id !== setId) return false
    const said = `${name} ${zh ?? ''} ${set.name} ${set.zh}`.toLowerCase()
    return words.every((word) => said.includes(word))
  })
  const inAddress = (set: string, q: string, poster?: string): LibrarySearch => ({ ...(set !== ALL ? { set } : {}), ...(q.trim() ? { q: q.trim() } : {}), ...(poster ? { poster } : {}) })
  const { show, viewer } = usePosterViewer(shown, openPage, search.poster, (poster, push) => onSearch(inAddress(setId, query, poster), push))

  function filter(set: string, q: string) {
    setQuery(q)
    onSearch(inAddress(set, q))
  }

  const content = (
    <div className="home__content">
      <div className="library__head">
        <div className="home__heading">
          <h2>{t('library.title')}</h2>
          <span className="home__count">{t('library.count', { count: LIBRARY.length })}</span>
        </div>
        <SearchField className="library__search" size={compact ? undefined : 'sm'} aria-label={t('library.search')} placeholder={t('library.search')} value={query} onValueChange={(next) => filter(setId, next)} />
        <ScrollableList className="library__sets" showChevrons={!compact}>
          <ToggleGroup aria-label={t('library.sets')} variant="pills" size="sm" value={[setId]} onValueChange={([next]) => next && filter(next, query)}>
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
                <PosterTile key={item.key} poster={item} note={item.page ? undefined : t('library.lookOnly')} onOpen={(from) => show(at, from)} />
              ))}
            </ul>
          </section>
        )
      })}
      {shown.length ? null : (
        <div className="library__none">
          <p>{t('library.none')}</p>
          <Button variant="outline" size="sm" onClick={() => filter(ALL, '')}>
            {t('library.clear')}
          </Button>
        </div>
      )}
      {viewer}
    </div>
  )

  if (compact)
    return (
      <AppView layout="phone" className="home home--phone" tabBar={workspaceEnabled ? undefined : <HomeTabs current="library" />}>
        <header className="home__header">
          {workspaceEnabled ? <Brand crumb={t('library.title')} heading={t('library.title')} /> : <Brand />}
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
