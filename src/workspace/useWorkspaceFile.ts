import { toast } from '@atom63/ui-react'
import { useEffect, useRef, useState } from 'react'
import { toConfig } from '../config/write'
import type { ToolSession } from '../hooks/useToolSession'
import { useI18n } from '../i18n/context'
import { NO_CONFIG } from '../components/ImageInput'
import { besideConfig, configName, listConfigs, onWorkspaceChange, readConfig, relativeTo, WorkspaceConflict, writeConfig } from './api'
import { fromPaths, openWorkspaceConfig, renderUpstream, type OpenedConfig } from './load'
import { markSeen } from './seen'

const SAVE_DELAY = 600

const configText = (session: ToolSession, toolId: string) => {
  const { preset, output, ...state } = session.configurationState()
  const tool = session.tools.find((item) => item.id === toolId)
  return tool ? `${JSON.stringify(toConfig(tool, state, { preset, output }), null, 2)}\n` : undefined
}

/** Marks a file as looked at, as it is now or as it was at `mtime`. */
export async function markOpened(path: string, mtime?: number) {
  const { root, configs } = await listConfigs()
  const seen = mtime ?? configs.find((entry) => entry.path === path)?.mtime
  if (seen !== undefined) markSeen(root, path, seen)
}

/**
 * Edits the workspace configuration at `path` in place: opens it into `session`, writes the user's
 * changes back 600 ms after the last one, and reopens it when the file (or a configuration it
 * renders from) changes on disk. Opening never writes; the disk wins over a save still pending.
 * One file per mount: the editor is keyed by its path.
 */
export interface WorkspaceFile {
  status: 'loading' | 'ready' | 'error'
  error?: string
  /** The folder's other configurations an image input can render from (none that renders from this one). */
  configChoices: { path: string; label: string }[]
  /** The configuration an image input renders from (its folder path), or `NO_CONFIG`. */
  configValue: (inputId: string) => string
  /** Makes an image input render from the configuration at `choice` (a folder path), or back to its sample. */
  chooseConfig: (inputId: string, choice: string) => void
}

