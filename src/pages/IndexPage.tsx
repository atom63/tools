import { Button, DropdownMenuItem } from '@atom63/ui-react'
import { AppView } from '@atom63/ui-react/layout'
import { Files, FolderOpen, Images, Plus, Shapes } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Brand } from '../components/Brand'
import { CommandPalette, type PaletteItem } from '../components/CommandPalette'
import { HomeTabs, type HomePlace } from '../components/home/HomeTabs'
import { HomeTile } from '../components/home/HomeTile'
import { SamplePreview } from '../components/home/SamplePreview'
import { ToolPreview } from '../components/home/ToolPreview'
import { PosterTile } from '../components/library/PosterTile'
import { RAIL_WIDTH, StudioRail } from '../components/StudioRail'
import { TopBar } from '../components/TopBar'
import { useCompact } from '../hooks/useCompact'
import { useSectionInView } from '../hooks/useSectionInView'
import { useI18n } from '../i18n/context'
import { LOCALE_SWITCH_LABELS } from '../i18n/locale'
import { pageContent } from '../layout-editor/storage'
import { usePages } from '../layout-editor/usePages'
import { newPageId, pagePicture } from '../lib/keptPages'
import { PAGE_SAMPLES } from '../lib/pageSamples'
import { LIBRARY_HREF, newPageHref, pageHref, posterHref, samplePageHref, toolHref } from '../lib/routes'
import { LIBRARY, libraryPicks, posterTitle } from '../library'
import { tools as toolDefinitions } from '../tools'
import { TOOL_CATALOG } from '../tools/catalog'
import { workspaceEnabled } from '../workspace/api'

interface IndexPageProps {
  /** The tool opened last in the local workspace, offered as "continue" in the search. */
  lastToolId?: string
  /** The part the address names: the one a phone shows, the one a wider window opens at. */
  place?: Exclude<HomePlace, 'library'>
}

/** With the blank page this fills whole rows of two, three, four and six; the rest open on request. */
const SHOWN = 11
/** Posters of the library shown here: whole rows of two, three, four and six. */
const PICKS = libraryPicks(12)
/** The samples with a tile: what a page does that no tool's picture shows. */
const PAGE_TILES = PAGE_SAMPLES.filter((sample) => sample !== 'lamp')

/**
 * Home: the pages kept in this browser, the one changed last first, then what a new page can start from: a
 * poster of the library, or a tool's picture with the newest tool first. The local workspace, where the layout
 * editor does not work yet, shows the tools alone and opens each one's own page. A phone shows one part at a time,
 * with a bar at its foot to go between them and the library.
 */
