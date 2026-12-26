import { Button } from '@atom63/ui-react'
import { CircleStop, Plus, RefreshCcw, Trash2 } from 'lucide-react'
import { ControlRow } from '../components/ControlRow'
import { SelectField, SliderField, SwitchField } from '../components/fields'
import { KeyButton } from '../components/KeyButton'
import { effectsSupported } from '../effects/browser'
import { FOLD_AMOUNT, FOLD_GROUND, FOLD_THICKNESS, foldRanges, nextFold, type FoldValues } from '../fold/fold'
import { useCompact } from '../hooks/useCompact'
import { useI18n } from '../i18n/context'
import { dropLostTracks, foldAmountAt, FOLD_TARGET, holdStill, openAndClose, setTimeline, takeKey } from '../page/motion'
import type { AxisPage } from '../page/types'
import { RATIO_SIZES } from '../tools/ratios'
import { findTrack, frameCount, keyState, removeTrack, setKey, snapTime } from '../tools/timeline'
import { without } from './document'
import { useFrame, type Playhead } from './playhead'
import { Action, NumberInput, Section } from './rows'
import type { LayoutEditor } from './useLayoutEditor'

const GROUNDS = { dark: FOLD_GROUND, grey: '#8c8c90', light: '#f4f4f2' } as const

interface FoldPanelProps {
  editor: LayoutEditor
  playhead: Playhead
  /** The sheet was folded or unfolded here: the page has to show it. */
  onFold: () => void
}

/** The page as a thin pleated sheet: how far it is closed, how thin it is, what it lies on, and where it folds. */
export function FoldPanel({ editor: { resolved, edit, inside }, playhead, onFold }: FoldPanelProps) {
  const { t } = useI18n()
  const compact = useCompact()
  const frame = useFrame(playhead)
  if (!resolved) return null
  const { fold, timeline, canvas, mono } = resolved
  // A sheet lies on the page, which says what is around it and when it moves.
  const lies = inside.element !== undefined
  const { height } = RATIO_SIZES[canvas]
  const set = (next: FoldValues | undefined, touched?: string) => {
    onFold()
    edit((now) => dropLostTracks(without({ ...now, fold: next })), touched && `fold:${touched}`)
  }
  const first = nextFold([], height)!
  const toggle = (on: boolean) => set(on ? { lines: [first], amount: FOLD_AMOUNT.value, thickness: FOLD_THICKNESS.value, ground: FOLD_GROUND } : undefined)
  const power = <SwitchField id="layout-fold" label={t('page.fold.on')} description={t('page.fold.hint')} checked={!!fold} onChange={toggle} />
  const inks = <SwitchField id="layout-mono" label={t('page.mono')} description={t('page.mono.hint')} checked={!!mono} onChange={(on) => edit((now) => without({ ...now, mono: on || undefined }))} />
  if (!fold)
    return (
      <Section title={t('page.fold')}>
        {power}
        {lies ? inks : null}
      </Section>
    )

  const at = snapTime(timeline, Math.min(frame, frameCount(timeline) - 1) / frameCount(timeline))
  const track = findTrack(timeline, FOLD_TARGET)
  const amount = foldAmountAt(resolved, at)
  const key = (value: number) => {
    onFold()
    edit((now) => setTimeline(now, setKey(timeline, FOLD_TARGET, at, value)), `fold:key:${at}`)
  }
  const state = keyState(timeline, FOLD_TARGET, at)
  const take = () => {
    onFold()
    const seen = (rest: AxisPage) => ({ ...rest, fold: { ...fold, amount } })
    edit((now) => (compact ? holdStill(now, timeline, FOLD_TARGET, seen) : takeKey(now, timeline, FOLD_TARGET, at, seen)))
  }
  const moving = !!track && track.keys.length > 1
  const another = nextFold(fold.lines, height)
  const line = (index: number, patch: Partial<FoldValues['lines'][number]>, touched: string) => set({ ...fold, lines: fold.lines.map((item, i) => (i === index ? { ...item, ...patch } : item)) }, `${index}:${touched}`)
  const ground = Object.entries(GROUNDS).find(([, hex]) => hex === fold.ground.toLowerCase())?.[0] ?? fold.ground
  return (
    <Section title={t('page.fold')}>
      {power}
      <SliderField
        id="layout-fold-amount"
        label={t('page.fold.amount')}
        name={t('page.fold.amount')}
        {...FOLD_AMOUNT}
        value={amount}
        home={FOLD_AMOUNT.value}
        format={(value) => `${Math.round(value * 100)}%`}
        action={lies ? undefined : <KeyButton label={t('page.fold.amount')} state={state} onClick={() => (state === 'keyed' || compact ? take() : key(amount))} />}
        onChange={(value) => (track && !track.muted ? key(value) : set({ ...fold, amount: value }, 'amount'))}
      />
      <SliderField id="layout-fold-thickness" label={t('page.fold.thickness')} name={t('page.fold.thickness')} {...FOLD_THICKNESS} value={fold.thickness} home={FOLD_THICKNESS.value} format={(value) => `${Math.round(value * 100)}%`} onChange={(thickness) => set({ ...fold, thickness }, 'thickness')} />
      {inks}
      {lies ? null : (
      <SelectField
        id="layout-fold-ground"
        label={t('page.fold.ground')}
        value={ground}
        options={[...Object.keys(GROUNDS).map((name) => ({ value: name, label: t(`page.fold.ground.${name as keyof typeof GROUNDS}`) })), ...(ground === fold.ground ? [{ value: ground, label: ground.toUpperCase() }] : [])]}
        onChange={(name) => set({ ...fold, ground: GROUNDS[name as keyof typeof GROUNDS] ?? name })}
      />
      )}
      {fold.lines.map(({ at: place, depth }, index) => {
        const ranges = foldRanges(fold.lines, index, height)
        const name = t('page.fold.line', { n: index + 1 })
        return (
          <ControlRow key={index} label={name}>
            <NumberInput letter="Y" id={`layout-fold-at-${index}`} label={`${name}: ${t('page.fold.at')}`} value={Math.round(place)} range={ranges.at} onChange={(value) => line(index, { at: value }, 'at')} />
            <NumberInput letter="H" id={`layout-fold-depth-${index}`} label={`${name}: ${t('page.fold.depth')}`} value={Math.round(depth)} range={ranges.depth} onChange={(value) => line(index, { depth: value }, 'depth')} />
            {fold.lines.length > 1 ? (
              <Action label={t('page.fold.remove', { n: index + 1 })} onClick={() => set({ ...fold, lines: fold.lines.filter((_, i) => i !== index) })}>
                <Trash2 aria-hidden />
              </Action>
            ) : null}
          </ControlRow>
        )
      })}
      <div className="layout-fold__actions">
        <Button variant="secondary" size="sm" disabled={!another} onClick={() => another && set({ ...fold, lines: [...fold.lines, another].sort((a, b) => a.at - b.at) })}>
          <Plus aria-hidden />
          {t('page.fold.add')}
        </Button>
        {lies ? null : (
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            onFold()
            edit((now) => setTimeline(now, moving ? removeTrack(timeline, FOLD_TARGET) : openAndClose(timeline)))
          }}
        >
          {moving ? <CircleStop aria-hidden /> : <RefreshCcw aria-hidden />}
          {t(moving ? 'page.fold.still' : 'page.fold.loop')}
        </Button>
        )}
      </div>
      <p className="layout-generate__note" data-problem={!effectsSupported() || undefined}>
        {t(!effectsSupported() ? 'page.fold.unsupported' : lies ? 'page.sheet.note' : 'page.fold.note')}
      </p>
    </Section>
  )
}