export function useWorkspaceFile(path: string | undefined, session: ToolSession): WorkspaceFile {
  const { t: tr } = useI18n()
  // A new object on every open, so the save effect re-reads the baseline even when the text did not change.
  const [status, setStatus] = useState<{ status: 'loading' | 'ready' | 'error'; error?: string; toolId?: string }>({ status: 'loading' })
  /**
   * The opened file: the text the session must reach before a difference counts as the user's change
   * (`baseline`), the text and modified time last read or written (`known`, `mtime`: a save is based
   * on them, and the disk wins over it), the change waiting to be saved, and whether saving is on.
   */
  const file = useRef<{ opened: OpenedConfig; baseline?: string; applied: boolean; known: string; mtime: string; pendingText?: string; state: 'open' | 'reloading' | 'deleted' } | undefined>(undefined)
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  /** Saves run one after another, each based on the time the one before it wrote. */
  const writing = useRef<Promise<void>>(Promise.resolve())
  /** What to do when a save is refused because the file moved on (set by the effect that owns the file). */
  const conflict = useRef<() => void>(() => undefined)
  const [choices, setChoices] = useState<{ path: string; label: string }[]>([])
  const sessionRef = useRef(session)
  useEffect(() => {
    sessionRef.current = session
  })
  const trRef = useRef(tr)
  useEffect(() => {
    trRef.current = tr
  })

  /** Writes `text` over the file as it was last read or written; refused (and reloaded) if the disk moved on since. */
  const save = (text: string, options: { keepalive?: boolean } = {}) => {
    const current = file.current
    if (!path || !current || current.state !== 'open') return
    clearTimeout(pending.current)
    current.pendingText = undefined
    current.baseline = text
    writing.current = writing.current.then(async () => {
      if (file.current !== current || current.state !== 'open') return
      const before = current.known
      current.known = text
      try {
        const { mtime } = await writeConfig(path, text, current.mtime, options)
        current.mtime = mtime
        void markOpened(path, Number(mtime))
      } catch (error) {
        current.known = before
        if (error instanceof WorkspaceConflict) conflict.current()
        else toast.error(trRef.current('workspace.saveFailed', { name: configName(path), error: error instanceof Error ? error.message : String(error) }))
      }
    })
  }
  const saveRef = useRef(save)
  useEffect(() => {
    saveRef.current = save
  })

  useEffect(() => {
    if (!path) return
    let live = true
    const name = configName(path)
    const open = (reloaded: boolean) => {
      clearTimeout(pending.current)
      // No save while the disk's version is on its way in.
      if (file.current) file.current.state = 'reloading'
      return openWorkspaceConfig(path).then(
        (opened) => {
          if (!live) return
          file.current = { opened, applied: false, known: opened.text, mtime: opened.mtime, state: 'open' }
          sessionRef.current.openConfiguration(opened)
          setStatus({ status: 'ready', toolId: opened.tool.id })
          if (reloaded) toast.info(trRef.current('workspace.reloaded', { name }))
          if (opened.missing.length) toast.warning(`${trRef.current('workspace.photoMissing')} · ${opened.missing.join(', ')}`, { id: `photo-missing:${path}` })
          void markOpened(path)
        },
        (error: unknown) => {
          if (!live) return
          const message = error instanceof Error ? error.message : String(error)
          setStatus({ status: 'error', error: message })
          toast.error(trRef.current('workspace.openFailed', { name, error: message }), { id: `open-failed:${path}` })
        },
      )
    }
    /** The file is gone from disk: stop saving (a save would make it again) until it comes back. */
    const deleted = () => {
      const current = file.current
      if (!current || current.state === 'deleted') return
      clearTimeout(pending.current)
      current.pendingText = undefined
      current.state = 'deleted'
      toast.warning(trRef.current('workspace.deleted', { name }), { id: `deleted:${path}` })
    }
    /** The disk has a version this editor did not write (or none): load it, or stop saving if the file is gone. */
    const disk = () =>
      readConfig(path).then(
        ({ text, mtime }) => {
          const current = file.current
          if (!live || !current) return
          // Our own save comes back as a change: the text it wrote is no news.
          if (current.state === 'open' && text === current.known) {
            // Written again as it was (a touch, a sync): the next save is made to this time.
            current.mtime = mtime
            return
          }
          void open(true)
        },
        () => live && deleted(),
      )
    conflict.current = () => void disk()
    void open(false)
    const stop = onWorkspaceChange((change) => {
      const current = file.current
      if (!current) return
      if (change.path === path) {
        if (change.kind === 'unlink') deleted()
        else void disk()
      } else if (current.opened.deps.includes(change.path)) void refreshChains()
      if (change.path.endsWith('.axis.json') && change.path !== path) void refreshChoices()
    })
    /** An upstream configuration changed: render each chained input again; the file itself is unchanged. */
    const refreshChains = async () => {
      const session = sessionRef.current
      for (const input of session.tool.inputs) {
        const from = session.chainedFrom(input.id)
        if (!from) continue
        try {
          const upstream = await renderUpstream(besideConfig(path, from), [path])
          if (!live) return
          if (file.current) file.current.opened.deps = [...new Set([...file.current.opened.deps, ...upstream.deps])]
          sessionRef.current.chainImage(input.id, upstream.key, { from }, { keepCrop: true })
        } catch (error) {
          toast.error(trRef.current('workspace.openFailed', { name: configName(from), error: error instanceof Error ? error.message : String(error) }))
        }
      }
    }
    /** Every other configuration, less those that already render from this one (choosing one would be a cycle). */
    const refreshChoices = async () => {
      const { configs } = await listConfigs()
      const candidates = configs.filter((entry) => entry.path !== path && !entry.error && !entry.page)
      const upstreamOf = await Promise.all(candidates.map((entry) => fromPaths(entry.path)))
      if (!live) return
      setChoices(
        candidates
          .filter((_, index) => !upstreamOf[index].has(path))
          .map((entry) => ({ path: entry.path, label: entry.path.replace(/\.axis\.json$/, '') }))
          .sort((a, b) => a.label.localeCompare(b.label)),
      )
    }
    void refreshChoices()
    // Leaving the editor (or the page) saves the change still waiting, rather than dropping it.
    const flush = () => {
      const text = file.current?.pendingText
      if (text !== undefined) saveRef.current(text, { keepalive: true })
    }
    window.addEventListener('pagehide', flush)
    return () => {
      live = false
      window.removeEventListener('pagehide', flush)
      flush()
      clearTimeout(pending.current)
      stop()
    }
  }, [path])

  // Every render: once the opened picture is on stage, any difference from it is the user's change to save.
  const text = status.toolId && session.tool.id === status.toolId ? configText(session, status.toolId) : undefined
  useEffect(() => {
    const current = file.current
    if (!path || !current || text === undefined || current.state !== 'open') return
    if (!current.applied) {
      // The first text the session reaches after opening is the file as shown; it is not written.
      current.baseline = text
      current.applied = true
      return
    }
    // A change undone before it saved cancels the save.
    clearTimeout(pending.current)
    current.pendingText = undefined
    if (text === current.baseline) return
    current.pendingText = text
    pending.current = setTimeout(() => {
      if (file.current === current && current.pendingText === text) saveRef.current(text)
    }, SAVE_DELAY)
  }, [path, text, status])

  const chooseConfig = (inputId: string, choice: string) => {
    if (!path) return
    const input = session.tool.inputs.find((item) => item.id === inputId)
    if (!input) return
    if (choice === NO_CONFIG) {
      session.chooseImage(inputId, input.defaultValue)
      return
    }
    renderUpstream(choice, [path]).then(
      (upstream) => {
        if (file.current) file.current.opened.deps = [...new Set([...file.current.opened.deps, ...upstream.deps])]
        sessionRef.current.chainImage(inputId, upstream.key, { from: relativeTo(path, choice) })
      },
      (error: unknown) => toast.error(tr('workspace.openFailed', { name: configName(choice), error: error instanceof Error ? error.message : String(error) })),
    )
  }
  const configValue = (inputId: string) => {
    const from = session.chainedFrom(inputId)
    return from && path ? besideConfig(path, from) : NO_CONFIG
  }

  return { status: status.status, error: status.error, configChoices: choices, configValue, chooseConfig }
}
