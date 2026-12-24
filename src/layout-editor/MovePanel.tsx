import { ControlRow } from '../components/ControlRow'
import { SliderField } from '../components/fields'
import { KeyButton } from '../components/KeyButton'
import { useI18n } from '../i18n/context'
import { MOVE_RANGES, type Move } from '../page/motion'
import type { ResolvedElement } from '../page/types'
import { frameCount, snapTime } from '../tools/timeline'
import { keyMove, poseAt, setMove, trackOf, type Pose } from './moves'
import { useFrame, type Playhead } from './playhead'
import { NumberInput, Section } from './rows'
import type { LayoutEditor } from './useLayoutEditor'

/** Where the chosen element is at the playhead, how large, turned and see-through, each with its keyframe button. */
export function MovePanel({ editor: { resolved, edit }, element, playhead }: { editor: LayoutEditor; element: ResolvedElement; playhead: Playhead }) {
  const { t } = useI18n()
  const frame = useFrame(playhead)
  const { timeline } = resolved!
  const { id } = element
  const at = snapTime(timeline, frame / frameCount(timeline))
  const pose = poseAt(resolved!, id, at)
  const set = <M extends Move>(move: M, value: Pose[M]) => edit((now) => setMove(now, timeline, id, move, value, at), `${id}:${move}:${at}`)
  const key = (move: Move) => {
    const track = trackOf(timeline, id, move)
    const state = !track ? 'none' : track.keys.some((item) => Math.abs(item.t - at) < 1e-6) ? 'keyed' : 'animated'
    return <KeyButton label={t(`page.move.${move}`)} state={state} onClick={() => edit((now) => keyMove(now, timeline, id, move, pose[move], at))} />
  }
  const shift = (axis: 'x' | 'y') => (
    <NumberInput letter={axis.toUpperCase()} home={0} id={`layout-move-${axis}`} label={t(`page.move.${axis}`)} value={Math.round(pose.position[axis])} range={MOVE_RANGES.position} onChange={(next) => set('position', { ...pose.position, [axis]: next })} />
  )
  return (
    <Section title={t('page.move')}>
      <ControlRow label={t('page.move.position')} action={key('position')}>
        {shift('x')}
        {shift('y')}
      </ControlRow>
      <SliderField id="layout-scale" label={t('page.move.scale')} name={t('page.move.scale')} value={Math.round(pose.scale * 100)} min={0} max={400} step={1} home={100} format={(value) => `${value}%`} action={key('scale')} onChange={(value) => set('scale', value / 100)} />
      <SliderField id="layout-rotate" label={t('page.move.rotate')} name={t('page.move.rotate')} value={Math.round(pose.rotate)} min={-180} max={180} step={1} home={0} format={(value) => `${value}°`} action={key('rotate')} onChange={(value) => set('rotate', value)} />
      <SliderField id="layout-opacity" label={t('page.move.opacity')} name={t('page.move.opacity')} value={Math.round(pose.opacity * 100)} min={0} max={100} step={1} home={100} format={(value) => `${value}%`} action={key('opacity')} onChange={(value) => set('opacity', value / 100)} />
    </Section>
  )
}
