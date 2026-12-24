import { Button, toast } from '@atom63/ui-react'
import { AppView } from '@atom63/ui-react/layout'
import { LayoutTemplate } from 'lucide-react'
import { useEffect, useState } from 'react'
import { CommandPalette } from '../components/CommandPalette'
import { LoopExport } from '../components/LoopExport'
import { ParameterPanel } from '../components/ParameterPanel'
import { SeedBar } from '../components/SeedBar'
import { Stage } from '../components/Stage'
import { Timeline } from '../components/Timeline'
import { ToolExportMenu } from '../components/ToolExportMenu'
import { TopBar } from '../components/TopBar'
import { WorkspaceCrumb, WorkspaceOpenError } from '../components/WorkspaceFile'
import { InputColumn } from '../components/tool-page/InputColumn'
import { OutputBar } from '../components/tool-page/OutputBar'
import { ProcedureColumn } from '../components/tool-page/ProcedureColumn'
import { ToolInputs } from '../components/tool-page/ToolInputs'
import { ToolCrumb } from '../components/tool-page/ToolNavigator'
import { toolPaletteItems } from '../components/tool-page/paletteItems'
import { revealControl } from '../components/tool-page/revealControl'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { useStudioShortcuts } from '../hooks/useStudioShortcuts'
import { useToolSession } from '../hooks/useToolSession'
import { useI18n } from '../i18n/context'
import { noWorkspaceFile } from '../workspace/noWorkspace'
import { useWorkspaceFile } from '../workspace/useWorkspaceFile'
import { videoExportSupported } from '../io/video'
import { addPage, placeOnLatestPage } from '../layout-editor/storage'
import { arrangeTyped } from '../layout-editor/openTyped'
import { leavesMotion } from '../layout-editor/carryOver'
import { pageHref } from '../lib/routes'
import { draggingFiles, droppedImage } from '../lib/imageUpload'
import { frameCount } from '../tools/timeline'
import { isJsonFile, type ImportedSidecar } from '../config/sidecar'

interface ToolPageProps {
  /** The tool named in the URL (or the last one opened). */
  toolId?: string
  /** The seed named in the URL. */
  initialSeed?: number
  /** A retired share link's picture token (`&v=`): only says the link no longer carries its picture. */
  initialShare?: string
  /** A preset named in the URL (`&preset=`), applied when the page opens. */
  initialPreset?: string
  /** Told which tool and seed are showing, so the URL can follow. */
  onLocationChange?: (toolId: string, seed: number) => void
  /** Back to the index. */
  onHome: () => void
  /** A configuration of the local workspace (`#/work?path=`): the editor edits that file, and its tool cannot change. */
  configPath?: string
}

/**
 * A tool's own page, which only the local workspace has: it edits one configuration of the folder, or tries a
 * tool out. One `useToolSession` laid out as an editor, the same for every procedure: Input at the start, the
 * picture, the Procedure at the end, Output along the bottom.
 */
