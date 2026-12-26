import { Button, MediaTile, Tabs, TabsList, TabsTab } from '@atom63/ui-react'
import { AppView } from '@atom63/ui-react/layout'
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  ChartNoAxesGantt,
  CircleStop,
  Clock,
  LogIn,
  Sun,
  Blend,
  Check,
  ChevronLeft,
  Columns3,
  Copy,
  Eye,
  EyeOff,
  Film,
  Grid3x3,
  ImagePlus,
  Images,
  Layers,
  LayoutTemplate,
  Lock,
  LockOpen,
  Palette,
  PanelsTopLeft,
  Pencil,
  Play,
  Ratio,
  Redo2,
  RefreshCw,
  Scan,
  Scroll,
  Shapes,
  SlidersHorizontal,
  Spline,
  Sparkles,
  SquareDashed,
  SquareStack,
  Sticker,
  StickyNote,
  SquareSplitHorizontal,
  Trash2,
  Type,
  Undo2,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { FieldRows } from '../components/fieldRows'
import { useI18n } from '../i18n/context'
import { HOME_HREF } from '../lib/routes'
import { LIGHT_TARGET, setTimeline, shines, sweepLight } from '../page/motion'
import type { AxisPage, ResolvedElement } from '../page/types'
import { RATIO_IDS, RATIO_SIZES } from '../tools/ratios'
import { findTrack, removeTrack } from '../tools/timeline'
import { AcrylicPanel, AcrylicSheets } from './AcrylicPanel'
import { moveElement, patchOverride } from './document'
import { EffectsPanel } from './EffectsPanel'
import { FilmPanel } from './FilmPanel'
import { FinishPanel, SheetFinishPanel } from './FinishPanel'
import { FoldPanel } from './FoldPanel'
import { GeneratePanel } from './GeneratePanel'
import { LookPanel } from './Inspector'
import { KindLayerContext, type KindLayer } from './kindLayer'
import { GraphicsPanel, GridPanel, LibraryPart, PalettesPanel, type LibraryProps } from './Library'
import { PaperPanel } from './PaperPanel'
import { PhoneLayers } from './PhoneLayers'
import { CurvePart, ElementMotion, LengthPart, LoopBar, OrderPart } from './MotionPanel'
import { enterAll, partOf, stillPage, travelOf, wayOf, type End, type MotionPart } from './phoneMotion'
import { CARD_TOOLS, isAct, staysAt, STEP_TOOLS, STEPS, stepOf, STICKER_TOOLS, toolAfter, toolsFor, type Act, type ElementTool, type PageTool, type PhoneTool, type Step } from './phoneSteps'
import type { Playhead } from './playhead'
import { regrid } from './regrid'
import { SeparationPanel } from './SeparationPanel'
import { elementsOn } from './sheets'
import { SheetsPanel } from './SheetsPanel'
import type { LayoutEditor } from './useLayoutEditor'
import { usePhoneLoop, type PhoneLoop, type Posing } from './usePhoneLoop'
import { WearPanel } from './WearPanel'
import { WordsField } from './WordsField'

const PAGE_ICONS: Record<PageTool, LucideIcon> = {
  ratio: Ratio,
  palettes: Palette,
  grid: Columns3,
  margin: SquareDashed,
  bleed: Scan,
  text: Type,
  photos: ImagePlus,
  graphics: Shapes,
  generate: LayoutTemplate,
  paper: Scroll,
  wear: Spline,
  fold: PanelsTopLeft,
  sheetFinish: Sparkles,
  effects: Blend,
  separation: Layers,
  acrylic: SquareStack,
  cards: StickyNote,
  sheets: PanelsTopLeft,
  stickers: Sticker,
  film: Film,
  enter: LogIn,
  sweep: Sun,
  order: ChartNoAxesGantt,
  curve: Spline,
  length: Clock,
  still: CircleStop,
}
const OWN_ICONS: Record<ElementTool, LucideIcon> = { words: Pencil, look: SlidersHorizontal, photos: Images, graphics: RefreshCw, acrylic: SquareStack, finish: Sparkles, motion: Play }