export function IndexPage({ lastToolId, place = 'mine' }: IndexPageProps) {
  const compact = useCompact()
  const { t, text, tool: localize, ago, locale, setLocale } = useI18n()
  const [searching, setSearching] = useState(false)
  const [all, setAll] = useState(false)
  const [blankId, setBlankId] = useState(newPageId)
  const picker = useRef<HTMLInputElement>(null)
  const { pages, nameOf, openFile, actions, dialog } = usePages()
  const editing = !workspaceEnabled
  const kept = editing ? pages.filter(pageContent).sort((a, b) => b.at - a.at) : []
  /** The parts of the page the rail goes to, by the id of their heading. */
  const parts = [
    ...(kept.length ? [{ id: 'home-mine', label: t('page.library.pages'), icon: Files }] : []),
    { id: 'home-library', label: t('library.short'), icon: Images },
    { id: 'home-start', label: t('index.tools'), icon: Shapes },
  ]
  const tabbed = compact && editing
  /** On a phone, someone with no page yet finds a few posters to start from under the blank page. */
  const shows = tabbed
    ? { mine: place === 'mine', library: place === 'mine' && !kept.length, graphics: place === 'graphics' }
    : { mine: kept.length > 0, library: editing, graphics: true }
  const here = useSectionInView(editing ? parts.map(({ id }) => id) : [])
  useEffect(() => {
    if (place === 'graphics' && !tabbed) document.getElementById('home-start')?.closest('section')?.scrollIntoView({ block: 'start' })
  }, [place, tabbed])
  const tools = toolDefinitions.map(localize)
  const lastTool = tools.find((tool) => tool.id === lastToolId)
  const hrefOf = editing ? newPageHref : toolHref
  const go = (href: string) => {
    window.location.assign(href)
  }

  const toolTiles = TOOL_CATALOG.toReversed().flatMap((entry) => {
    const tool = tools.find((item) => item.id === entry.toolId)
    if (!tool) return []
    return [
      <HomeTile
        key={tool.id}
        href={hrefOf(tool.id)}
        name={tool.name}
        note={compact ? undefined : text(`index.line.${tool.id}`, tool.description)}
        picture={(active) => <ToolPreview tool={tool} entry={entry} playing={active} />}
      />,
    ]
  })

  const blank = (
    <HomeTile key="blank" href={pageHref(blankId)} name={t('index.blank')} blank picture={() => <Plus aria-hidden />} onFollow={() => setBlankId(newPageId())} />
  )
  const openButton = (
    <Button variant="outline" size="sm" onClick={() => picker.current?.click()}>
      <FolderOpen aria-hidden />
      {t('index.openFile')}
    </Button>
  )
  const commands: PaletteItem[] = [
    ...(editing
      ? [
          { id: 'action:new', group: 'actions' as const, label: t('page.new'), run: actions.create },
          { id: 'action:open', group: 'actions' as const, label: t('index.openFile'), run: () => picker.current?.click() },
          ...kept.map(({ id }) => ({ id: `page:${id}`, group: 'actions' as const, label: nameOf(id), path: t('index.mine'), run: () => actions.show(id) })),
          { id: 'action:library', group: 'actions' as const, label: t('library.title'), run: () => go(LIBRARY_HREF) },
          ...PAGE_SAMPLES.map((sample) => ({ id: `sample:${sample}`, group: 'actions' as const, label: t(`index.sample.${sample}`), path: t('index.start'), run: () => go(samplePageHref(sample)) })),
        ]
      : []),
    ...(lastTool ? [{ id: 'action:continue', group: 'actions' as const, label: t('index.continue', { name: lastTool.name }), path: t('index.tools'), run: () => go(toolHref(lastTool.id)) }] : []),
    ...(editing ? LIBRARY.map((poster) => ({ id: `poster:${poster.key}`, group: 'posters' as const, label: posterTitle(poster, locale), path: locale === 'zh' ? poster.set.zh : poster.set.name, keywords: `${poster.name} ${poster.zh ?? ''} ${poster.set.name} ${poster.set.zh}`, run: () => go(posterHref(poster.key)) })) : []),
    { id: 'action:language', group: 'actions', label: LOCALE_SWITCH_LABELS[locale === 'zh' ? 'en' : 'zh'], run: () => setLocale(locale === 'zh' ? 'en' : 'zh') },
    ...TOOL_CATALOG.flatMap(({ toolId }) => {
      const tool = tools.find((item) => item.id === toolId)
      return tool ? [{ id: `tool:${toolId}`, group: 'tools' as const, label: tool.name, path: text(`index.line.${toolId}`, tool.description), keywords: toolId, run: () => go(hrefOf(toolId)) }] : []
    }),
    ...tools.flatMap((tool) => tool.parameters.map((parameter) => ({ id: `param:${tool.id}:${parameter.id}`, group: 'parameters' as const, label: parameter.label, path: tool.name, keywords: parameter.id, run: () => go(hrefOf(tool.id)) }))),
  ]

  const content = (
    <>
      <div className="home__content">
        {shows.mine ? (
          <section className="home__section" aria-labelledby="home-mine">
            <div className="home__heading">
              <h2 id="home-mine">{t('index.mine')}</h2>
              {kept.length ? <span className="home__count">{kept.length}</span> : null}
              {kept.length > SHOWN && !compact ? (
                <div className="home__actions">
                  <Button variant="ghost" tone="muted" size="sm" aria-expanded={all} onClick={() => setAll((on) => !on)}>
                    {t(all ? 'index.showFewer' : 'index.showAll')}
                  </Button>
                </div>
              ) : null}
            </div>
            <ul className="home__tiles home__pages">
              {blank}
              {(all || compact ? kept : kept.slice(0, SHOWN)).map(({ id, at }) => {
                const picture = pagePicture(id)
                return (
                  <HomeTile
                    key={id}
                    href={pageHref(id)}
                    name={nameOf(id)}
                    note={ago(at)}
                    picture={() => (picture ? <img src={picture} alt="" draggable={false} /> : null)}
                    menu={
                      <>
                        <DropdownMenuItem onClick={() => actions.rename(id)}>{t('page.rename')}</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => actions.copy(id)}>{t('page.duplicatePage')}</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => actions.remove(id)}>{t('page.deletePage')}</DropdownMenuItem>
                      </>
                    }
                  />
                )
              })}
            </ul>
          </section>
        ) : null}
        {shows.library ? (
          <section className="home__section" aria-labelledby="home-library">
            <div className="home__heading">
              <h2 id="home-library">{t('library.title')}</h2>
              <div className="home__actions">
                <Button variant="ghost" tone="muted" size="sm" render={<a href={LIBRARY_HREF} />}>
                  {t('index.library.all', { count: LIBRARY.length })}
                </Button>
              </div>
            </div>
            <ul className="home__tiles home__library">
              {PICKS.map((poster) => (
                <PosterTile key={poster.key} poster={poster} note={locale === 'zh' ? poster.set.zh : poster.set.name} />
              ))}
            </ul>
          </section>
        ) : null}
        {shows.graphics ? (
          <section className="home__section" aria-labelledby="home-start">
            <div className="home__heading">
              <h2 id="home-start">{t(tabbed ? 'nav.graphics' : editing ? 'index.start' : 'index.tools')}</h2>
            </div>
            <ul className="home__tiles home__tools">
              {editing && !shows.mine && !tabbed ? blank : null}
              {toolTiles}
              {editing
                ? PAGE_TILES.map((sample) => (
                    <HomeTile
                      key={sample}
                      href={samplePageHref(sample)}
                      name={t(`index.sample.${sample}`)}
                      note={compact ? undefined : t(`index.sample.${sample}.line`)}
                      picture={(active) => <SamplePreview sample={sample} playing={active} />}
                    />
                  ))
                : null}
            </ul>
          </section>
        ) : null}
      </div>
      {/* eslint-disable-next-line atom63/no-raw-control -- the browser's file picker; the button above opens it */}
      <input
        ref={picker}
        type="file"
        hidden
        accept="application/json,.json"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void openFile(file)
        }}
      />
      {dialog}
    </>
  )

  if (compact)
    return (
      <AppView layout="phone" className="home home--phone" tabBar={editing ? <HomeTabs current={place} /> : undefined}>
        <header className="home__header">
          <Brand />
          {editing ? (
            <Button variant="ghost" tone="muted" size="icon-sm" aria-label={t('index.openFile')} onClick={() => picker.current?.click()}>
              <FolderOpen aria-hidden />
            </Button>
          ) : null}
        </header>
        {content}
      </AppView>
    )

  return (
    <AppView
      chrome="flush"
      className="studio-shell home"
      topBar={
        <TopBar
          home
          railed={editing}
          section={workspaceEnabled ? 'tools' : undefined}
          onSearch={() => setSearching(true)}
          controls={editing ? openButton : undefined}
          action={
            editing ? (
              <Button variant="primary" size="sm" onClick={actions.create}>
                <Plus aria-hidden />
                {t('page.new')}
              </Button>
            ) : undefined
          }
        />
      }
      rail={editing ? <StudioRail items={parts} current={here} onPick={(id) => document.getElementById(id)?.closest('section')?.scrollIntoView({ block: 'start' })} /> : undefined}
      railLabel={t('nav.sections')}
      railWidth={RAIL_WIDTH}
    >
      {content}
      <CommandPalette open={searching} onOpenChange={setSearching} items={commands} />
    </AppView>
  )
}