export function ToolPage({ toolId, initialSeed, initialShare, initialPreset, onLocationChange, onHome, configPath }: ToolPageProps) {
  // AppView shows its aside from lg (64rem) up; below it Input stacks over Procedure in the panel.
  const wide = useMediaQuery('(min-width: 64rem)')
  const { t: tr, locale, setLocale } = useI18n()
  const session = useToolSession({ initialToolId: toolId, initialSeed, initialPreset, onTyped: configPath ? undefined : openTyped, configPath })
  const workspaceFile = useFile(configPath, session)

  /** A dropped file with type over its picture opens in the layout editor. */
  function openTyped(typed: ImportedSidecar) {
    toast.loading(tr('page.typed.opening'), { id: 'page-typed' })
    void arrangeTyped(typed).then((page) => {
      const added = addPage(page)
      if (!added) {
        toast.error(tr('page.notKept'), { id: 'page-typed' })
        return
      }
      if (typed.lostUpload) toast.warning(tr('sidecar.lostUpload'))
      toast.info(tr(leavesMotion({ tool: typed.tool, timeline: typed.version.timeline }) ? 'page.typed.still' : 'page.typed.opened'), { id: 'page-typed' })
      window.location.hash = pageHref(added)
    })
  }

  const { tool, tools, current, request, timeline } = session
  const [searching, setSearching] = useState(false)
  /** A search result in another tool: go there, then bring its control into view. */
  const [pendingReveal, setPendingReveal] = useState<{ toolId: string; domId: string }>()
  useEffect(() => {
    if (!pendingReveal || pendingReveal.toolId !== tool.id) return
    // Two frames: one for the tool's controls to mount, one for them to lay out.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        revealControl(pendingReveal.domId)
        setPendingReveal(undefined)
      })
    })
    return () => cancelAnimationFrame(frame)
  }, [pendingReveal, tool.id])

  // Back / forward or a link names another tool or seed: open it here.
  useEffect(() => {
    const routed = tools.find((item) => item.id === toolId)
    if (routed && routed.id !== tool.id) session.selectTool(routed)
    // An address naming no tool opens the current one; say so instead of switching silently.
    if (toolId && !routed) toast.warning(tr('tool.unknown', { id: toolId }), { id: 'tool-unknown' })
    // Share links are retired: the tool opens at the link's seed with its default picture, and says so.
    if (initialShare) toast.info(tr('share.retired'), { id: 'share-retired' })
    if (initialSeed && initialSeed !== session.seed) session.setSeed(initialSeed)
    // Only a change of the route should switch; the session's own changes update the route.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toolId, initialSeed, initialShare])

  // The tab names the tool (and the file, in the workspace); leaving the page gives the site's title back.
  useEffect(() => {
    const site = document.title
    const file = configPath?.split('/').pop()
    document.title = `${file ? `${file} · ` : ''}${tool.name} | ATOM63`
    return () => {
      document.title = site
    }
  }, [tool.name, configPath])

  // The URL follows the tool and its seed, so a link reopens this picture.
  useEffect(() => {
    onLocationChange?.(tool.id, session.seed)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool.id, session.seed])

  function pickTool(id: string) {
    const next = tools.find((item) => item.id === id)
    if (next && next.id !== tool.id) session.selectTool(next)
  }

  useStudioShortcuts(true, {
    playToggle: session.togglePlay,
    keyAll: session.keyAll,
    loopMark: session.markLoop,
  })

  const inputs = <ToolInputs session={session} workspace={configPath ? workspaceFile : undefined} />

  /** The picture joins the page of the layout editor, which opens on it. */
  function sendToLayout() {
    const placed = placeOnLatestPage(session.stillConfig(), session.ratio)
    if (placed) window.location.hash = pageHref(placed.page, placed.element)
    else toast.error(tr('page.place.failed'))
  }

  const exportMenu = (
    <ToolExportMenu
      canvas={request.canvas}
      scale={session.exportScale}
      onScaleChange={session.setExportScale}
      onExport={session.handleExport}
      toFolder={!!configPath}
      exporting={session.isExporting}
      disabled={!session.output}
      loopProgress={session.loopProgress}
      loop={
        <LoopExport
          timeline={timeline}
          frameStyle={session.frameStyle}
          onFrameStyleChange={session.setFrameStyle}
          progress={session.loopProgress}
          supported={videoExportSupported()}
          message={session.loopMessage}
          onExport={session.handleLoopExport}
          onCancel={session.cancelLoop}
        />
      }
    />
  )

  const parameterPanel = (
    <ParameterPanel
      parameters={session.toolParameters}
      values={current.parameters}
      resolvedValues={current.parameters}
      onChange={session.setParameter}
      onReset={() => session.applyPreset(undefined)}
      homes={session.presetParameters}
      keyframes={session.parameterKeyframes}
    />
  )

  const timelineEditor = (
    <Timeline
      tool={tool}
      timeline={timeline}
      frame={session.playhead}
      playing={session.playing}
      current={current}
      picture={session.playing || session.rendered.pending ? undefined : session.output?.svg}
      canvas={request.canvas}
      selected={session.selectedKey}
      onSelect={session.setSelectedKey}
      onChange={(next) => {
        session.setTimeline(next)
        if (frameCount(next) !== session.count) session.setFrame(0)
      }}
      onSeek={(next) => {
        session.setPlaying(false)
        session.setFrame(next)
      }}
      onPlayToggle={session.togglePlay}
      loopRange={session.loopRange}
      onLoopMark={session.markLoop}
      onLoopClear={session.clearLoop}
    />
  )

  const seedBar = (
    <SeedBar
      seed={current.seed}
      onSeedChange={session.changeSeed}
    />
  )

  function stage() {
    const { imageInput } = session
    return (
      <Stage
        svg={session.framedSvg ?? session.placeholder}
        scene={session.output?.scene}
        sceneCamera={current.camera}
        overlay={session.separationPreview}
        seed={current.seed}
        requestedSeed={session.seed}
        name={session.loadError ? tr('tool.loadFailed', { error: session.loadError }) : session.ready ? tool.name : tr('tool.loading', { name: tool.name })}
        actions={
          <>
            {configPath ? null : (
              <Button variant="secondary" size="sm" className="stage-to-layout" disabled={!session.output} onClick={sendToLayout}>
                <LayoutTemplate aria-hidden />
                {tr('page.place.send')}
              </Button>
            )}
            {exportMenu}
          </>
        }
        dropActive={session.stageDrop}
        onDragOver={(event) => {
          if (!draggingFiles(event.dataTransfer)) return
          event.preventDefault()
          event.dataTransfer.dropEffect = 'copy'
          session.setStageDrop(true)
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) session.setStageDrop(false)
        }}
        onDrop={(event) => {
          event.preventDefault()
          session.setStageDrop(false)
          // An export's JSON reopens its picture; a photo goes to the tool's image input.
          const json = Array.from(event.dataTransfer.files).find(isJsonFile)
          if (json) {
            void session.importSidecar(json)
            return
          }
          const file = droppedImage(event.dataTransfer)
          if (file && imageInput) void session.handleUpload(file)
        }}
      />
    )
  }

  const palette = (
    <CommandPalette
      open={searching}
      onOpenChange={setSearching}
      items={toolPaletteItems({
        session,
        tr,
        locale,
        setLocale,
        pickTool,
        goTo: (targetTool, domId) => {
          if (targetTool !== tool.id) pickTool(targetTool)
          setPendingReveal({ toolId: targetTool, domId })
        },
        onHome,
      })
        // A workspace file keeps its tool: another tool would be another file.
        .filter((item) => !configPath || !/^(tool|input|param):/.test(item.id) || item.id.startsWith(`input:${tool.id}:`) || item.id.startsWith(`param:${tool.id}:`))}
    />
  )

  if (configPath && workspaceFile.status === 'error') return <WorkspaceOpenError path={configPath} error={workspaceFile.error ?? ''} />

  const inputColumn = <InputColumn>{inputs}</InputColumn>
  const procedureColumn = <ProcedureColumn session={session} parameters={parameterPanel} />

  return (
    <AppView
      chrome="flush"
      className="studio-shell tool-editor"
      topBar={<TopBar heading={tool.name} section="tools" onSearch={() => setSearching(true)} crumb={configPath ? <WorkspaceCrumb path={configPath} toolName={tool.name} /> : <ToolCrumb session={session} onPick={pickTool} />} />}
      // Input, then the picture, then the Procedure; a narrower window stacks Input over Procedure in the panel.
      panel={
        wide ? (
          inputColumn
        ) : (
          <div className="editor-side">
            {inputColumn}
            {procedureColumn}
          </div>
        )
      }
      panelLabel={tr('editor.input')}
      panelWidth={wide ? '16rem' : '18rem'}
      aside={wide ? procedureColumn : undefined}
      asideLabel={tr('editor.procedure', { name: tool.name })}
      asideWidth="20rem"
      bottomBar={<OutputBar session={session} seedBar={seedBar} timeline={timelineEditor} />}
      bottomBarLabel={tr('editor.output')}
    >
      <div className="editor-canvas">{stage()}</div>
      {palette}
    </AppView>
  )
}

/** The workspace hook on `npm run studio`; on the public build it folds to the stub, and the workspace code is not shipped. */
const useFile = import.meta.env.AXIS_WORKSPACE ? useWorkspaceFile : noWorkspaceFile