interface PhoneEditorProps {
  playhead: Playhead
  playing: boolean
  onPlaying: (playing: boolean) => void
  /** The end of a travel that the fingers on the page set. */
  posing?: Posing
  onPosing: (posing: Posing | undefined) => void
  /** The page's name, with its menu. */
  title: ReactNode
  exportMenu: ReactNode
  canvas: ReactNode
  /** What the library's parts take; the phone says which is on show. */
  library: LibraryProps
  /** The chosen element. */
  element?: ResolvedElement
  onSelect: (id: string | undefined) => void
  guides: boolean
  onGuides: (on: boolean) => void
  /** The page as it was when it was opened. */
  opened: AxisPage
  /** The chosen words are asked for by a double tap. */
  wording: boolean
  onWorded: () => void
  onUndo?: () => void
  onRedo?: () => void
  onDuplicate: () => void
  onRemove: () => void
  /** Notices and dialogs. */
  children?: ReactNode
}

/** A tool that is open: for which element, and the page to go back to when it is given up. */
interface Open {
  tool: PhoneTool
  element?: string
  before: AxisPage
  /** The settings of the chosen kind are open, a layer over the kinds: the page as it was before them. */
  settings?: AxisPage
  /** The tool it was opened from, and goes back to. */
  back?: Open
}

/**
 * The layout editor on a phone: the page, under it the tools of the step it is at, or of what is chosen on it, and
 * the steps a poster is made in. A tool opens in their place and ends with a cross, which undoes it, or a tick.
 */
