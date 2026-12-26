import { toast, ToggleGroup, ToggleGroupItem } from '@atom63/ui-react'
import { AppView } from '@atom63/ui-react/layout'
import { useEffect, useRef, useState } from 'react'
import { TopBar } from '../components/TopBar'
import { VerdictChoice, VerdictReasons } from '../components/VerdictBar'
import { useI18n } from '../i18n/context'
import { workHref } from '../lib/routes'
import { tools } from '../tools'
import { configName, listConfigs, onWorkspaceChange, writeVerdict, type WorkspaceEntry } from '../workspace/api'
import { groupsOf } from '../workspace/families'
import { markSeen, seenMtime } from '../workspace/seen'
import { useThumb } from '../workspace/useThumb'
import type { Verdict } from '../workspace/verdict'

interface TileProps {
  root: string
  entry: WorkspaceEntry
  /** What the tile calls it: in a group, what sets it apart there. */
  name: string
  onOpen: () => void
  onVerdict: (verdict: Verdict | undefined, of: number) => void
}

/** One configuration: its picture, and one line with its name and the yes or no it got. */
function Tile({ root, entry, name, onOpen, onVerdict }: TileProps) {
  const { t, tool: localize, locale } = useI18n()
  const { thumb, of = entry.mtime } = useThumb(entry)
  const tool = tools.find((item) => item.id === entry.tool)
  const whole = configName(entry.path)
  const changed = entry.mtime > (seenMtime(root, entry.path) ?? 0)
  const when = new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(entry.mtime)
  const notes = [
    entry.path.includes('/') ? entry.path.slice(0, entry.path.lastIndexOf('/')) : undefined,
    // Most are pages; only another kind is worth a word.
    entry.page ? undefined : tool ? localize(tool).name : entry.tool,
    thumb && 'missing' in thumb && thumb.missing ? t('workspace.photoMissing') : undefined,
  ].filter((note) => note !== undefined)
  const judge = (verdict?: Verdict) => onVerdict(verdict, of)
  return (
    <li className="workspace-tile" data-changed={changed || undefined}>
      {/* eslint-disable-next-line atom63/no-raw-control -- the picture is the link and its press covers the tile; Card would draw a box around the poster */}
      <a className="workspace-tile__link" href={workHref(entry.path)} title={`${whole} · ${when}`} aria-label={changed ? t('workspace.changed', { name: whole }) : whole} onClick={onOpen}>
        <span className="workspace-tile__picture">
          {thumb && 'src' in thumb ? <img src={thumb.src} alt="" /> : null}
          {thumb && 'error' in thumb ? (
            <span className="workspace-tile__error">
              <strong>{t('workspace.broken')}</strong>
              <span>{thumb.error}</span>
            </span>
          ) : null}
        </span>
      </a>
      <div className="workspace-tile__line">
        <span className="workspace-tile__name">{name}</span>
        {notes.length ? <span className="workspace-tile__notes">{notes.join(' · ')}</span> : null}
        {entry.error ? null : <VerdictChoice name={whole} verdict={entry.verdict} onChange={judge} />}
      </div>
      {entry.error ? null : <VerdictReasons name={whole} verdict={entry.verdict} onChange={judge} />}
    </li>
  )
}

type Shown = 'all' | 'open' | 'yes' | 'no'
const SHOWN: Shown[] = ['all', 'open', 'yes', 'no']
const saidOf = ({ verdict }: WorkspaceEntry): Shown => verdict?.verdict ?? 'open'

/**
 * Home of the local workspace: every configuration in the folder, newest first, with its still.
 * Files the agent wrote or changed since the user last opened them are marked; the list follows the
 * folder as it changes. Versions of one page stand together. Each version gets a yes or a no of its own, so a round can keep several.
 */
