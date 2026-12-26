import { Button, MediaTile, Skeleton } from '@atom63/ui-react'
import { RefreshCcw } from 'lucide-react'
import { SelectField, SliderField } from '../components/fields'
import { KeyButton } from '../components/KeyButton'
import { FINISHES, finishDefaults, LIGHT_AT, PATTERNS, reliefRange, SHEET_FINISHES, sheetFinishDefaults, TINTS, type Finish, type FinishFields, type FinishKind, type SheetFinish, type SheetFinishKind } from '../finish/finish'
import { effectsSupported } from '../effects/browser'
import { useI18n } from '../i18n/context'
import { dropLostTracks, LIGHT_TARGET, lightAt, setTimeline, shines, sweepLight } from '../page/motion'
import type { ResolvedElement } from '../page/types'
import { findTrack, frameCount, setKey, snapTime } from '../tools/timeline'
import { patchElement, without } from './document'
import { useFinishSwatches } from './finishSwatches'
import { KindTiles } from './KindTiles'
import { LookTiles, PixelNote } from './LookTiles'
import { useFrame, type Playhead } from './playhead'
import { Section } from './rows'
import { isFinished } from './sheets'
import type { LayoutEditor } from './useLayoutEditor'
import type { Look } from './useSmallPages'

interface FinishPanelProps {
  editor: LayoutEditor
  playhead: Playhead
}

const CHOICES = ['none', ...(Object.keys(FINISHES) as FinishKind[])] as const

/** What the printer does to the chosen element after the ink. */
export function FinishPanel({ editor, playhead, element: { id, finish } }: FinishPanelProps & { element: ResolvedElement }) {
  const { t } = useI18n()
  const pictures = useFinishSwatches()
  const { resolved, edit } = editor
  const set = (next: Finish | undefined, touched?: string) => edit((now) => dropLostTracks(patchElement(now, id, { finish: next })), touched && `${id}:finish:${touched}`)
  // White ink is for under the print, and only a board shines through where there is none.
  const board = resolved?.finish && resolved.finish.kind !== 'holo-film'
  // Finishes are the press's: what is printed on a piece of acrylic has none.
  const onAcrylic = !!finish && !!resolved?.elements.slice(0, resolved.elements.findIndex((item) => item.id === id)).some((item) => item.kind === 'shape' && item.acrylic && !resolved.overrides[item.id]?.hidden)
  const offered = CHOICES.filter((kind) => kind !== 'white' || board || finish?.kind === 'white')
  return (
    <Section title={t('page.finish')}>
      <KindTiles>
        {offered.map((kind) => (
          <MediaTile
            key={kind}
            size="sm"
            media={kind === 'none' ? <span className="finish-none" aria-hidden /> : pictures[kind] ? <img src={pictures[kind]} alt="" draggable={false} /> : effectsSupported() ? <Skeleton className="library-paper" /> : null}
            label={t(`page.finish.${kind}`)}
            pressed={kind === (finish?.kind ?? 'none')}
            onPressedChange={() => set(kind === 'none' ? undefined : { ...finishDefaults(kind), ...(finish?.kind === kind ? finish : {}) })}
          />
        ))}
      </KindTiles>
      {finish ? <FinishFieldRows id="layout-finish" value={finish} onChange={(patch, touched) => set({ ...finish, ...patch }, touched)} relief={reliefRange(finish.kind)} home={FINISHES[finish.kind]} /> : null}
      {finish && finish.kind !== 'white' ? <LightRows editor={editor} playhead={playhead} /> : null}
      <PixelNote on={!!finish} text={onAcrylic ? 'page.finish.onAcrylic' : finish?.kind === 'white' && !board ? 'page.finish.white.note' : 'page.finish.svg'} />
    </Section>
  )
}

const SHEET_CHOICES = ['none', ...(Object.keys(SHEET_FINISHES) as SheetFinishKind[])] as const
type SheetChoice = (typeof SHEET_CHOICES)[number]