export function PhoneEditor({ playhead, playing, onPlaying, posing, onPosing, title, exportMenu, canvas, library, element, onSelect, guides, onGuides, opened, wording, onWorded, onUndo, onRedo, onDuplicate, onRemove, children }: PhoneEditorProps) {
  const { t } = useI18n()
  const { editor } = library
  const { root, preview, backTo, resolved } = editor
  const chosen = root.elements.find(({ id }) => id === element?.id)
  const loop = usePhoneLoop({ resolved, playhead, playing, onPlaying, posing, selected: chosen?.id })
  const [step, setStep] = useState<Step>(chosen ? stepOf(chosen) : 'layout')
  // A page a tool was opened on starts at that tool's settings.
  const [open, setOpen] = useState<Open | undefined>(chosen && { tool: 'look', element: chosen.id, before: root })

  // The step follows what is chosen, and an open tool goes with it or closes.
  const [seen, setSeen] = useState(chosen?.id)
  if (seen !== chosen?.id) {
    setSeen(chosen?.id)
    if (chosen && !staysAt(step)) setStep(stepOf(chosen))
    const next = open && toolAfter(open.tool, chosen, root)
    // What was only just put on the page goes again with the cross.
    const added = open && chosen && !open.before.elements.some(({ id }) => id === chosen.id)
    if (open) setOpen(next && { tool: next, element: chosen?.id, before: added || next === 'layers' ? open.before : root })
  }
  if (wording && element?.kind === 'text' && open?.tool !== 'words') setOpen({ tool: 'words', element: element.id, before: open?.before ?? root })
  const worded = useRef(onWorded)
  useEffect(() => {
    worded.current = onWorded
  })
  useEffect(() => {
    if (wording) worded.current()
  }, [wording])

  // The grid shows while it is what is worked on, and is then as it was, unless a hand said otherwise.
  const wish = useRef(guides)
  const guide = useRef(onGuides)
  useEffect(() => {
    guide.current = onGuides
  })
  const gridding = step === 'grid'
  useEffect(() => {
    if (!gridding) return
    guide.current(true)
    return () => guide.current(wish.current)
  }, [gridding])
  function showGuides(on: boolean) {
    wish.current = on
    onGuides(on)
  }

  /** Which part of the chosen element's movement is open; until a hand says, the one it has. */
  const [asked, setAsked] = useState<{ id: string; part: MotionPart }>()
  const [end, setEnd] = useState<End>('from')
  const part = asked && asked.id === chosen?.id ? asked.part : resolved && chosen ? partOf(resolved.timeline, chosen.id) : 'in'
  const timeline = resolved?.timeline
  const moves = !!timeline?.tracks.length
  const inMotion = open ? open.tool === 'motion' || (STEP_TOOLS.motion as readonly PhoneTool[]).includes(open.tool) : step === 'motion'
  // The loop is only seen from its own step.
  const pause = useRef(loop.pause)
  useEffect(() => {
    pause.current = loop.pause
  })
  useEffect(() => {
    if (!inMotion) pause.current()
  }, [inMotion])

  const start = (tool: PhoneTool) => {
    if (tool === 'motion') {
      setAsked(undefined)
      setEnd('from')
    }
    loop.pause()
    setOpen({ tool, element: chosen?.id, before: root })
  }
  /** From the settings of a kind back to the kinds, and from a tool back to where it was opened. */
  const leave = () => setOpen(open?.settings ? { ...open, settings: undefined } : open?.back)
  function finish() {
    leave()
    if (!inMotion || open?.settings || open?.back) return
    if (moves) loop.play()
    else loop.pause()
  }
  function openMotion(id: string, part?: MotionPart) {
    setAsked(part && { id, part })
    if (id === chosen?.id) setOpen({ tool: 'motion', element: id, before: root })
    else {
      setOpen({ tool: 'motion', before: root })
      onSelect(id)
    }
  }
  const sweeps = !!timeline && !!findTrack(timeline, LIGHT_TARGET)
  function act(what: Act) {
    if (!resolved || !timeline) return
    if (what === 'still') {
      loop.pause()
      editor.edit((now) => stillPage(now, resolved))
      return
    }
    const next = what === 'enter' ? enterAll(resolved) : sweeps ? removeTrack(timeline, LIGHT_TARGET) : sweepLight(timeline)
    editor.edit((now) => setTimeline(now, next))
    if (next.tracks.length) loop.play()
    else loop.pause()
  }
  /** What the curve is looked at on: the movement it was opened from, or the whole loop. */
  function curveSpan() {
    if (!timeline || !chosen || !open?.back) return undefined
    const { a, b } = (part === 'own' ? travelOf(timeline, chosen.id) : wayOf(timeline, chosen.id, part))?.segment ?? {}
    return a === undefined || b === undefined ? undefined : ([a, b] as const)
  }
  function giveUp() {
    const before = open?.settings ?? open?.before
    loop.pause()
    leave()
    if (!before || before === root) return
    if (chosen && !before.elements.some(({ id }) => id === chosen.id)) onSelect(undefined)
    backTo(before)
  }

  const settling = !!open?.settings
  /** A step back from before the settings were opened is about the kinds again. */
  function stepBack() {
    if (open?.settings === root) leave()
    onUndo?.()
  }
  // The hand's place goes with the layer: to the settings, and back to the kind they are of.
  const sheet = useRef<HTMLElement>(null)
  const settled = useRef(settling)
  useEffect(() => {
    if (settled.current === settling) return
    settled.current = settling
    const to = settling ? sheet.current : sheet.current?.querySelector<HTMLElement>('.library-grid--kinds [aria-pressed="true"]')
    to?.focus({ preventScroll: true })
  }, [settling])
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const kinds = useMemo<KindLayer>(
    () => ({
      at: settling ? 'settings' : 'kinds',
      open: () => setOpen((now) => now && { ...now, settings: root }),
      close: () => setOpen((now) => now && { ...now, settings: undefined }),
      slot,
    }),
    [settling, slot, root],
  )

  const nameOf = (tool: PhoneTool) => (tool === 'layers' ? t('page.layers') : open?.element && tool in OWN_ICONS ? t(`phone.own.${tool as ElementTool}`) : t(`phone.tool.${tool as PageTool}`))
  const layering = open?.tool === 'layers'
  const { width, height } = RATIO_SIZES[root.canvas ?? '4:5']

  return (
    <AppView
      layout="phone"
      className="layout-editor phone-editor"
      topBar={
        <div className="phone-bar phone-bar--page">
          <Button variant="ghost" tone="muted" size="icon" aria-label={t('phone.back')} render={<a href={HOME_HREF} />}>
            <ChevronLeft aria-hidden />
          </Button>
          <div className="phone-bar__title">{title}</div>
          <div className="phone-bar__actions">
            {exportMenu}
          </div>
        </div>
      }
    >
      <div className="phone-editor__body">
        <div className="phone-view" data-narrow={(!layering && width / height <= 0.8) || undefined}>
          <div className="phone-editor__stage editor-canvas layout-view" data-layers={layering || undefined}>
            {canvas}
            {layering ? (
              <PhoneLayers
                editor={editor}
                selected={chosen?.id}
                onSelect={onSelect}
                onPaper={() => {
                  onSelect(undefined)
                  setStep('paper')
                  setOpen({ tool: 'paper', before: root })
                }}
              />
            ) : null}
            {children}
          </div>
          <div className="phone-strip">
            <span>
              <Button variant="ghost" tone="muted" size="icon" aria-label={t('page.undo')} disabled={!onUndo} onClick={stepBack}>
                <Undo2 aria-hidden />
              </Button>
              <Button variant="ghost" tone="muted" size="icon" aria-label={t('page.redo')} disabled={!onRedo} onClick={onRedo}>
                <Redo2 aria-hidden />
              </Button>
            </span>
            <span className="phone-strip__looks">
              <Button variant="ghost" tone={guides ? undefined : 'muted'} size="icon" aria-label={t('page.guides')} aria-pressed={guides} onClick={() => showGuides(!guides)}>
                <Grid3x3 aria-hidden />
              </Button>
              <CompareButton disabled={root === opened} onHold={(on) => (on ? preview(() => opened) : preview())} />
              <Button variant="ghost" tone={layering ? undefined : 'muted'} size="icon" aria-label={t('page.layers')} aria-pressed={layering} disabled={!root.elements.length} onClick={() => (layering ? setOpen(undefined) : start('layers'))}>
                <Layers aria-hidden />
              </Button>
            </span>
          </div>
        </div>
        {inMotion && resolved ? <LoopBar page={resolved} playhead={playhead} loop={loop} selected={chosen?.id} /> : null}
        {/* The setting that matters most for the chosen kind. */}
        <div ref={setSlot} className="phone-main editor-column" />
        {open ? (
          <section ref={sheet} tabIndex={-1} className="phone-tool-sheet" aria-label={settling ? t('phone.settings', { name: nameOf(open.tool) }) : nameOf(open.tool)} data-a63-ground="base">
            {layering ? (
              <LayerTools editor={editor} selected={chosen?.id} onDuplicate={onDuplicate} onRemove={onRemove} />
            ) : (
              <div key={`${open.tool} ${open.element}`} className="phone-sheet__scroll editor-column library">
                <FieldRows value>
                  <KindLayerContext value={kinds}>
                    {open.tool === 'motion' && element ? (
                      <ElementMotion
                        editor={editor}
                        loop={loop}
                        element={element}
                        part={part}
                        onPart={(next) => {
                          loop.pause()
                          setAsked({ id: element.id, part: next })
                        }}
                        end={end}
                        onEnd={setEnd}
                        onCurve={() => setOpen({ tool: 'curve', element: open.element, before: root, back: open })}
                        onPosing={onPosing}
                      />
                    ) : (
                      <ToolPart tool={open.tool} library={library} element={element} playhead={playhead} loop={loop} span={curveSpan()} onMotion={openMotion} />
                    )}
                  </KindLayerContext>
                </FieldRows>
              </div>
            )}
            <div className="phone-sheet__foot">
              <Button variant="ghost" tone="muted" size="icon" aria-label={t('phone.cancel')} onClick={giveUp}>
                <X aria-hidden />
              </Button>
              <h2>{settling ? t('phone.settings', { name: nameOf(open.tool) }) : nameOf(open.tool)}</h2>
              <Button variant="ghost" size="icon" aria-label={t('phone.done')} onClick={finish}>
                <Check aria-hidden />
              </Button>
            </div>
          </section>
        ) : (
          <div className="phone-dock" data-a63-ground="base">
            <div key={chosen?.id ?? step} className="phone-tools" role="group" aria-label={chosen ? t('page.settings') : t('phone.tools')}>
              {chosen ? (
                <>
                  {toolsFor(chosen, root, step).map((tool) => (
                    <ToolButton key={tool} icon={OWN_ICONS[tool]} label={t(`phone.own.${tool}`)} onClick={() => start(tool)} />
                  ))}
                  <ToolButton icon={Copy} label={t('page.duplicate')} onClick={onDuplicate} />
                  <ToolButton icon={Trash2} label={t('page.delete')} onClick={onRemove} />
                </>
              ) : (
                (STEP_TOOLS[step] as readonly PageTool[]).map((tool) =>
                  // Only something that shines has a light to move.
                  tool === 'sweep' && !sweeps && !(resolved && shines(resolved)) ? null : (
                    <ToolButton
                      key={tool}
                      icon={PAGE_ICONS[tool]}
                      label={t(tool === 'sweep' && sweeps ? 'phone.tool.sweep.stop' : `phone.tool.${tool}`)}
                      disabled={step === 'motion' && (tool === 'enter' ? !root.elements.length : tool !== 'sweep' && !moves)}
                      onClick={() => (isAct(tool) ? act(tool) : start(tool))}
                    />
                  ),
                )
              )}
            </div>
            <Tabs
              value={step}
              onValueChange={(next) => setStep(next as Step)}
            >
              <TabsList variant="underline" className="phone-steps" aria-label={t('phone.steps')}>
                {STEPS.map((id) => (
                  // The step of what is chosen is the current one already: a tap on it is for the step's own tools.
                  <TabsTab key={id} value={id} className="phone-step" onClick={() => onSelect(undefined)}>
                    {t(`phone.step.${id}`)}
                  </TabsTab>
                ))}
              </TabsList>
            </Tabs>
          </div>
        )}
      </div>
    </AppView>
  )
}

