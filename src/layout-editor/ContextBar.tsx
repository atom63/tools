import { Button, Popover, PopoverContent, PopoverTrigger } from '@atom63/ui-react'
import { Copy, Dices, Grid3x3, Trash2, VectorSquare } from 'lucide-react'
import type { ReactElement } from 'react'
import { SelectField } from '../components/fields'
import { Hint } from '../components/Hint'
import { ValueTrack } from '../components/ValueTrack'
import { useI18n } from '../i18n/context'
import { controlId } from '../lib/controlId'
import { formatRange } from '../lib/formatRange'
import { modifierLabel } from '../lib/keys'
import { pagePalettes } from '../page/resolve'
import type { ResolvedElement } from '../page/types'
import { FLAT } from '../shape/warp'
import { tools } from '../tools'
import { RATIO_IDS, RATIO_SIZES, type RatioId } from '../tools/ratios'
import { frameCount, snapTime } from '../tools/timeline'
import { patchElement, type ElementPatch } from './document'
import { PaletteChooser } from './PaletteChooser'
import { PaletteSwatch } from './PalettePicture'
import { PhotoPicker, type Uploads } from './PhotoPicker'
import { canPull, isPulled, setCorners } from './moves'
import { useFrame, type Playhead } from './playhead'
import { regrid } from './regrid'
import { ShapeLook } from './ShapeLook'
import { TextLook } from './TextLook'
import { SheetLook } from './SheetLook'
import { SideSwitch } from './SideSwitch'
import { useGraphic, type Graphic } from './useGraphic'
import type { LayoutEditor } from './useLayoutEditor'
import { WordsField } from './WordsField'

type Text = Extract<ResolvedElement, { kind: 'text' }>

export interface ElementControlsProps {
  editor: LayoutEditor
  playhead: Playhead
  element: ResolvedElement
  uploads: Uploads
  /** The chosen text's words are open for typing. */
  wording: boolean
  onWording: (open: boolean) => void
  /** The chosen shape's corners are up for pulling. */
  pulling: boolean
  onPulling: (on: boolean) => void
}

interface ContextBarProps extends Omit<ElementControlsProps, 'element'> {
  element?: ResolvedElement
  guides: boolean
  onGuides: (on: boolean) => void
  onPalettes: () => void
  onDuplicate: () => void
  onRemove: () => void
}

/** Over the page: what is most often changed on what is chosen, or on the page when nothing is. */
export function ContextBar({ editor, element, onDuplicate, onRemove, ...props }: ContextBarProps) {
  const { t } = useI18n()
  if (!editor.resolved) return <div className="context-bar" />
  return (
    <div className="context-bar" role="group" aria-label={t('page.bar')}>
      <SideSwitch editor={editor} />
      <div className="context-bar__main">
        {element ? <ElementControls editor={editor} element={element} {...props} /> : <PageControls editor={editor} {...props} />}
      </div>
      {element ? (
        <div className="context-bar__end">
          <BarAction label={t('page.duplicate')} keys={`${modifierLabel()}D`} onClick={onDuplicate}>
            <Copy aria-hidden />
          </BarAction>
          <BarAction label={t('page.delete')} keys="⌫" onClick={onRemove}>
            <Trash2 aria-hidden />
          </BarAction>
        </div>
      ) : null}
    </div>
  )
}

/** What is most often changed on an element of its kind. */
export function ElementControls({ element, ...props }: ElementControlsProps) {
  const { id, kind } = element
  if (kind === 'text') return <TextControls key={id} {...props} element={element} />
  if (kind === 'shape') return <ShapeControls key={id} {...props} id={id} />
  if (kind === 'sheet') return <SheetLook key={id} bare editor={props.editor} element={element} />
  return <GraphicControls key={id} {...props} element={element} />
}

function BarAction({ label, keys, onClick, children }: { label: string; keys: string; onClick: () => void; children: ReactElement }) {
  return (
    <Hint label={label} keys={keys}>
      <Button variant="ghost" tone="muted" size="icon-sm" aria-label={label} onClick={onClick}>
        {children}
      </Button>
    </Hint>
  )
}

/** The page's shape. */
export function RatioField({ editor: { page, resolved, edit } }: { editor: Pick<LayoutEditor, 'page' | 'resolved' | 'edit'> }) {
  const { t } = useI18n()
  if (!resolved) return null
  return (
    <SelectField
      bare
      id="layout-canvas"
      label={t('page.ratio')}
      value={resolved.canvas}
      options={RATIO_IDS.map((ratio) => ({ value: ratio, label: t('editor.ratioOption', { ratio, ...RATIO_SIZES[ratio] }) }))}
      // The rows follow the new page unless they were set by hand.
      onChange={(value) => edit(regrid(value as RatioId, page.grid))}
    />
  )
}

export function GuidesToggle({ guides, onGuides }: Pick<ContextBarProps, 'guides' | 'onGuides'>) {
  const { t } = useI18n()
  return (
    <Hint label={t('page.guides')} keys="G">
      <Button variant={guides ? 'secondary' : 'ghost'} tone={guides ? undefined : 'muted'} size="icon-sm" aria-pressed={guides} aria-label={t('page.guides')} onClick={() => onGuides(!guides)}>
        <Grid3x3 aria-hidden />
      </Button>
    </Hint>
  )
}