/** The finish of the whole sheet: this page on each board and under the film, and the light over all of its finishes. */
export function SheetFinishPanel({ editor, playhead }: FinishPanelProps) {
  const { t } = useI18n()
  const { resolved, edit } = editor
  if (!resolved) return null
  const { paper, wear, film, finish } = resolved
  const set = (next: SheetFinish | undefined) => edit((now) => dropLostTracks(without({ ...now, finish: next })))
  const under = (kind: SheetChoice) => (kind === 'none' ? undefined : finish?.kind === kind ? finish : sheetFinishDefaults(kind))
  const looks = Object.fromEntries(SHEET_CHOICES.map((kind) => [kind, { paper, wear, film, finish: under(kind) }])) as Record<SheetChoice, Look>
  return (
    <Section title={t('page.sheetFinish')}>
      <LookTiles editor={editor} looks={looks} chosen={finish?.kind ?? 'none'} name={(kind) => t(`page.sheetFinish.${kind}`)} onChoose={(kind) => set(under(kind))} />
      {finish ? <FinishFieldRows id="layout-sheet" value={finish} onChange={(patch) => set({ ...finish, ...patch })} /> : null}
      {shines(resolved) ? <LightRows editor={editor} playhead={playhead} /> : null}
      <PixelNote on={!!finish} text="page.sheetFinish.svg" />
    </Section>
  )
}

interface FinishFieldRowsProps {
  id: string
  value: FinishFields
  onChange: (patch: FinishFields, touched?: string) => void
  relief?: { min: number; max: number; step: number }
  home?: FinishFields
}

/** The rows of the fields a finish has. */
function FinishFieldRows({ id, value: { tint, pattern, relief }, onChange, relief: range, home }: FinishFieldRowsProps) {
  const { t } = useI18n()
  return (
    <>
      {pattern ? <SelectField id={`${id}-pattern`} label={t('page.finish.pattern')} value={pattern} options={PATTERNS.map((item) => ({ value: item, label: t(`page.finish.pattern.${item}`) }))} onChange={(next) => onChange({ pattern: next as FinishFields['pattern'] })} /> : null}
      {tint ? <SelectField id={`${id}-tint`} label={t('page.finish.tint')} value={tint} options={TINTS.map((item) => ({ value: item, label: t(`page.finish.tint.${item}`) }))} onChange={(next) => onChange({ tint: next as FinishFields['tint'] })} /> : null}
      {relief !== undefined && range ? (
        <SliderField
          id={`${id}-relief`}
          label={t(range.min < 0 ? 'page.finish.relief' : 'page.finish.thick')}
          name={t(range.min < 0 ? 'page.finish.relief' : 'page.finish.thick')}
          {...range}
          value={relief}
          home={home?.relief}
          format={(value) => `${Math.round(value * 100)}%`}
          onChange={(next) => onChange({ relief: next }, 'relief')}
        />
      ) : null}
    </>
  )
}

/** Where the light on the finishes stands, now or at a keyframe, and a sweep that loops. */
export function LightRows({ editor: { resolved, edit, inside }, playhead }: FinishPanelProps) {
  const { t } = useI18n()
  const frame = useFrame(playhead)
  if (!resolved) return null
  const { timeline } = resolved
  // A sheet that lies on the page is a still picture there, and so is the back of a page: only the page itself has a loop.
  const loops = isFinished(inside)
  const at = snapTime(timeline, Math.min(frame, frameCount(timeline) - 1) / frameCount(timeline))
  const track = findTrack(timeline, LIGHT_TARGET)
  const light = lightAt(resolved, at)
  const key = (value: number) => edit((now) => setTimeline(now, setKey(timeline, LIGHT_TARGET, at, value)), `light:key:${at}`)
  const { value: home, ...range } = LIGHT_AT
  return (
    <>
      <SliderField
        id="layout-light"
        label={t('page.light')}
        name={t('page.light')}
        {...range}
        value={light}
        home={home}
        format={(value) => `${Math.round(value * 100)}`}
        action={!loops ? undefined : <KeyButton label={t('page.light')} state={!track ? 'none' : track.keys.some((item) => Math.abs(item.t - at) < 1e-6) ? 'keyed' : 'animated'} onClick={() => key(light)} />}
        onChange={(value) => (track && !track.muted ? key(value) : edit((now) => without({ ...now, light: value || undefined }), 'light'))}
      />
      {loops ? (
        <Button variant="secondary" size="sm" onClick={() => edit((now) => setTimeline(now, sweepLight(timeline)))}>
          <RefreshCcw aria-hidden />
          {t('page.light.loop')}
        </Button>
      ) : null}
    </>
  )
}