function ToolButton({ icon: Icon, label, pressed, disabled, onClick }: { icon: LucideIcon; label: string; pressed?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <Button variant="ghost" tone={pressed ? undefined : 'muted'} className="phone-tool" aria-pressed={pressed} disabled={disabled} onClick={onClick}>
      <span className="phone-tool__body">
        <Icon aria-hidden />
        {label}
      </span>
    </Button>
  )
}

/** Shows the page as it was for as long as it is held. */
function CompareButton({ disabled, onHold }: { disabled: boolean; onHold: (on: boolean) => void }) {
  const { t } = useI18n()
  const hold = useRef(onHold)
  useEffect(() => {
    hold.current = onHold
  })
  // Gone while it is held, it lets go.
  useEffect(() => () => hold.current(false), [])
  return (
    <Button
      variant="ghost"
      tone="muted"
      size="icon"
      className="phone-compare"
      disabled={disabled}
      aria-label={t('phone.compare')}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        onHold(true)
      }}
      onPointerUp={() => onHold(false)}
      onPointerCancel={() => onHold(false)}
      onKeyDown={({ key }) => {
        if (key === ' ' || key === 'Enter') onHold(true)
      }}
      onKeyUp={() => onHold(false)}
      onBlur={() => onHold(false)}
      onContextMenu={(event) => event.preventDefault()}
    >
      <SquareSplitHorizontal aria-hidden />
    </Button>
  )
}

