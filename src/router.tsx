import { createHashHistory, createRootRoute, createRoute, createRouter, Navigate, Outlet, redirect } from '@tanstack/react-router'
import { Suspense } from 'react'
import { Opening } from './components/Opening'
import { latestPage, newPageId } from './lib/keptPages'
import { readLastTool } from './lib/lastTool'
import { validateLayoutSearch, validateLibrarySearch, validateToolSearch, validateWorkSearch } from './lib/routes'
import { workspaceEnabled } from './workspace/api'
import { GraphicsRoute, IndexRoute, LayoutRoute, LibraryRoute, ToolRoute, ToolWithId, WorkRoute, WorkspaceRoute } from './pages/routes'

/*
 * Two levels, after the `@atom63/create` app starter: the index is home, and each page of the layout
 * editor is under it. The history lives in the hash, so the static deploy serves one
 * file and back / forward walk the same entries as before.
 */

const rootRoute = createRootRoute({
  // The pages load on demand; an empty shell that says so holds their place meanwhile.
  component: () => (
    <Suspense fallback={<div className="app-shell app-shell--opening"><Opening /></div>}>
      <Outlet />
    </Suspense>
  ),
  // An unknown address opens the index, as the old `#index` did.
  notFoundComponent: () => <Navigate to="/" replace />,
})

// With a workspace folder (`npm run studio`), home is the folder and the tool index moves to `#/tools-index`.
const indexRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: import.meta.env.AXIS_WORKSPACE ? WorkspaceRoute : IndexRoute })
const toolsIndexRoute = createRoute({ getParentRoute: () => rootRoute, path: '/tools-index', component: IndexRoute })
const workRoute = createRoute({ getParentRoute: () => rootRoute, path: '/work', validateSearch: validateWorkSearch, component: WorkRoute })

const toolRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/tools/$toolId',
  validateSearch: validateToolSearch,
  component: ToolWithId,
})

/** `#/tools` alone reopens the last tool in the local workspace; the site has the tools on home. */
const lastToolRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/tools',
  validateSearch: validateToolSearch,
  beforeLoad: ({ search }) => {
    if (!workspaceEnabled) throw redirect({ to: '/', replace: true })
    const toolId = readLastTool()
    if (toolId) throw redirect({ to: '/tools/$toolId', params: { toolId }, search, replace: true })
  },
  component: () => <ToolRoute />,
})

/** `#/layout` alone opens the page changed last; with a tool or a sample, a new page. Either way the address then names the page. */
const layoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/layout',
  validateSearch: validateLayoutSearch,
  beforeLoad: ({ search }) => {
    if (search.page) return
    const page = (search.tool || search.sample ? undefined : latestPage()?.id) ?? newPageId()
    throw redirect({ to: '/layout', search: { ...search, page }, replace: true })
  },
  component: LayoutRoute,
})

const libraryRoute = createRoute({ getParentRoute: () => rootRoute, path: '/library', validateSearch: validateLibrarySearch, component: LibraryRoute })

const graphicsRoute = createRoute({ getParentRoute: () => rootRoute, path: '/graphics', component: GraphicsRoute })

export const router = createRouter({
  routeTree: rootRoute.addChildren([indexRoute, toolRoute, lastToolRoute, layoutRoute, libraryRoute, graphicsRoute, ...(import.meta.env.AXIS_WORKSPACE ? [toolsIndexRoute, workRoute] : [])]),
  history: createHashHistory(),
  defaultPendingMinMs: 0,
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
