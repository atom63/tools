import { toast } from '@atom63/ui-react'
import { useEffect, useRef, useState } from 'react'
import { WorkspaceOpenError } from '../components/WorkspaceFile'
import { useI18n } from '../i18n/context'
import { FolderPanel } from '../layout-editor/FolderPanel'
import type { PageChange, PageSource } from '../layout-editor/useLayoutEditor'
import { isPage } from '../page/resolve'
import { agentWrote } from '../workspace/agent'
import { configName, readConfig } from '../workspace/api'
import { openPageFile, readPageFile, readPageText, type PageFile, type PageFileEvents } from '../workspace/pageFile'
import { markOpened } from '../workspace/useWorkspaceFile'
import { LayoutPage } from './LayoutPage'
import { ToolPage } from './ToolPage'

type Opened = { path: string } & ({ kind: 'tool' } | { kind: 'page'; source: PageSource; file: PageFile } | { kind: 'error'; error: string })

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** False for a file that cannot be read or parsed: the tool's page says what is wrong with it. */
async function isPageFile(path: string) {
  try {
    return isPage(JSON.parse((await readConfig(path)).text))
  } catch {
    return false
  }
}

/** One file of the local workspace: a page in the layout editor, a tool's configuration on the tool's own page. The last one stays until the next is read. */
export function WorkFilePage({ path, onHome }: { path: string; onHome: () => void }) {
  const { t } = useI18n()
  const [opened, setOpened] = useState<Opened>()
  const say = useRef(t)
  useEffect(() => {
    say.current = t
  })

  const shown = useRef<string>(undefined)
  useEffect(() => {
    // Back to the one that is still open, before the next was read.
    if (shown.current === path) return
    let live = true
    const name = configName(path)
    const listeners = new Set<(change: PageChange) => void>()
    const warnMissing = (missing: string[]) => {
      if (missing.length) toast.warning(`${say.current('workspace.photoMissing')} · ${missing.join(', ')}`, { id: `photo-missing:${path}` })
    }
    const events: PageFileEvents = {
      onPage: ({ page, mtime, missing }) => {
        for (const listener of listeners) listener({ page })
        if (!agentWrote(path)) toast.info(say.current('workspace.reloaded', { name }))
        warnMissing(missing)
        void markOpened(path, Number(mtime))
      },
      onPhotos: (photos) => {
        for (const listener of listeners) listener({ photos })
      },
      onDeleted: () => toast.warning(say.current('workspace.deleted', { name }), { id: `deleted:${path}` }),
      onOpenFailed: (error) => toast.error(say.current('workspace.openFailed', { name, error: error.message }), { id: `open-failed:${path}` }),
      onSaveFailed: (error) => toast.error(say.current('workspace.saveFailed', { name, error: error.message })),
      onSaved: (mtime) => void markOpened(path, mtime),
    }
    const open = async () => {
      if (!(await isPageFile(path))) {
        if (live) setOpened({ path, kind: 'tool' })
        return
      }
      const read = await readPageFile(path)
      if (!live) return
      const current = openPageFile(path, read, events)
      warnMissing(read.missing)
      void markOpened(path, Number(read.mtime))
      setOpened({
        path,
        kind: 'page',
        file: current,
        source: {
          name,
          path,
          page: read.page,
          save: current.save,
          settle: current.settle,
          writeOut: current.writeOut,
          read: async (text) => (await readPageText(path, text)).page,
          listen: (listener) => {
            listeners.add(listener)
            return () => listeners.delete(listener)
          },
        },
      })
    }
    open().catch((error: unknown) => {
      if (live) setOpened({ path, kind: 'error', error: messageOf(error) })
    })
    return () => {
      live = false
    }
  }, [path])
  // A change made while the next one was read is still saved.
  useEffect(() => {
    shown.current = opened?.kind === 'error' ? undefined : opened?.path
    return () => {
      if (opened?.kind === 'page') opened.file.close()
    }
  }, [opened])

  if (!opened) return null
  if (opened.kind === 'error') return <WorkspaceOpenError path={opened.path} error={opened.error} />
  if (opened.kind === 'tool') return <ToolPage key={opened.path} configPath={opened.path} onHome={onHome} />
  return <LayoutPage id={`file:${opened.path}`} source={opened.source} folder={<FolderPanel path={opened.path} />} />
}