export function WorkspacePage() {
  const { t } = useI18n()
  const [listing, setListing] = useState<{ root: string; configs: WorkspaceEntry[] }>()
  const [error, setError] = useState<string>()
  // Opening a file marks it seen; home re-renders so the mark clears even while the editor is still loading.
  const [, setSeenCount] = useState(0)
  const [shown, setShown] = useState<Shown>('all')
  /** Judged while this filter is on: they stay in view, so a no can still get its reasons. */
  const [judgedHere, setJudgedHere] = useState<string[]>([])
  /** Verdicts are stored one after another, so the last one pressed is the one that stays. */
  const storing = useRef<Promise<void>>(Promise.resolve())
  const waiting = useRef(0)
  /** Only the last list asked for counts, and none that was asked for before a verdict was pressed. */
  const asked = useRef(0)
  const reload = useRef(() => undefined as void)

  useEffect(() => {
    let live = true
    const refresh = () => {
      const request = ++asked.current
      return listConfigs().then(
        (next) => {
          if (!live) return
          if (request === asked.current && !waiting.current) setListing(next)
          setError(undefined)
        },
        (caught: unknown) => live && setError(caught instanceof Error ? caught.message : String(caught)),
      )
    }
    reload.current = () => void refresh()
    void refresh()
    const stop = onWorkspaceChange(({ path }) => {
      if (path.endsWith('.axis.json')) void refresh()
    })
    return () => {
      live = false
      stop()
    }
  }, [])

  /** `of`: the modified time of the version whose picture was on the screen; the server refuses a verdict on one that is gone. */
  const say = (entry: WorkspaceEntry, of: number, verdict?: Verdict) => {
    waiting.current += 1
    asked.current += 1
    setJudgedHere((before) => [...before, entry.path])
    setListing((now) => now && { ...now, configs: now.configs.map((item) => (item.path === entry.path ? { ...item, verdict } : item)) })
    storing.current = storing.current
      .then(() => writeVerdict(entry.path, of, verdict))
      .catch((caught: unknown) => void toast.error(t('verdict.failed', { name: configName(entry.path), error: caught instanceof Error ? caught.message : String(caught) })))
      .finally(() => {
        waiting.current -= 1
        if (!waiting.current) reload.current()
      })
  }
  const judged = listing?.configs.filter((entry) => !entry.error) ?? []
  const isShown = (entry: WorkspaceEntry) => shown === 'all' || (!entry.error && (saidOf(entry) === shown || judgedHere.includes(entry.path)))
  const groups = groupsOf(listing?.configs ?? [])
    .map((group) => ({ ...group, items: group.items.filter(({ entry }) => isShown(entry)) }))
    .filter(({ items }) => items.length)

  return (
    <AppView chrome="flush" className="studio-shell workspace" topBar={<TopBar section="work" />}>
      <div className="workspace__content">
        <header className="workspace__header">
          <h1 className="workspace__title">{listing?.root ?? ''}</h1>
          {listing && judged.length < 2 ? <p className="tool-description">{t('workspace.count', { count: listing.configs.length })}</p> : null}
          {error ? <p className="workspace__error">{error}</p> : null}
          {judged.length > 1 ? (
            <ToggleGroup variant="ghost" size="sm" className="workspace__shown" aria-label={t('verdict.show')} value={[shown]} onValueChange={([next]) => {
              // Pressed again, the filter sorts out what was judged under it.
              if (next) setShown(next as Shown)
              setJudgedHere([])
            }}>
              {SHOWN.map((which) => (
                <ToggleGroupItem key={which} value={which}>
                  {t(`verdict.show.${which}`, { count: which === 'all' ? (listing?.configs.length ?? 0) : judged.filter((entry) => saidOf(entry) === which).length })}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          ) : null}
        </header>
        {listing && listing.configs.length === 0 ? (
          <div className="workspace__empty">
            <p>{t('workspace.empty')}</p>
            <code>axis new contour -o poster.axis.json</code>
          </div>
        ) : null}
        {listing && groups.map(({ name, items }) => (
          <section key={name ?? ''} className="workspace__group">
            {name || groups.length > 1 ? (
              <h2 className="workspace__group-name">
                {name ?? t('workspace.single')}
                {name ? <span className="workspace__group-count">{t('workspace.versions', { count: items.length })}</span> : null}
              </h2>
            ) : null}
            <ul className="workspace__grid" aria-label={name ?? t('workspace.list')}>
              {items.map(({ entry, label }) => (
                <Tile key={entry.path} root={listing.root} entry={entry} name={label} onVerdict={(verdict, of) => say(entry, of, verdict)} onOpen={() => {
                  markSeen(listing.root, entry.path, entry.mtime)
                  setSeenCount((count) => count + 1)
                }} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </AppView>
  )
}
