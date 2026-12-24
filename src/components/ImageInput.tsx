import { aspectStyle, rectStyle } from '../lib/cropStyle'
import { Button, Collapsible, CollapsibleContent, CollapsibleIndicator, CollapsibleTrigger } from '@atom63/ui-react'
import { Upload } from 'lucide-react'
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { preprocessLine } from '../tools/image/preprocess'
import { getToolImageInfo, SAMPLE_IMAGES, type ToolImageInfo } from '../tools/image/store'
import { CROP_ASPECTS, formatCropFrame, frameToRect, FULL_FRAME, isFullFrame, parseCropFrame, type CropAspectId, type CropFrame } from '../tools/image/crop'
import { DEFAULT_MASK_CHOKE, DEFAULT_MASK_DEFRINGE } from '../tools/request'
import { useI18n } from '../i18n/context'
import type { ToolImageInputDefinition } from '../tools/types'
import { SelectField, SliderField } from './fields'
import { draggingFiles, droppedImage, UPLOAD_ACCEPT } from '../lib/imageUpload'

export interface UploadChoice {
  key: string
  label: string
  href: string
}

interface ImageInputProps {
  input: ToolImageInputDefinition
  value: string
  tolerance: number
  /** Edge choke in analysis pixels. */
  choke: number
  /** Defringe strength 0..100. */
  defringe: number
  /** Encoded crop frame (see `src/tools/image/crop.ts`); empty = whole photo. */
  crop: string
  uploads: UploadChoice[]
  busy: boolean
  error?: string
  onUpload: (file: File) => void
  onChange: (key: string) => void
  onToleranceChange: (tolerance: number) => void
  onChokeChange: (choke: number) => void
  onDefringeChange: (defringe: number) => void
  onCropChange: (crop: string) => void
  /** Local workspace: the folder's other configurations, any of which can be this input instead of a photo. */
  configChoices?: { path: string; label: string }[]
  /** The configuration this input renders from (its folder path), or `NO_CONFIG`. */
  configValue?: string
  onConfigChoose?: (path: string) => void
}

/** The "From a configuration" choice that means none: the input is a photo or a sample. */
export const NO_CONFIG = '__none'

interface CropControlProps {
  id: string
  image: ToolImageInfo
  crop: string
  onChange: (crop: string) => void
}

/**
 * Crop as a creative control: aspect, zoom, and a drag on the original to choose what the tool
 * sees. Drags and zoom preview on the thumbnail at once and commit when the hand stops, because
 * every commit re-runs the subject mask.
 */
