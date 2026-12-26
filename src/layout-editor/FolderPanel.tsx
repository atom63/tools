import { Item, ItemContent, ItemDescription, ItemGroup, ItemTitle } from '@atom63/ui-react'
import { useEffect, useRef } from 'react'
import { useI18n } from '../i18n/context'
import { workHref } from '../lib/routes'
import { configName, type WorkspaceEntry } from '../workspace/api'
import { groupsOf } from '../workspace/families'
import { seenMtime } from '../workspace/seen'
import { useFolder } from '../workspace/useFolder'
import { useThumb } from '../workspace/useThumb'
import { useTalkState } from './agentTalks'

interface PosterProps {
  root: string
  entry: WorkspaceEntry
  name: string
  current: boolean
}

/** One poster: its picture, its name, and what the agent does to it or waits for. */
function Poster({ root, entry, name, current }: PosterProps) {
  const { t } = useI18n()
  const { thumb } = useThumb(entry)
  const state = useTalkState(entry.path)
  const seen = seenMtime(root, entry.path)
  // One that was never opened has nothing to compare with.
  const changed = !current && seen !== undefined && entry.mtime > seen
  const row = useRef<HTMLDivElement>(null)
  // The light goes over all that are worked on at once, whenever each was begun.
  useEffect(() => {
    if (state !== 'working') return
    for (const light of row.current?.querySelector('.folder-poster__note')?.getAnimations() ?? []) light.startTime = 0
  }, [state])
  const note = state ? t(`agent.poster.${state}`) : changed ? t('agent.poster.changed') : undefined
  return (
    <Item
      ref={row}
      size="xs"
      className="folder-poster"
      data-state={state}
      render={
        <a href={workHref(entry.path)} aria-current={current ? 'page' : undefined} title={configName(entry.path)}>
          <span className="folder-poster__picture">{thumb && 'src' in thumb ? <img src={thumb.src} alt="" draggable={false} /> : null}</span>
          <ItemContent>
            <ItemTitle className="folder-poster__name">{name}</ItemTitle>
            {note ? <ItemDescription className="folder-poster__note">{note}</ItemDescription> : null}
          </ItemContent>
        </a>
      }
    />
  )
}

/** The posters of the folder, in place of the pages a browser keeps: a click goes to one, while the agent works on at the others. */
export function FolderPanel({ path }: { path: string }) {
  const { t } = useI18n()
  const listing = useFolder()
  const list = useRef<HTMLDivElement>(null)
  const there = !!listing
  useEffect(() => {
    list.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' })
  }, [there, path])
  if (!listing) return null
  // By name, so that no row moves when the agent writes; home has the newest first.
  const groups = groupsOf(listing.configs).sort((a, b) => Number(!a.name) - Number(!b.name) || (a.name ?? '').localeCompare(b.name ?? '', 'en', { numeric: true }))
  for (const { name, items } of groups) if (!name) items.sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true }))
  return (
    <div className="library-panel folder" ref={list}>
      {groups.map(({ name, items }) => (
        <section key={name ?? ''} className="folder__group">
          {groups.length > 1 ? <h3 className="folder__name">{name ?? t('workspace.single')}</h3> : null}
          <ItemGroup aria-label={name ?? t('workspace.list')}>
            {items.map(({ entry, label }) => (
              <Poster key={entry.path} root={listing.root} entry={entry} name={label} current={entry.path === path} />
            ))}
          </ItemGroup>
        </section>
      ))}
    </div>
  )
}
