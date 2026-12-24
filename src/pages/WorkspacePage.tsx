import { Badge, Card, toast, ToggleGroup, ToggleGroupItem } from '@atom63/ui-react'
import { AppView } from '@atom63/ui-react/layout'
import { useEffect, useRef, useState } from 'react'
import { TopBar } from '../components/TopBar'
import { VerdictBar } from '../components/VerdictBar'
import { drawPagePictures } from '../layout-editor/sheetPictures'
import { pageCanvas } from '../layout-editor/usePagePicture'
import { resolvePage } from '../page/resolve'
import { svgDataUrl } from '../engine/render'
import { useI18n } from '../i18n/context'
import { workHref } from '../lib/routes'
import { tools } from '../tools'
import { makeToolCanvas } from '../tools/canvas'
import { RATIO_SIZES } from '../tools/ratios'
import { configName, listConfigs, onWorkspaceChange, writeVerdict, type WorkspaceEntry } from '../workspace/api'
import { openWorkspaceConfig, renderStill } from '../workspace/load'
import { readPageFile } from '../workspace/pageFile'
import { markSeen, seenMtime } from '../workspace/seen'
import type { Verdict } from '../workspace/verdict'

const THUMB_WIDTH = 480

type Thumb = { src: string; missing: boolean } | { error: string }

/** A page's still at thumbnail size, as its export draws it. */
async function pageThumb(path: string, signal: AbortSignal): Promise<Thumb> {
  const { page, missing } = await readPageFile(path)
  const resolved = resolvePage(page, tools)
  if (!('elements' in resolved)) throw new Error('cannot be drawn')
  const canvas = await pageCanvas(resolved, await drawPagePictures(resolved, signal), THUMB_WIDTH)
  return { src: canvas.toDataURL('image/jpeg', 0.8), missing: missing.length > 0 }
}

async function toolThumb(path: string, signal: AbortSignal): Promise<Thumb> {
  const opened = await openWorkspaceConfig(path)
  const full = RATIO_SIZES[opened.ratio]
  const height = Math.round((THUMB_WIDTH * full.height) / full.width)
  const still = await renderStill(opened, { canvas: makeToolCanvas(THUMB_WIDTH, height, opened.tool.canvas?.marginRatio ?? 0.08), lane: 2, signal })
  return { src: svgDataUrl(still.svg), missing: opened.missing.length > 0 }
}

/** One configuration's still at thumbnail size; re-rendered when the file changes (its `mtime`). */
function useThumb(entry: WorkspaceEntry): { thumb?: Thumb; of?: number } {
  const [drawnThumb, setDrawnThumb] = useState<{ thumb?: Thumb; of?: number }>({})
  useEffect(() => {
    if (entry.error) return
    const controller = new AbortController()
    const setThumb = (thumb: Thumb) => setDrawnThumb({ thumb, of: entry.mtime })
    ;(entry.page ? pageThumb : toolThumb)(entry.path, controller.signal)
      .then((drawn) => {
        if (!controller.signal.aborted) setThumb(drawn)
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) setThumb({ error: caught instanceof Error ? caught.message : String(caught) })
      })
    return () => controller.abort()
  }, [entry.path, entry.mtime, entry.error, entry.page])
  return entry.error ? { thumb: { error: entry.error } } : drawnThumb
}

function Tile({ root, entry, onOpen, onVerdict }: { root: string; entry: WorkspaceEntry; onOpen: () => void; onVerdict: (verdict: Verdict | undefined, of: number) => void }) {
  const { t, tool: localize, locale } = useI18n()
  const { thumb, of = entry.mtime } = useThumb(entry)
  const tool = tools.find((item) => item.id === entry.tool)
  const changed = entry.mtime > (seenMtime(root, entry.path) ?? 0)
  const when = new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(entry.mtime)
  return (
    <li className="workspace-tile" data-changed={changed || undefined}>
      <Card variant="filled" padding="none" className="workspace-tile__card" render={<a href={workHref(entry.path)} onClick={onOpen} />}>
        <span className="workspace-tile__picture">
          {thumb && 'src' in thumb ? <img src={thumb.src} alt="" /> : null}
          {thumb && 'error' in thumb ? (
            <span className="workspace-tile__error">
              <strong>{t('workspace.broken')}</strong>
              <span>{thumb.error}</span>
            </span>
          ) : null}
        </span>
        <span className="workspace-tile__body">
          <span className="workspace-tile__name">{configName(entry.path)}</span>
          <span className="workspace-tile__meta">{[entry.page ? t('page.title') : tool ? localize(tool).name : entry.tool, entry.path.includes('/') ? entry.path.slice(0, entry.path.lastIndexOf('/')) : undefined, when].filter(Boolean).join(' · ')}</span>
          <span className="workspace-tile__badges">
            {changed ? <Badge variant="outline">{t('workspace.changed')}</Badge> : null}
            {thumb && 'missing' in thumb && thumb.missing ? <Badge variant="outline">{t('workspace.photoMissing')}</Badge> : null}
          </span>
        </span>
      </Card>
      {entry.error ? null : <VerdictBar name={configName(entry.path)} verdict={entry.verdict} onChange={(verdict) => onVerdict(verdict, of)} />}
    </li>
  )
}

type Shown = 'all' | 'open' | 'yes' | 'no'
const SHOWN: Shown[] = ['all', 'open', 'yes', 'no']
const saidOf = ({ verdict }: WorkspaceEntry): Shown => verdict?.verdict ?? 'open'

/**
 * Home of the local workspace: every configuration in the folder, newest first, with its still.
 * Files the agent wrote or changed since the user last opened them are marked; the list follows the
 * folder as it changes. Each version gets a yes or a no of its own, so a round can keep several.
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
  const configs = listing?.configs.filter((entry) => shown === 'all' || (!entry.error && (saidOf(entry) === shown || judgedHere.includes(entry.path)))) ?? []

  return (
    <AppView chrome="flush" className="studio-shell workspace" topBar={<TopBar section="work" />}>
      <div className="workspace__content">
        <header className="workspace__header">
          <h1 className="workspace__title">{listing?.root ?? ''}</h1>
          {listing ? <p className="tool-description">{t('workspace.count', { count: listing.configs.length })}</p> : null}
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
        <ul className="workspace__grid" aria-label={t('workspace.list')}>
          {listing && configs.map((entry) => (
            <Tile key={entry.path} root={listing.root} entry={entry} onVerdict={(verdict, of) => say(entry, of, verdict)} onOpen={() => {
              markSeen(listing.root, entry.path, entry.mtime)
              setSeenCount((count) => count + 1)
            }} />
          ))}
        </ul>
      </div>
    </AppView>
  )
}