function CropControl({ id, image, crop, onChange }: CropControlProps) {
  const { t } = useI18n()
  const committed = parseCropFrame(crop)
  const [draft, setDraft] = useState<CropFrame>()
  const frame = draft ?? committed
  const rect = frameToRect(frame, image.width, image.height) ?? { x: 0, y: 0, w: 1, h: 1 }
  const drag = useRef<{ x: number; y: number; frame: CropFrame; box: DOMRect } | undefined>(undefined)
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => () => window.clearTimeout(timer.current), [])

  function commit(next: CropFrame, delay = 0) {
    setDraft(next)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      onChange(formatCropFrame(next))
      setDraft(undefined)
    }, delay)
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (isFullFrame(frame)) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { x: event.clientX, y: event.clientY, frame, box: event.currentTarget.getBoundingClientRect() }
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const start = drag.current
    if (!start) return
    const dx = (event.clientX - start.x) / start.box.width
    const dy = (event.clientY - start.y) / start.box.height
    setDraft({ ...start.frame, cx: Math.min(1, Math.max(0, start.frame.cx + dx)), cy: Math.min(1, Math.max(0, start.frame.cy + dy)) })
  }

  function onPointerUp() {
    if (!drag.current) return
    drag.current = undefined
    if (draft) commit(normalise(draft))
  }

  /** Keeps the stored centre where the rect actually is, so a drag past the edge does not stick. */
  function normalise(next: CropFrame): CropFrame {
    const r = frameToRect(next, image.width, image.height)
    return r ? { ...next, cx: r.x + r.w / 2, cy: r.y + r.h / 2 } : next
  }

  function nudge(dx: number, dy: number) {
    commit(normalise({ ...frame, cx: frame.cx + dx, cy: frame.cy + dy }))
  }

  return (
    <div className="crop-control">
      <div className="crop-control__head">
        <span className="meta-label">{t('crop.title')}</span>
        {!isFullFrame(frame) ? (
          <Button variant="ghost" tone="muted" onClick={() => commit(FULL_FRAME)}>
            {t('crop.full')}
          </Button>
        ) : null}
      </div>
      <div
        className="crop-control__preview"
        // eslint-disable-next-line atom63/no-inline-style -- runtime crop geometry as custom properties
        style={aspectStyle(image.width, image.height)}
        data-active={!isFullFrame(frame) || undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <img src={image.href} alt="" draggable={false} />
        {!isFullFrame(frame) ? (
          <div
            className="crop-control__rect"
            role="slider"
            tabIndex={0}
            aria-label={t('crop.position')}
            aria-valuetext={`${Math.round(rect.x * 100)}% ${Math.round(rect.y * 100)}%`}
            // eslint-disable-next-line atom63/no-inline-style -- runtime crop geometry as custom properties
            style={rectStyle(rect)}
            onKeyDown={(event) => {
              const step = event.shiftKey ? 0.1 : 0.02
              const keys: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
              const move = keys[event.key]
              if (!move) return
              event.preventDefault()
              nudge(move[0], move[1])
            }}
          />
        ) : null}
      </div>
      <SelectField
        id={`${id}-aspect`}
        label={t('crop.aspect')}
        value={frame.aspect}
        options={CROP_ASPECTS.map((item) => ({ value: item.id, label: item.id === 'free' ? t('crop.original') : item.label }))}
        onChange={(aspect) => commit(normalise({ ...frame, aspect: aspect as CropAspectId }))}
      />
      <SliderField
        id={`${id}-zoom`}
        label={t('crop.zoom')}
        name={t('crop.zoomName')}
        min={1}
        max={4}
        step={0.05}
        value={frame.zoom}
        format={(value) => `${value.toFixed(2)}×`}
        onChange={(zoom) => commit(normalise({ ...frame, zoom }), 220)}
        description={t('crop.hint')}
      />
    </div>
  )
}