function PageControls({ editor: { page, resolved, edit, inside }, guides, onGuides, onPalettes }: Pick<ContextBarProps, 'editor' | 'guides' | 'onGuides' | 'onPalettes'>) {
  const { t, tool } = useI18n()
  const { palette } = resolved!
  // The tools name their palettes in the interface's language.
  const named = pagePalettes(tools.map(tool)).find(({ id }) => id === palette.id)?.label ?? palette.label
  return (
    <>
      <h2 className="context-bar__name">{t(inside.element === undefined ? 'page.page' : 'page.sheet')}</h2>
      <RatioField editor={{ page, resolved, edit }} />
      <Button variant="outline" size="sm" aria-label={`${t('page.palette')}: ${named}`} onClick={onPalettes}>
        <PaletteSwatch roles={palette.roles} />
        {named}
      </Button>
      <GuidesToggle guides={guides} onGuides={onGuides} />
    </>
  )
}

function TextControls({ editor, element: { id, text }, wording, onWording }: Pick<ElementControlsProps, 'editor' | 'wording' | 'onWording'> & { element: Text }) {
  const { t } = useI18n()
  const { edit, preview, resolved } = editor
  const patch = (fields: ElementPatch, touched?: string) => edit((now) => patchElement(now, id, fields), touched && `${id}:${touched}`)
  return (
    <>
      <Popover open={wording} onOpenChange={onWording}>
        <PopoverTrigger render={<Button variant="outline" size="sm" className="context-bar__words" aria-label={`${t('page.words')}: ${text.text}`} />}>
          <span className="layout-photo__name">{text.text.replace(/\s+/g, ' ')}</span>
        </PopoverTrigger>
        <PopoverContent
          side="bottom"
          align="start"
          className="context-bar__typing"
          // What is typed first takes the place of the words that are there.
          onFocus={({ target }) => {
            if (target instanceof HTMLTextAreaElement) target.select()
          }}
        >
          <WordsField id="layout-text" editor={editor} element={id} text={text.text} />
        </PopoverContent>
      </Popover>
      <TextLook bare id="bar" text={text} palette={resolved!.palette} onChange={patch} onPreview={(fields) => preview(fields && ((now) => patchElement(now, id, fields)))} />
    </>
  )
}

function ShapeControls({ editor, id, playhead, pulling, onPulling }: Pick<ElementControlsProps, 'editor' | 'playhead' | 'pulling' | 'onPulling'> & { id: string }) {
  const { t } = useI18n()
  const { timeline } = editor.resolved!
  const at = snapTime(timeline, useFrame(playhead) / frameCount(timeline))
  return (
    <>
      <h2 className="context-bar__name">{t('page.shape')}</h2>
      <ShapeLook bare id="bar" editor={editor} shape={id} />
      {canPull(timeline, id) ? (
        <Hint label={t('page.corners.pullHint')}>
          <Button variant={pulling ? 'secondary' : 'ghost'} tone={pulling ? undefined : 'muted'} size="sm" aria-pressed={pulling} onClick={() => onPulling(!pulling)}>
            <VectorSquare aria-hidden />
            {t('page.corners.pull')}
          </Button>
        </Hint>
      ) : null}
      {pulling && isPulled(timeline, id, at) ? (
        <Button variant="ghost" tone="muted" size="sm" onClick={() => editor.edit((now) => setCorners(now, timeline, id, FLAT, at))}>
          {t('page.corners.reset')}
        </Button>
      ) : null}
    </>
  )
}

/** How many of a tool's sliders the bar has room for. */
const SLIDERS = 2

function GraphicControls({ editor, element, uploads, playhead }: Pick<ElementControlsProps, 'editor' | 'uploads' | 'playhead'> & { element: Graphic }) {
  const { t } = useI18n()
  const { config } = element
  const graphic = useGraphic(editor, element, playhead)
  const { tool, palette, parameters } = graphic
  const photo = tool.inputs.find((input) => input.kind === 'image')
  const ranges = parameters.filter((parameter) => parameter.kind === 'range').slice(0, SLIDERS)
  return (
    <>
      <h2 className="context-bar__name">{tool.name}</h2>
      {tool.seedless ? null : (
        <Hint label={t('page.reshuffleHint')}>
          <Button variant="outline" size="sm" aria-label={t('tool.reshuffle')} onClick={graphic.reshuffle}>
            <Dices aria-hidden />
            <span className="context-bar__word">{t('tool.reshuffle')}</span>
          </Button>
        </Hint>
      )}
      {photo?.kind === 'image' ? <PhotoPicker input={photo} config={config} graphic={graphic} uploads={uploads} side="bottom" /> : null}
      <PaletteChooser boxed id="bar-palette" palette={palette} />
      {ranges.map((parameter) => (
        <div key={parameter.id} className="context-bar__slider">
          <ValueTrack
            id={`bar-${controlId(parameter.id)}`}
            name={parameter.label}
            label={parameter.hint ? <Hint label={parameter.hint}><span>{parameter.label}</span></Hint> : parameter.label}
            value={Number(graphic.valueOf(parameter.id) ?? parameter.defaultValue)}
            min={parameter.min}
            max={parameter.max}
            step={parameter.step}
            home={Number(graphic.home(parameter.id) ?? parameter.defaultValue)}
            format={(value) => formatRange(value, parameter.step)}
            onChange={(value) => graphic.setParameter(parameter.id, value)}
          />
        </div>
      ))}
    </>
  )
}
