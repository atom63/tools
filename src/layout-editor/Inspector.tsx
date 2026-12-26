import { ChevronLeft, Dices, Grid3x3, Unlink, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { ControlRow } from '../components/ControlRow'
import { FieldRows } from '../components/fieldRows'
import { SelectField, SwitchField, TextareaField, TextField } from '../components/fields'
import { KeyButton } from '../components/KeyButton'
import { ParameterControl } from '../components/ParameterPanel'
import { foldsOn, splitOf } from '../fold/fold'
import { useI18n } from '../i18n/context'
import { frameRect } from '../page/grid'
import { FRAME_RANGES, TEXT_DEFAULTS, TEXT_RANGES } from '../page/resolve'
import { FITS, SHAPE_FITS, type Fit, type Frame, type ResolvedElement, type ShapeFit } from '../page/types'
import { CAPTION_INPUT } from '../tools/annotation'
import { RATIO_SIZES } from '../tools/ratios'
import { MAX_SEED } from '../tools/seed'
import { AcrylicPanel } from './AcrylicPanel'
import { AlignPad } from './AlignPad'
import { patchElement, patchOverride, setFrame, type ElementPatch } from './document'
import { FinishPanel } from './FinishPanel'
import { freeFrame, onGrid, ownFrame, snapFrame } from './frames'
import { MovePanel } from './MovePanel'
import { PaletteChooser } from './PaletteChooser'
import { PanelHead } from './PanelHead'
import { PhotoPicker, type Uploads } from './PhotoPicker'
import type { Playhead } from './playhead'
import { Action, NumberInput, NumberRow, Reset, Section } from './rows'
import { SheetLook } from './SheetLook'
import { isFinished } from './sheets'
import { ShapeLook } from './ShapeLook'
import { SpanTrack } from './SpanTrack'
import { TextLook } from './TextLook'
import { useGraphic, type Graphic } from './useGraphic'
import type { LayoutEditor } from './useLayoutEditor'

type Text = Extract<ResolvedElement, { kind: 'text' }>
type Shape = Extract<ResolvedElement, { kind: 'shape' }>

interface InspectorProps {
  editor: LayoutEditor
  playhead: Playhead
  /** The chosen element. */
  element: ResolvedElement
  uploads: Uploads
  onClose: () => void
  /** In its bar, before the close. */
  action?: ReactNode
}

/** Everything that can be set on the chosen element. */
export function Inspector({ editor, playhead, element, uploads, onClose, action }: InspectorProps) {
  const { t, tool } = useI18n()
  return (
    <FieldRows value>
      <PanelHead title={element.kind === 'text' ? t('page.text') : element.kind === 'shape' ? t('page.shape') : element.kind === 'sheet' ? t('page.sheet') : tool(element.config.tool).name} close={t('page.settings.close')} onClose={onClose} action={action}>
        <X aria-hidden />
      </PanelHead>
      {/* Keyed, so a field's own state never carries over to another element. */}
      <div key={element.id}>
        <LookPanel editor={editor} element={element} uploads={uploads} playhead={playhead} keys />
        {/* Only the front of the page itself takes acrylic. */}
        {element.kind === 'shape' && isFinished(editor.inside) ? <AcrylicPanel editor={editor} element={element} playhead={playhead} /> : null}
        {/* A sheet is finished from the inside, and acrylic is not printed. */}
        {element.kind === 'sheet' || (element.kind === 'shape' && element.acrylic) ? null : <FinishPanel editor={editor} element={element} playhead={playhead} />}
        <PlacePanel editor={editor} element={element} />
        {/* A sheet's own page has no loop, and the back of a page stands still in it. */}
        {isFinished(editor.inside) ? <MovePanel editor={editor} element={element} playhead={playhead} /> : null}
      </div>
    </FieldRows>
  )
}

interface LookPanelProps extends Pick<InspectorProps, 'editor' | 'element' | 'uploads' | 'playhead'> {
  /** A keyframe button beside each number of a picture. */
  keys?: boolean
}

/** What the chosen element looks like, without its place and its movement. */
export function LookPanel({ editor, element, ...props }: LookPanelProps) {
  const { t } = useI18n()
  if (element.kind === 'text') return <TextPanel editor={editor} element={element} />
  if (element.kind === 'shape') return <ShapePanel editor={editor} element={element} />
  if (element.kind === 'sheet')
    return (
      <Section title={t('page.style')}>
        <SheetLook editor={editor} element={element} />
      </Section>
    )
  return <GraphicPanel editor={editor} element={element} {...props} />
}

function PlacePanel({ editor: { page, resolved, layers, edit, preview, setDraft }, element }: { editor: LayoutEditor; element: ResolvedElement }) {
  const { t } = useI18n()
  const { grid, canvas, fold } = resolved!
  const box = layers.find((layer) => layer.id === element.id)?.box
  const { id, align, anchor } = element
  const frame = page.overrides?.[id]?.frame ?? ownFrame(element)
  const place = (next: Frame, touched?: string) => edit((now) => setFrame(now, id, next), touched && `${id}:${touched}`)
  const whole = { x: 0, y: 0, w: RATIO_SIZES[canvas].width, h: RATIO_SIZES[canvas].height }
  return (
    <Section
      title={t('page.place')}
      action={
        frame ? (
          <Action label={onGrid(frame) ? t('page.leaveGrid') : t('page.toGrid')} onClick={() => place(onGrid(frame) ? freeFrame(grid, frame) : snapFrame(grid, frameRect(grid, frame)))}>
            {onGrid(frame) ? <Unlink aria-hidden /> : <Grid3x3 aria-hidden />}
          </Action>
        ) : undefined
      }
    >
      {element.kind === 'graphic' ? (
        <SwitchField
          id="layout-ground"
          label={t('page.ground')}
          description={t('page.groundHint')}
          checked={!frame}
          onChange={(on) =>
            edit((now) => (on ? patchElement(patchOverride(now, id, { frame: undefined, rotate: undefined }), id, { frame: undefined }) : setFrame(now, id, snapFrame(grid, whole))))
          }
        />
      ) : null}
      {frame && onGrid(frame)
        ? (['columns', 'rows'] as const).map((key) => (
            <div key={key} className="control-row control-row--track">
              <SpanTrack id={key} value={frame[key]} count={grid[key]} onDraft={(span) => setDraft(span && setFrame(page, id, { ...frame, [key]: span }))} onChange={(span) => place({ ...frame, [key]: span }, key)} />
            </div>
          ))
        : null}
      {frame && !onGrid(frame) ? (
        <>
          {([['position', 'x', 'y'], ['extent', 'w', 'h']] as const).map(([name, ...keys]) => (
            <ControlRow key={name} label={t(`page.${name}`)}>
              {keys.map((key) => (
                <NumberInput key={key} letter={key.toUpperCase()} id={`layout-${key}`} label={t(`page.${key}`)} value={Math.round(frame[key])} range={FRAME_RANGES[key]} onChange={(value) => place({ ...frame, [key]: value }, key)} />
              ))}
            </ControlRow>
          ))}
        </>
      ) : null}
      {frame ? (
        <ControlRow label={t('page.alignment')} className="control-row--pad">
          <AlignPad value={{ align, anchor }} onDraft={(stand) => preview(stand && ((now) => patchElement(now, id, stand)))} onChange={(stand) => edit((now) => patchElement(now, id, stand), `${id}:stand`)} />
        </ControlRow>
      ) : null}
      <SwitchField id="layout-overprint" label={t('page.overprint')} description={t('page.overprint.hint')} checked={!!element.overprint} onChange={(on) => edit((now) => patchElement(now, id, { overprint: on || undefined }))} />
      {fold ? (
        <SwitchField
          id="layout-split"
          label={t('page.split')}
          description={t(box && !splitOf(foldsOn(fold, element.side, RATIO_SIZES[canvas].height), box) ? 'page.split.none' : 'page.split.hint')}
          checked={!!element.split}
          onChange={(on) => edit((now) => patchElement(now, id, { split: on || undefined }))}
        />
      ) : null}
    </Section>
  )
}

/** What is set back with a text's style; its words, its size and its place stay. */
const STYLE = ['face', 'color', 'textOver', 'leading', 'tracking', 'vertical', 'outline'] as const

function TextPanel({ editor: { edit, preview, resolved }, element: { id, text } }: { editor: LayoutEditor; element: Text }) {
  const { t } = useI18n()
  const patch = (fields: ElementPatch, touched?: string) => edit((now) => patchElement(now, id, fields), touched && `${id}:${touched}`)
  return (
    <Section title={t('page.style')} action={<Reset label={t('page.styleReset')} shown={STYLE.some((key) => text[key] !== TEXT_DEFAULTS[key])} onClick={() => patch(Object.fromEntries(STYLE.map((key) => [key, undefined])))} />}>
      <TextLook id="layout" text={text} palette={resolved!.palette} onChange={patch} onPreview={(fields) => preview(fields && ((now) => patchElement(now, id, fields)))} />
      <NumberRow id="layout-leading" label={t('page.leading')} value={text.leading} range={TEXT_RANGES.leading} step={0.05} pace={0.01} home={TEXT_DEFAULTS.leading} onChange={(leading) => patch({ leading }, 'leading')} />
      <NumberRow id="layout-tracking" label={t('page.tracking')} value={text.tracking} range={TEXT_RANGES.tracking} step={10} pace={2} home={TEXT_DEFAULTS.tracking} onChange={(tracking) => patch({ tracking }, 'tracking')} />
      <SwitchField id="layout-vertical" label={t('page.vertical')} checked={text.vertical} onChange={(vertical) => patch({ vertical: vertical || undefined })} />
      <SwitchField id="layout-outline" label={t('page.outline')} checked={text.outline} onChange={(outline) => patch({ outline: outline || undefined })} />
    </Section>
  )
}

function ShapePanel({ editor, element: { id, fit } }: { editor: LayoutEditor; element: Shape }) {
  const { t } = useI18n()
  return (
    <Section title={t('page.style')}>
      <ShapeLook id="layout" editor={editor} shape={id} />
      <SelectField id="layout-fit" label={t('page.fit')} value={fit} options={SHAPE_FITS.map((item) => ({ value: item, label: t(`page.shape.fit.${item}`) }))} onChange={(value) => editor.edit((now) => patchElement(now, id, { fit: value as ShapeFit }))} />
    </Section>
  )
}

function GraphicPanel({ editor, element, uploads, playhead, keys }: Omit<LookPanelProps, 'element'> & { element: Graphic }) {
  const { t } = useI18n()
  const { config, fit } = element
  const graphic = useGraphic(editor, element, playhead)
  const { tool, patch, setInput, setParameter, parameters, palette, seed, setSeed, keyframes } = graphic
  return (
    <Section title={t('params.eyebrow')} action={<Reset label={t('presets.reset')} shown={graphic.changed} onClick={graphic.reset} />}>
      {tool.seedless ? null : (
        <ControlRow label={t('common.seed')} action={keys ? <KeyButton label={t('common.seed')} state={keyframes.state()} onClick={() => keyframes.onKey()} /> : undefined}>
          <NumberInput id="layout-seed" label={t('common.seed')} value={seed} range={[1, MAX_SEED]} onChange={setSeed} />
          <Action label={t('page.seed.previous')} disabled={seed <= 1} onClick={() => setSeed(seed - 1)}>
            <ChevronLeft aria-hidden />
          </Action>
          <Action label={t('tool.reshuffle')} onClick={graphic.reshuffle}>
            <Dices aria-hidden />
          </Action>
        </ControlRow>
      )}
      <ControlRow label={t('page.elementPalette')}>
        <PaletteChooser id="layout-element-palette" palette={palette} />
      </ControlRow>
      <SelectField id="layout-fit" label={t('page.fit')} value={fit} options={FITS.map((item) => ({ value: item, label: t(`page.fit.${item}`) }))} onChange={(value) => patch({ fit: value as Fit })} />
      {tool.inputs
        .filter((input) => !input.id.startsWith('layout.') && input.id !== CAPTION_INPUT.id)
        .map((input) =>
          input.kind === 'image' ? (
            <ControlRow key={input.id} label={input.label}>
              <PhotoPicker input={input} config={config} graphic={graphic} uploads={uploads} side="left" />
            </ControlRow>
          ) : input.multiline ? (
            <TextareaField key={input.id} id={`tool-input-${input.id}`} label={input.label} maxRows={14} value={config.texts[input.id] ?? ''} onChange={(value) => setInput(input.id, Array.from(value).slice(0, input.maxLength).join(''))} />
          ) : (
            <TextField key={input.id} id={`tool-input-${input.id}`} label={input.label} value={config.texts[input.id] ?? ''} onChange={(value) => setInput(input.id, Array.from(value).slice(-input.maxLength).join(''))} />
          ),
        )}
      {parameters.map((parameter) => (
        <ParameterControl key={parameter.id} parameter={parameter} value={graphic.valueOf(parameter.id) ?? parameter.defaultValue} home={graphic.home(parameter.id)} onChange={setParameter} keyframes={keys && keyframes.has(parameter.id) ? keyframes : undefined} />
      ))}
    </Section>
  )
}