export function ImageInput({
  input,
  value,
  tolerance,
  choke,
  defringe,
  crop,
  uploads,
  busy,
  error,
  onUpload,
  onChange,
  onToleranceChange,
  onChokeChange,
  onDefringeChange,
  onCropChange,
  configChoices,
  configValue,
  onConfigChoose,
}: ImageInputProps) {
  const { t, sample: sampleName } = useI18n()
  const [over, setOver] = useState(false)
  const choices = [
    ...uploads,
    ...SAMPLE_IMAGES.map((sample) => ({ key: sample.key, label: sampleName(sample.key, sample.label), href: `${import.meta.env.BASE_URL}${sample.thumb}` })),
  ]
  const current = getToolImageInfo(value)
  const fieldId = `tool-input-${input.id}`
  // Crop and the mask sliders are fine-tuning: folded away by default so the parameters sit near the top.
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const cropFrame = parseCropFrame(crop)
  const tuned = choke !== DEFAULT_MASK_CHOKE || defringe !== DEFAULT_MASK_DEFRINGE
  const advancedSummary = [
    isFullFrame(cropFrame) ? t('crop.wholeSummary') : t('crop.summary', { aspect: cropFrame.aspect === 'free' ? t('crop.original') : cropFrame.aspect }),
    tolerance === 0 ? t('mask.autoSummary') : t('mask.toleranceSummary', { tolerance }),
    ...(tuned ? [t('mask.tunedSummary')] : []),
  ].join(' · ')

  return (
    <div className="image-input">
      <span className="image-input__label" id={`${fieldId}-label`}>
        {input.label}
      </span>
      <div
        className="drop-zone"
        data-over={over || undefined}
        data-busy={busy || undefined}
        onDragOver={(event) => {
          if (!draggingFiles(event.dataTransfer)) return
          event.preventDefault()
          event.dataTransfer.dropEffect = 'copy'
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault()
          setOver(false)
          const file = droppedImage(event.dataTransfer)
          if (file) onUpload(file)
        }}
      >
        <Upload size={16} aria-hidden />
        <span className="drop-zone__title" id={`${fieldId}-prompt`}>{busy ? t('upload.reading') : over ? t('upload.release') : t('upload.prompt')}</span>
        <span className="drop-zone__formats" id={`${fieldId}-formats`}>{t('upload.formats')}</span>
        {/* eslint-disable-next-line atom63/no-raw-control -- file picker: the DS has no file input; this transparent input covers the drop zone */}
        <input
          id={fieldId}
          aria-labelledby={`${fieldId}-label ${fieldId}-prompt`}
          aria-describedby={`${fieldId}-formats`}
          type="file"
          accept={UPLOAD_ACCEPT}
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) onUpload(file)
            event.target.value = ''
          }}
        />
      </div>
      <div className="image-input__choices" role="listbox" aria-labelledby={`${fieldId}-label`}>
        {choices.map((choice) => (
          // eslint-disable-next-line atom63/no-raw-control -- media tile: a pressable picture; the DS has no image tile yet (P4 gap)
          <button
            key={choice.key}
            type="button"
            role="option"
            aria-selected={choice.key === value}
            className="image-input__thumb"
            title={choice.label}
            onClick={() => onChange(choice.key)}
          >
            <img src={choice.href} alt={choice.label} />
          </button>
        ))}
      </div>
      {current ? (
        <p className="preprocess-line" data-testid="preprocess-line">
          <strong>{sampleName(current.key, current.label)}</strong> · {preprocessLine(current, parseCropFrame(crop), { crop: t('crop.word'), mask: t('mask.word') })}
        </p>
      ) : (
        <p className="tool-description">{t('upload.empty')}</p>
      )}
      {error ? <p className="tool-warning">{t('upload.failed', { error })}</p> : null}
      {configChoices && onConfigChoose ? (
        <SelectField
          id={`workspace-from-${input.id}`}
          label={t('workspace.fromConfig')}
          value={configValue ?? NO_CONFIG}
          options={[{ value: NO_CONFIG, label: t('workspace.fromConfigNone') }, ...configChoices.map((choice) => ({ value: choice.path, label: choice.label }))]}
          onChange={onConfigChoose}
        />
      ) : null}
      <Collapsible className="image-input__advanced" open={advancedOpen} onOpenChange={setAdvancedOpen}>
        <CollapsibleTrigger render={<Button type="button" variant="ghost" tone="muted" size="sm" className="image-input__advanced-trigger" />}>
          <span>{t('mask.advanced')}</span>
          <span className="image-input__advanced-summary">{advancedSummary}</span>
          <CollapsibleIndicator />
        </CollapsibleTrigger>
        <CollapsibleContent className="image-input__advanced-body">
            {current ? <CropControl key={current.key} id={fieldId} image={current} crop={crop} onChange={onCropChange} /> : null}
            <SliderField
              id={`${fieldId}-tolerance`}
              label={t('mask.tolerance')}
              name={t('mask.toleranceName')}
              min={0}
              max={60}
              step={1}
              value={tolerance}
              format={(value) => (value === 0 ? t('common.auto') : String(value))}
              onChange={onToleranceChange}
              description={t('mask.toleranceHint')}
            />
            <SliderField
              id={`${fieldId}-choke`}
              label={t('mask.choke')}
              name={t('mask.chokeName')}
              min={0}
              max={4}
              step={0.5}
              value={choke}
              format={(value) => (value === 0 ? t('common.offValue') : `${value} px`)}
              onChange={onChokeChange}
              description={t('mask.chokeHint')}
            />
            <SliderField
              id={`${fieldId}-defringe`}
              label={t('mask.defringe')}
              name={t('mask.defringeName')}
              min={0}
              max={100}
              step={5}
              value={defringe}
              format={(value) => (value === 0 ? t('common.offValue') : `${value}%`)}
              onChange={onDefringeChange}
              description={t('mask.defringeHint')}
            />
        </CollapsibleContent>
      </Collapsible>
    </div>
  )
}
