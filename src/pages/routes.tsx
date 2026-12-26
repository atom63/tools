import { Navigate, useNavigate, useParams, useSearch } from '@tanstack/react-router'
import { lazy, useState } from 'react'
import { readLastTool, rememberTool } from '../lib/lastTool'
import { laysType } from '../layout-editor/typedConfig'
import { tools } from '../tools'
import { loadPage } from '../lib/loadPage'
import { retiredTool } from '../tools/retired'
import { workspaceEnabled } from '../workspace/api'
import type { LayoutSearch, LibrarySearch, ToolSearch, WorkSearch } from '../lib/routes'

/* The route components: each reads its address and hands the page what it needs. */

const IndexPage = lazy(() => loadPage(() => import('./IndexPage')).then((module) => ({ default: module.IndexPage })))
const ToolLinkPage = lazy(() => loadPage(() => import('./ToolLinkPage')).then((module) => ({ default: module.ToolLinkPage })))
const LibraryPage = lazy(() => loadPage(() => import('./LibraryPage')).then((module) => ({ default: module.LibraryPage })))
const LayoutPage = lazy(() => loadPage(() => import('./LayoutPage')).then((module) => ({ default: module.LayoutPage })))
// Only `npm run studio` has a workspace, and with it a page for each tool: the public build folds these away and never emits them.
// The flag is read inline (not through an import) so the bundler folds it and drops the dead branch.
const ToolPage = import.meta.env.AXIS_WORKSPACE ? lazy(() => loadPage(() => import('./ToolPage')).then((module) => ({ default: module.ToolPage }))) : () => null
const WorkspacePage = import.meta.env.AXIS_WORKSPACE ? lazy(() => loadPage(() => import('./WorkspacePage')).then((module) => ({ default: module.WorkspacePage }))) : () => null

const WorkFilePage = import.meta.env.AXIS_WORKSPACE ? lazy(() => loadPage(() => import('./WorkFilePage')).then((module) => ({ default: module.WorkFilePage }))) : () => null

export function IndexRoute() {
  const [lastToolId] = useState(workspaceEnabled ? readLastTool : undefined)
  return <IndexPage key="mine" lastToolId={lastToolId} />
}

/** `#/graphics`: the graphics a page can start from. */
export function GraphicsRoute() {
  return <IndexPage key="graphics" place="graphics" />
}

/** `#/layout?page=<id>`: one of the pages kept in this browser, or a new one. */
export function LayoutRoute() {
  const { page, tool, preset, seed, sample, select } = useSearch({ strict: false }) as LayoutSearch
  return page ? <LayoutPage id={page} tool={tool} preset={preset} seed={seed} sample={sample} initialSelected={select ?? tool} /> : null
}

/** `#/library`: the finished posters, maybe of one set or by words, `?poster=<set>/<poster>` with one of them large. */
export function LibraryRoute() {
  const navigate = useNavigate()
  const search = useSearch({ strict: false }) as LibrarySearch
  return <LibraryPage search={search} onSearch={(next, push) => void navigate({ to: '/library', search: next, replace: !push })} />
}

/** A tool's own page, in the local workspace. */
export function ToolRoute({ toolId }: { toolId?: string }) {
  const navigate = useNavigate()
  const search = useSearch({ strict: false }) as ToolSearch
  /** The tool page reports its tool and seed: another tool is a new entry, a new seed is not. */
  function followTool(nextToolId: string, seed: number) {
    rememberTool(nextToolId)
    navigate({
      to: '/tools/$toolId',
      params: { toolId: nextToolId },
      search: seed !== 1 ? { seed } : {},
      replace: !toolId || nextToolId === toolId,
    })
  }
  return <ToolPage toolId={toolId ?? readLastTool()} initialSeed={search.seed} initialShare={search.v} initialPreset={search.preset} onLocationChange={followTool} onHome={() => navigate({ to: '/' })} />
}

/** `#/tools/<id>`: the tool named in the address; on the site, a page of the layout editor with its picture. */
export function ToolWithId() {
  const { toolId } = useParams({ from: '/tools/$toolId' })
  const search = useSearch({ strict: false }) as ToolSearch
  // A retired procedure's link opens the procedure that took it over, on the matching preset.
  const retired = retiredTool(toolId)
  if (retired) return <Navigate to="/tools/$toolId" params={{ toolId: retired.tool }} search={{ ...search, preset: retired.preset }} replace />
  const preset = tools.find(({ id }) => id === toolId)?.presets.find(({ id }) => id === search.preset)
  if (!workspaceEnabled || (preset && laysType(preset.parameters))) return <ToolLinkPage toolId={toolId} {...search} />
  return <ToolRoute toolId={toolId} />
}

/** Home of the local workspace: the folder's configurations. */
export function WorkspaceRoute() {
  return <WorkspacePage />
}

/** `#/work?path=<file>`: one configuration of the local workspace in the editor. */
export function WorkRoute() {
  const navigate = useNavigate()
  const search = useSearch({ strict: false }) as WorkSearch
  if (!search.path) return <WorkspacePage />
  return <WorkFilePage key={search.path} path={search.path} onHome={() => navigate({ to: '/' })} />
}
