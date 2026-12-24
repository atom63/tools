import { toast } from '@atom63/ui-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ParameterValue } from '../engine/parameterSchema'
import { downloadBlob, exportSvgBundle } from '../io/export'
import { encodeLoop } from '../io/video'
import { useI18n } from '../i18n/context'
import { renderOutput } from '../render/outputs'
import { isAbort, renderPool } from '../render/pool'
import { tools as toolDefinitions } from '../tools'
import { applyCamera } from '../tools/camera'
import { cropKey } from '../tools/image/crop'
import { getToolImageInfo, registerToolImageInfo, toolImageInfo } from '../tools/image/store'
import { composeUiFrame, UI_FRAME } from '../tools/loopChrome'
import { buildToolRequest, defaultToolInputs, defaultToolParameters } from '../tools/request'
import { defaultRatio, toolRatios, type RatioId } from '../tools/ratios'
import { normalizeSeed } from '../tools/seed'
import {
  emptyTimeline,
  evaluateTimeline,
  findTrack,
  frameCount,
  frameTime,
  keyAt,
  CAMERA_TRACK,
  SEED_TRACK,
  setKey,
  videoSize,
  type Timeline as TimelineModel,
} from '../tools/timeline'
import { LAYOUT_PREFIX } from '../tools/layout/layer'
import type { ToolDefinition, ToolPreset } from '../tools/types'
import type { ExportScale } from '../lib/exportScales'
import { keepUpload, restoreUploads } from '../lib/keptUploads'
import type { Version } from '../lib/versions'
import { exportConfig, readConfigFile, type ImportedSidecar } from '../config/sidecar'
import { laysType } from '../layout-editor/typedConfig'
import { refFromKey } from '../config/resolve'
import { withExtension } from '../page/photos'
import type { ConfigOutput, ImageRef } from '../config/types'
import type { ConfigState } from '../config/write'
import type { OpenedConfig } from '../workspace/load'
import { besideConfig, configName, relativeTo, writeFile, writeOut } from '../workspace/api'
import { svgToPngBlob } from '../engine/rasterize'
import { loadFrameFontCss } from '../lib/frameFonts'
import type { UploadChoice } from '../components/ImageInput'
import type { KeyState } from '../components/KeyButton'
import type { LoopFrameStyle } from '../components/LoopExport'
import { usePlayhead, type LoopRange } from './usePlayhead'
import { useToolOutput, useToolPrepare } from './useToolRender'
import { readSeparation, type SeparationSettings } from '../separation/settings'
import type { SeparationOptions } from '../separation/separate'
import { separatedFrameSvg, separateSvg } from '../separation/browser'
import { useSeparationPreview } from '../separation/useSeparationPreview'



/** Reads a numeric input value, falling back when it is missing or not a number. */
export function numberOr(raw: string | undefined, fallback: number) {
  const value = raw === undefined || raw === '' ? Number.NaN : Number(raw)
  return Number.isFinite(value) ? value : fallback
}

function presetState(tool: ToolDefinition, preset?: ToolPreset) {
  return {
    inputs: { ...defaultToolInputs(tool), ...preset?.inputs },
    parameters: { ...defaultToolParameters(tool), ...preset?.parameters } as Record<string, ParameterValue>,
  }
}

export interface ToolSessionOptions {
  /** Tool to open first, e.g. picked in the index or named in the URL. */
  initialToolId?: string
  /** Seed to open with, from the URL. */
  initialSeed?: number
  /** Preset to open with, from the URL; the tool's first preset otherwise. */
  initialPreset?: string
  /** Told which tool is open, so the URL and the last-tool memory follow it. */
  onToolChange?: (toolId: string) => void
  /** Takes a dropped configuration that lays type over its picture, which the tool page does not edit. */
  onTyped?: (config: ImportedSidecar) => void
  /** A configuration of the local workspace: photos and exports go into its folder instead of the browser. */
  configPath?: string
}