/** One place up or down, or all the way, and what else a layer has. */
function LayerTools({ editor: { page, inside, edit }, selected, onDuplicate, onRemove }: { editor: LayoutEditor; selected?: string; onDuplicate: () => void; onRemove: () => void }) {
  const { t } = useI18n()
  const ids = elementsOn(page, inside.side).map(({ id }) => id)
  const at = selected === undefined ? -1 : ids.indexOf(selected)
  const last = ids.length - 1
  const { hidden, locked } = (selected !== undefined && page.overrides?.[selected]) || {}
  const to = (place: number) => () => edit((now) => moveElement(now, selected!, place, elementsOn(now, inside.side).map(({ id }) => id)))
  const none = at < 0
  return (
    <div className="phone-tools" role="group" aria-label={t('page.layers')}>
      <ToolButton icon={ArrowUp} label={t('page.nearer')} disabled={none || at === last} onClick={to(at + 1)} />
      <ToolButton icon={ArrowDown} label={t('page.farther')} disabled={at <= 0} onClick={to(at - 1)} />
      <ToolButton icon={ArrowUpToLine} label={t('phone.layers.top')} disabled={none || at === last} onClick={to(last)} />
      <ToolButton icon={ArrowDownToLine} label={t('phone.layers.bottom')} disabled={at <= 0} onClick={to(0)} />
      <ToolButton icon={hidden ? Eye : EyeOff} label={t(hidden ? 'page.show' : 'page.hide')} disabled={none} onClick={() => edit((now) => patchOverride(now, selected!, { hidden: hidden ? undefined : true }))} />
      <ToolButton icon={locked ? LockOpen : Lock} label={t(locked ? 'page.unlock' : 'page.lock')} disabled={none} onClick={() => edit((now) => patchOverride(now, selected!, { locked: locked ? undefined : true }))} />
      <ToolButton icon={Copy} label={t('page.duplicate')} disabled={none} onClick={onDuplicate} />
      <ToolButton icon={Trash2} label={t('page.delete')} disabled={none} onClick={onRemove} />
    </div>
  )
}