/**
 * Everything a tool page holds and does, apart from how it is laid out: the tool and its
 * settings, the seed and timeline, rendering, playback, uploads and exports. `ToolPage` lays it out.
 */
export function useToolSession({ initialToolId, initialSeed, initialPreset, onToolChange, onTyped, configPath }: ToolSessionOptions) {
  const i18n = useI18n()
  const { t: tr } = i18n
  // The tools in the current language: same ids, values and engines, translated labels.
  const tools = toolDefinitions.map(i18n.tool)
  const [toolId, setToolId] = useState(() => tools.find((item) => item.id === initialToolId)?.id ?? tools[0].id)
  const tool = tools.find((item) => item.id === toolId) ?? tools[0]
  const firstPreset = tool.presets.find((preset) => preset.id === initialPreset) ?? tool.presets[0]
  const [state, setState] = useState(() => presetState(tool, firstPreset))
  const [seed, setSeed] = useState(() => Math.max(1, Math.round(initialSeed ?? 1) || 1))
  const [isExporting, setIsExporting] = useState(false)
  const [timeline, setTimeline] = useState<TimelineModel>(() => emptyTimeline())
  // The preset last applied, so its card can say the picture was edited since.
  const [lastPresetId, setLastPresetId] = useState<string | undefined>(() => firstPreset?.id)
  const [frame, setFrame] = useState(0)
  const [playing, setPlaying] = useState(false)
  /** A stretch of the loop the preview plays over and over (I / O); the export ignores it. */
  const [loopRange, setLoopRange] = useState<LoopRange>()
  const [selectedKey, setSelectedKey] = useState<{ target: string; t: number }>()
  const [frameStyle, setFrameStyle] = useState<LoopFrameStyle>('clean')
  /** Spot separation (an output setting); null = off. */
  const [separation, setSeparation] = useState<SeparationSettings | null>(null)
  const [loopProgress, setLoopProgress] = useState<{ done: number; total: number }>()
  const [loopMessage, setLoopMessage] = useState<string>()
  const loopAbort = useRef<AbortController | undefined>(undefined)
  const [frameFontCss, setFrameFontCss] = useState<string>()
  const [uploads, setUploads] = useState<UploadChoice[]>([])
  const [upload, setUpload] = useState<{ busy: boolean; error?: string }>({ busy: false })
  const [stageDrop, setStageDrop] = useState(false)
  const [exportScale, setExportScale] = useState<ExportScale>(2)
  const [chosenRatio, setRatio] = useState<RatioId>(() => defaultRatio(tool))
  const imageInput = tool.inputs.find((input) => input.kind === 'image')
  // Type is set in the layout editor; a file that has some still draws with it here.
  const isLayout = (id: string) => id.startsWith(LAYOUT_PREFIX)
  const toolInputs = tool.inputs.filter((input) => !isLayout(input.id))
  const toolParameters = tool.parameters.filter((parameter) => !isLayout(parameter.id))

  // The With UI frames embed Geist so the DS type survives rasterisation; system fonts until it loads.
  useEffect(() => {
    if (frameStyle === 'clean' || frameFontCss) return
    let cancelled = false
    loadFrameFontCss()
      .then((css) => {
        if (!cancelled) setFrameFontCss(css)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [frameStyle, frameFontCss])

  // Uploads this browser kept decode again after a reload; until they are in, a picture that
  // uses one waits (the stage says "loading"), then a photo that did not come back falls back.
  const [uploadsRestored, setUploadsRestored] = useState(false)
  const toolRef = useRef(tool)
  useEffect(() => {
    toolRef.current = tool
  })
  useEffect(() => {
    let cancelled = false
    void restoreUploads().then((restored) => {
      if (cancelled) return
      const shown = toolRef.current
      const fallBack = (inputs: Record<string, string>) => {
        const lost = shown.inputs.filter((input) => input.kind === 'image' && !getToolImageInfo(inputs[input.id]))
        return lost.length === 0 ? inputs : { ...inputs, ...Object.fromEntries(lost.flatMap((input) => [[input.id, input.defaultValue], [cropKey(input.id), '']])) }
      }
      setState((currentState) => {
        const inputs = fallBack(currentState.inputs)
        return inputs === currentState.inputs ? currentState : { ...currentState, inputs }
      })
      setUploads((current) => [...current, ...restored.filter((item) => !current.some((known) => known.key === item.key))].slice(0, 5))
      setUploadsRestored(true)
    })
    return () => {
      cancelled = true
    }
  }, [])

  // Assets load in the render worker; the stage says "loading" until they are in.
  const prepared = useToolPrepare(tool.id)
  const waitsForUpload = !uploadsRestored && [state.inputs].some((inputs) => Object.values(inputs).some((value) => value.startsWith('upload:') && !getToolImageInfo(value)))
  const ready = prepared.toolId === tool.id && !waitsForUpload
  const count = frameCount(timeline)
  const playhead = Math.min(frame, count - 1)
  const t = frameTime(timeline, playhead)
  const base = useMemo(() => ({ seed, parameters: state.parameters }), [seed, state.parameters])
  /** Seed, seed blend and parameters at the playhead: what the stage shows and what the panel reads. */
  const current = useMemo(() => evaluateTimeline(tool, timeline, base, t), [tool, timeline, base, t])

  /** The procedure's ratios, and the chosen one while the procedure offers it (its default otherwise). */
  const ratios = useMemo(() => toolRatios(tool), [tool])
  const ratio = ratios.includes(chosenRatio) ? chosenRatio : defaultRatio(tool)
  // Whenever the procedure changes, the choice settles on what it shows, so an unoffered ratio never comes back later.
  const [ratioToolId, setRatioToolId] = useState(tool.id)
  if (ratioToolId !== tool.id) {
    setRatioToolId(tool.id)
    if (ratio !== chosenRatio) setRatio(ratio)
  }
  const request = useMemo(
    () => buildToolRequest(tool, { seed: current.seed, seedBlend: current.seedBlend, inputs: state.inputs, parameters: current.parameters, premap: separation !== null, ratio }),
    [tool, current, state.inputs, separation, ratio],
  )
  // Rendered in a worker; the last picture stays up until the new one arrives. Assets only some
  // settings need (the serif faces) load in the worker before it draws.
  const rendered = useToolOutput(tool.id, request, ready)
  const output = rendered.output
  /** The picture through the camera at the playhead: what the stage, the grids and the exports show. */
  const framedSvg = useMemo(() => (output ? applyCamera(output.svg, current.camera) : undefined), [output, current.camera])
  const loadError = prepared.error ?? rendered.error

  const seedTrack = findTrack(timeline, SEED_TRACK)

  /** The request for frame `index` of the loop, as playback and the loop export render it. */
  function frameRequest(index: number) {
    const at = evaluateTimeline(tool, timeline, base, frameTime(timeline, index))
    return buildToolRequest(tool, { seed: at.seed, seedBlend: at.seedBlend, inputs: state.inputs, parameters: at.parameters, premap: separation !== null, ratio })
  }

  /** The stage's overprint preview, at canvas size. */
  const previewOptions = useMemo(() => (separation ? { palette: request.palette, settings: separation, seed, scale: 1 } : null), [separation, request.palette, seed])
  const separationPreview = useSeparationPreview(framedSvg, request.canvas.width, request.canvas.height, previewOptions)
  /** The picture places the photo, so separation maps it to the palette first and halftones it by default. */
  const hasPhoto = output ? /<image\b/.test(output.svg) : false

  /** Separation options at `scale` raster px per canvas px: the session's own seed, never a frame's, so a loop reads as one print. */
  function separationOptions(scale: number, palette = request.palette): SeparationOptions | null {
    return separation ? { palette, settings: separation, seed, scale } : null
  }

  // Playback follows the wall clock and drops frames the renderer cannot keep up with.
  const range = loopRange && loopRange.end < count && loopRange.end > loopRange.start ? loopRange : undefined
  usePlayhead(playing, playhead, count, timeline.fps, setFrame, range)
  /** The frame playback shows `step` frames after `index`, inside the loop range when there is one. */
  const after = (index: number, step: number) => (range ? range.start + ((index - range.start + step) % (range.end - range.start + 1)) : (index + step) % count)

  // While playing, the workers render the frames just ahead of the playhead, so it finds them
  // ready. Frames go to the shared output cache: the second time round the loop is all hits.
  const prefetchScene = useRef<{ key: string; controller: AbortController } | undefined>(undefined)
  useEffect(() => {
    const scene = JSON.stringify([tool.id, timeline, base, state.inputs, ratio])
    if (!playing || !ready || prefetchScene.current?.key !== scene) {
      prefetchScene.current?.controller.abort()
      prefetchScene.current = playing && ready ? { key: scene, controller: new AbortController() } : undefined
    }
    const active = prefetchScene.current
    if (!active) return
    const ahead = Math.min(count - 1, renderPool().parallelism * 3)
    for (let step = 1; step <= ahead; step += 1) {
      renderOutput(tool.id, frameRequest(after(playhead, step)), { lane: 1, signal: active.controller.signal }).catch(() => undefined)
    }
    // frameRequest reads tool, timeline, base, state.inputs and ratio, which the scene key covers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, ready, playhead, count, tool.id, timeline, base, state.inputs, ratio, range?.start, range?.end])
  useEffect(() => () => prefetchScene.current?.controller.abort(), [])

  function resetTimeline() {
    setTimeline(emptyTimeline())
    setFrame(0)
    setLoopRange(undefined)
    setSelectedKey(undefined)
  }

  function selectTool(next: ToolDefinition) {
    onToolChange?.(next.id)
    setToolId(next.id)
    setRatio(toolRatios(next).includes(ratio) ? ratio : defaultRatio(next))
    setPlaying(false)
    setLoopMessage(undefined)
    const nextState = presetState(next, next.presets[0])
    setState(nextState)
    resetTimeline()
    setLastPresetId(next.presets[0]?.id)
  }

  /**
   * A preset is current while the picture still holds its parameters and the inputs it sets; the one
   * applied last is edited once they drift.
   */
  function presetStatus(preset: ToolPreset): 'current' | 'edited' | undefined {
    const target = presetState(tool, preset)
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
    const matches =
      Object.entries(target.parameters).every(([id, value]) => same(value, state.parameters[id])) &&
      Object.entries(preset.inputs ?? {}).every(([id, value]) => same(value, state.inputs[id]))
    if (matches) return 'current'
    return preset.id === lastPresetId ? 'edited' : undefined
  }

  /** Puts an opened configuration's picture on the stage; the playhead stays where it is. */
  function showVersion(version: Version) {
    setLastPresetId(undefined)
    setState({ inputs: version.inputs, parameters: version.parameters })
    setSeed(version.seed)
    setTimeline(version.timeline)
    setLoopRange(undefined)
    setSelectedKey(undefined)
  }

  /** The configuration file on stage (local workspace): its own references, output and `t`, which the editor does not show. */
  const opened = useRef<{ refs: Record<string, ImageRef>; keys: Record<string, string>; output?: Partial<ConfigOutput>; t?: number }>(undefined)

  /** Puts a workspace configuration on the stage: its tool and its picture, keeping what it names for the next save. */
  function openConfiguration(file: OpenedConfig) {
    const output = { ...file.config.output, separation: readSeparation(file.config.output?.separation, []) }
    opened.current = { refs: file.refs, keys: file.keys, output, t: file.config.t }
    setSeparation(output.separation)
    if (file.tool.id !== tool.id) {
      setToolId(file.tool.id)
      setPlaying(false)
      setLoopMessage(undefined)
      setFrame(0)
    }
    setRatio(file.ratio)
    showVersion(file.version)
    setLastPresetId(file.tool.presets.some((preset) => preset.id === file.config.preset) ? file.config.preset : undefined)
  }

  /** The state a configuration file is written from: each photo as the file named it while it is still the one on stage. */
  function configurationState(): ConfigState & { preset?: string; output?: Partial<ConfigOutput> } {
    const texts: Record<string, string> = {}
    const images: Record<string, ImageRef> = {}
    for (const [id, value] of Object.entries(state.inputs)) {
      if (tool.inputs.some((input) => input.id === id && input.kind === 'image')) images[id] = opened.current?.keys[id] === value ? opened.current.refs[id] : refFromKey(value)
      else texts[id] = value
    }
    return { seed, t: opened.current?.t, texts, images, parameters: state.parameters, timeline, ratio, preset: lastPresetId, output: { ...opened.current?.output, separation } }
  }

  /**
   * Puts another configuration's still on an image input; the file names it by `ref` (`{ from }`).
   * A fresh render of the same configuration keeps the crop: only the picture behind it changed.
   */
  function chainImage(inputId: string, key: string, ref: ImageRef, options: { keepCrop?: boolean } = {}) {
    if (opened.current) {
      opened.current.keys = { ...opened.current.keys, [inputId]: key }
      opened.current.refs = { ...opened.current.refs, [inputId]: ref }
    }
    if (options.keepCrop) setInput(inputId, key)
    else chooseImage(inputId, key)
  }

  /** The `from` an image input renders, while its still is the one on stage. */
  function chainedFrom(inputId: string): string | undefined {
    const ref = opened.current?.refs[inputId]
    return ref && 'from' in ref && opened.current?.keys[inputId] === state.inputs[inputId] ? ref.from : undefined
  }

  /** Opens an export's JSON (an axis/1 configuration or an older sidecar): its tool and its picture. */
  async function importSidecar(file: File) {
    const imported = readConfigFile(await file.text(), tools)
    if (!imported) {
      toast.error(tr('sidecar.notOurs', { name: file.name }))
      return
    }
    if (onTyped && laysType(imported.version.parameters)) {
      onTyped(imported)
      return
    }
    if (imported.tool.id !== tool.id) selectTool(imported.tool)
    setRatio(imported.ratio)
    showVersion(imported.version)
    setSeparation(imported.separation)
    if (imported.lostUpload) toast.warning(tr('sidecar.lostUpload'))
    else toast.success(tr('sidecar.opened', { name: file.name }))
  }

  function applyPreset(preset?: ToolPreset) {
    const nextState = presetState(tool, preset)
    setState(nextState)
    resetTimeline()
    setLastPresetId(preset?.id)
  }

  /** A keyed parameter follows its key at the playhead (auto-key); a static one changes everywhere. */
  function setParameter(id: string, value: ParameterValue) {
    if (findTrack(timeline, id)) {
      setTimeline((currentTimeline) => setKey(currentTimeline, id, t, value))
      return
    }
    setState((currentState) => ({ ...currentState, parameters: { ...currentState.parameters, [id]: value } }))
  }

  /** Same rule for the seed: with a seed track, a new seed keys the playhead. */
  function changeSeed(next: number) {
    const value = normalizeSeed(next)
    if (seedTrack) setTimeline((currentTimeline) => setKey(currentTimeline, SEED_TRACK, t, value))
    else setSeed(value)
  }

  function setInput(id: string, value: string) {
    setState((currentState) => ({ ...currentState, inputs: { ...currentState.inputs, [id]: value } }))
  }

  /** A new photo starts uncropped: a crop framed for one picture rarely fits another. */
  function chooseImage(inputId: string, key: string) {
    setState((currentState) => ({ ...currentState, inputs: { ...currentState.inputs, [inputId]: key, [cropKey(inputId)]: '' } }))
  }

  async function handleUpload(file: File) {
    if (!imageInput) return
    if (!file.type.startsWith('image/')) {
      setUpload({ busy: false, error: tr('upload.notImage', { type: file.type || file.name }) })
      return
    }
    setUpload({ busy: true })
    try {
      // In a workspace the photo is stored beside the configuration first, and the file names it by its path.
      const stored = configPath ? (await writeFile(besideConfig(configPath, withExtension(file.name, file.type)), file)).path : undefined
      const image = await renderPool().decode(file)
      registerToolImageInfo(toolImageInfo(image))
      if (configPath && stored) {
        if (opened.current) {
          opened.current.keys = { ...opened.current.keys, [imageInput.id]: image.key }
          opened.current.refs = { ...opened.current.refs, [imageInput.id]: { file: relativeTo(configPath, stored) } }
        }
        chooseImage(imageInput.id, image.key)
        setUpload({ busy: false })
        return
      }
      void keepUpload(image.key, image.label, file)
      setUploads((current) => [{ key: image.key, label: image.label, href: image.href }, ...current.filter((item) => item.key !== image.key)].slice(0, 5))
      chooseImage(imageInput.id, image.key)
      setUpload({ busy: false })
    } catch (caught) {
      setUpload({ busy: false, error: caught instanceof Error ? caught.message : String(caught) })
    }
  }

  async function loopFrameSvg(index: number, signal: AbortSignal) {
    // Keep the workers busy a few frames ahead of the encoder; frames already played are cache hits.
    const ahead = renderPool().parallelism * 2
    for (let step = 1; step <= ahead && index + step < count; step += 1) {
      renderOutput(tool.id, frameRequest(index + step), { lane: 1, signal }).catch(() => undefined)
    }
    const at = evaluateTimeline(tool, timeline, base, frameTime(timeline, index))
    const frame = frameRequest(index)
    const out = await renderOutput(tool.id, frame, { lane: 1 })
    const framed = applyCamera(out.svg, at.camera)
    if (frameStyle === 'clean') {
      const size = videoSize(out.width, out.height)
      const options = separationOptions(size.width / out.width, frame.palette)
      return options ? separatedFrameSvg(framed, size.width, size.height, options) : framed
    }
    const options = separationOptions(1, frame.palette)
    const svg = options ? await separatedFrameSvg(framed, out.width, out.height, options) : framed
    return composeUiFrame({
      tool,
      svg,
      width: out.width,
      height: out.height,
      timeline,
      seed: at.seed,
      seedBlend: at.seedBlend,
      parameters: at.parameters,
      frameIndex: index,
      frameCount: count,
      mode: frameStyle === 'ui-dark' ? 'dark' : 'light',
      fontFaceCss: frameFontCss,
      seedLabel: tr('timeline.seedAxis'),
    })
  }

  async function handleLoopExport() {
    if (!ready) return
    setPlaying(false)
    setLoopMessage(undefined)
    const controller = new AbortController()
    loopAbort.current = controller
    const size = frameStyle !== 'clean' ? UI_FRAME : videoSize(request.canvas.width, request.canvas.height)
    setLoopProgress({ done: 0, total: count })
    try {
      const video = await encodeLoop({
        ...size,
        fps: timeline.fps,
        frameCount: count,
        signal: controller.signal,
        onProgress: (done) => setLoopProgress({ done, total: count }),
        frame: (index) => loopFrameSvg(index, controller.signal),
      })
      const animated = timeline.tracks.map((track) => (track.target === SEED_TRACK ? 'seed' : track.target === CAMERA_TRACK ? 'camera' : track.target.replace(/[^a-z0-9]+/gi, '-'))).join('+')
      const base = `tool_${tool.id}_loop_${animated}${frameStyle === 'clean' ? '' : frameStyle === 'ui-dark' ? '_ui-dark' : '_ui'}_${seed}`
      const done = tr('loop.done', { format: video.extension.toUpperCase(), codec: video.codec, width: size.width, height: size.height, size: (video.blob.size / 1024 / 1024).toFixed(1) })
      setLoopMessage(done)
      if (configPath) {
        // The configuration is the record; the video goes to out/ beside it.
        const written = await writeOut(configPath, video.extension === 'webm' ? 'webm' : 'mp4', video.blob)
        toast.success(tr('workspace.exported', { paths: written.path }))
        return
      }
      downloadBlob(video.blob, `${base}.${video.extension}`)
      const sidecar = exportConfig(tool, { seed, t: 0, inputs: state.inputs, parameters: state.parameters, timeline, ratio }, { preset: lastPresetId, output: { png: false, video: { format: 'mp4' }, separation } })
      downloadBlob(new Blob([JSON.stringify(sidecar, null, 2)], { type: 'application/json;charset=utf-8' }), `${base}.json`)
      toast.success(done)
    } catch (error) {
      if (isAbort(error)) {
        setLoopMessage(tr('loop.cancelled'))
      } else {
        const failed = tr('loop.failed', { error: error instanceof Error ? error.message : String(error) })
        setLoopMessage(failed)
        toast.error(failed)
      }
    } finally {
      loopAbort.current = undefined
      setLoopProgress(undefined)
    }
  }

  /** The picture showing now (its settings at the playhead) as a configuration without motion. */
  function stillConfig() {
    const { seed, parameters } = current
    return exportConfig(tool, { seed: Math.round(seed), t: 0, inputs: state.inputs, parameters, timeline: { ...timeline, tracks: [] }, ratio }, { preset: lastPresetId, output: {} })
  }

  async function handleExport() {
    if (!output) return
    setIsExporting(true)
    try {
      // The picture for exactly these settings, even if the stage still shows the previous one.
      const output = await renderOutput(tool.id, request, { lane: 0 })
      if (configPath) {
        const svg = applyCamera(output.svg, current.camera)
        const width = Math.round(output.width * exportScale)
        const height = Math.round(output.height * exportScale)
        const options = separationOptions(exportScale)
        const separated = options ? await separateSvg(svg, width, height, options) : undefined
        const png = separated ? separated.preview : await svgToPngBlob(svg, width, height)
        const written = await Promise.all([
          writeOut(configPath, 'png', png),
          writeOut(configPath, 'svg', new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })),
          ...(separated?.plates ?? []).map((plate) => writeOut(configPath, `plate-${plate.role}.png`, plate.png)),
        ])
        toast.success(tr('workspace.exported', { paths: written.map((item) => item.path).join(', ') }))
        return
      }
      const sidecar = exportConfig(tool, { seed, t, inputs: state.inputs, parameters: state.parameters, timeline, ratio }, { preset: lastPresetId, output: { png: { scale: exportScale }, svg: true, separation } })
      const primary = tool.inputs[0]
      const raw = primary ? (request.inputs[primary.id] ?? '') : ''
      const label =
        primary?.kind === 'image'
          ? raw.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '')
          : Array.from(raw)
              .map((char) => char.codePointAt(0)?.toString(16))
              .join('')
      const seedPart = request.seedBlend ? `${request.seed}-${request.seedBlend.to}-${Math.min(99, Math.max(1, Math.round(request.seedBlend.amount * 100)))}` : String(request.seed)
      const name = `tool_${tool.id}_${label || 'x'}_${seedPart}${exportScale === 2 ? '' : `@${exportScale}x`}`
      const svg = applyCamera(output.svg, current.camera)
      const options = separationOptions(exportScale)
      if (options) {
        const { preview, plates } = await separateSvg(svg, Math.round(output.width * exportScale), Math.round(output.height * exportScale), options)
        downloadBlob(preview, `${name}.png`)
        for (const plate of plates) downloadBlob(plate.png, `${name}.plate-${plate.role}.png`)
        downloadBlob(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), `${name}.svg`)
        downloadBlob(new Blob([JSON.stringify(sidecar, null, 2)], { type: 'application/json;charset=utf-8' }), `${name}.json`)
      } else {
        await exportSvgBundle(name, svg, output.width, output.height, sidecar, exportScale)
      }
    } catch (error) {
      toast.error(tr('workspace.exportFailed', { name: configPath ? configName(configPath) : tool.name, error: error instanceof Error ? error.message : String(error) }))
    } finally {
      setIsExporting(false)
    }
  }

  const missing = output?.stats.missingContainer === 1
  const missingImage = output?.stats.missingImage === 1
  const placeholder = `<svg xmlns="http://www.w3.org/2000/svg" width="${request.canvas.width}" height="${request.canvas.height}"><rect width="100%" height="100%" fill="${request.palette.background}" /></svg>`

  /** Keys every animated track at the playhead with the value it shows now (Shift+K). */
  function keyAll() {
    setTimeline((currentTimeline) =>
      currentTimeline.tracks.reduce((next, track) => {
        const value = track.target === SEED_TRACK ? current.seed : track.target === CAMERA_TRACK ? current.camera : current.parameters[track.target]
        return value === undefined || track.muted ? next : setKey(next, track.target, t, value)
      }, currentTimeline),
    )
  }

  /** Sets where the loop range starts (I) or ends (O) at the playhead; the other end stays if it still fits. */
  function markLoop(edge: 'start' | 'end') {
    setLoopRange((currentRange) => {
      const start = edge === 'start' ? playhead : currentRange && currentRange.start < playhead ? currentRange.start : 0
      const end = edge === 'end' ? playhead : currentRange && currentRange.end > playhead ? currentRange.end : count - 1
      return end > start ? { start, end } : undefined
    })
  }

  function togglePlay() {
    setPlaying((value) => !value)
  }

  const parameterKeyframes = {
    state: (id: string) => (findTrack(timeline, id) ? (keyAt(timeline, id, t) ? 'keyed' : 'animated') : 'none') as KeyState,
    onKey: (id: string) => setTimeline((currentTimeline) => setKey(currentTimeline, id, t, current.parameters[id])),
  }

  return {
    tools,
    tool,
    toolInputs,
    toolParameters,
    imageInput,
    state,
    seed,
    /** Sets the base seed directly (a link or back / forward), without keying a seed track. */
    setSeed: (next: number) => setSeed(Math.max(1, Math.round(next) || 1)),
    current,
    request,
    ratio,
    ratios,
    setRatio,
    ready,
    separation,
    setSeparation,
    separationPreview,
    hasPhoto,
    rendered,
    output,
    framedSvg,
    loadError,
    placeholder,
    missing,
    missingImage,
    timeline,
    setTimeline,
    count,
    playhead,
    setFrame,
    playing,
    setPlaying,
    togglePlay,
    loopRange: range,
    markLoop,
    clearLoop: () => setLoopRange(undefined),
    keyAll,
    selectedKey,
    setSelectedKey,
    seedTrack,
    changeSeed,
    selectTool,
    applyPreset,
    presetStatus,
    /** The parameters of the preset last applied. */
    presetParameters: tool.presets.find(({ id }) => id === lastPresetId)?.parameters,
    setParameter,
    setInput,
    chooseImage,
    parameterKeyframes,
    uploads,
    upload,
    handleUpload,
    stageDrop,
    setStageDrop,
    exportScale,
    setExportScale,
    isExporting,
    handleExport,
    stillConfig,
    frameStyle,
    setFrameStyle,
    loopProgress,
    loopMessage,
    handleLoopExport,
    cancelLoop: () => loopAbort.current?.abort(),
    showVersion,
    importSidecar,
    openConfiguration,
    configurationState,
    chainImage,
    chainedFrom,
  }
}

export type ToolSession = ReturnType<typeof useToolSession>