function ToolPart({ tool, library, element, playhead, loop, span, onMotion }: { tool: PhoneTool; library: LibraryProps; element?: ResolvedElement; playhead: Playhead; loop: PhoneLoop; span?: readonly [number, number]; onMotion: (id: string, part?: MotionPart) => void }) {
  const { editor, uploads, onSelect } = library
  switch (tool) {
    case 'words':
      return element?.kind === 'text' ? (
        <div className="phone-sheet__words">
          <WordsField key={element.id} id="phone-words" editor={editor} element={element.id} text={element.text.text} />
        </div>
      ) : null
    case 'look':
      return element ? <LookPanel editor={editor} element={element} uploads={uploads} playhead={playhead} /> : null
    case 'finish':
      return element ? <FinishPanel editor={editor} element={element} playhead={playhead} /> : null
    case 'acrylic':
      return element?.kind === 'shape' ? <AcrylicPanel editor={editor} element={element} playhead={playhead} /> : <AcrylicSheets editor={editor} onAdded={onSelect} />
    case 'photos':
    case 'graphics':
    case 'text':
      return <LibraryPart {...library} tab={tool} />
    case 'palettes':
      return <PalettesPanel editor={editor} />
    case 'ratio':
      return <RatioPart editor={editor} />
    case 'grid':
    case 'margin':
    case 'bleed':
      return <GridPanel editor={editor} part={tool} />
    case 'generate':
      return <GeneratePanel editor={editor} />
    case 'paper':
      return <PaperPanel editor={editor} />
    case 'wear':
      return <WearPanel editor={editor} />
    case 'fold':
      return <FoldPanel editor={editor} playhead={playhead} onFold={library.onFold} />
    case 'sheetFinish':
      return <SheetFinishPanel editor={editor} playhead={playhead} />
    case 'effects':
      return <EffectsPanel editor={editor} playhead={playhead} />
    case 'separation':
      return <SeparationPanel editor={editor} />
    case 'cards':
      return <GraphicsPanel {...library} only={CARD_TOOLS} />
    case 'stickers':
      return <GraphicsPanel {...library} only={STICKER_TOOLS} />
    case 'sheets':
      return <SheetsPanel editor={editor} onAdded={onSelect} />
    case 'film':
      return <FilmPanel editor={editor} />
    case 'order':
      return <OrderPart editor={editor} loop={loop} onOpen={onMotion} />
    case 'curve':
      return <CurvePart editor={editor} loop={loop} span={span} />
    case 'length':
      return <LengthPart editor={editor} loop={loop} />
    default:
      return null
  }
}

function RatioPart({ editor: { page, resolved, edit } }: { editor: LayoutEditor }) {
  const { t } = useI18n()
  return (
    <div className="library-panel">
      <div className="library-grid" role="group" aria-label={t('page.ratio')}>
        {RATIO_IDS.map((ratio) => {
          const { width, height } = RATIO_SIZES[ratio]
          // eslint-disable-next-line atom63/no-inline-style -- the shape of the page, as a custom property
          return <MediaTile key={ratio} size="sm" label={ratio} pressed={ratio === resolved?.canvas} onPressedChange={() => edit(regrid(ratio, page.grid))} media={<span className="phone-ratio" style={{ '--ratio': width / height } as CSSProperties} aria-hidden><span /></span>} />
        })}
      </div>
    </div>
  )
}
