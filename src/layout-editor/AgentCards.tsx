import { Button, Collapsible, CollapsibleContent, CollapsibleIndicator, CollapsibleTrigger } from '@atom63/ui-react'
import { Clock, SquareSplitHorizontal, TriangleAlert, Undo2, Unplug, type LucideIcon } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Hint } from '../components/Hint'
import { useI18n } from '../i18n/context'
import { Swap } from './AgentWords'
import { HoldButton } from './HoldButton'
import { PageThumb } from './PageThumb'
import { pageChanges } from './pageChanges'
import type { AgentTalk, Turn } from './useAgentTalk'
import { useChangeWords } from './useChangeWords'

/** What it does now, and for how long; gone once there is something to see. */
export function AtWork({ children, still }: { children: string; still?: boolean }) {
  const { t } = useI18n()
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const began = Date.now()
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - began) / 1000)), 1000)
    return () => clearInterval(timer)
  }, [])
  return (
    <p className="agent-work">
      <span role="status" className="agent-work__step" data-still={still || undefined}>
        <Swap text={children} />
      </span>
      {seconds ? <span className="agent-work__time">{t('agent.seconds', { seconds })}</span> : null}
    </p>
  )
}

/** The way back from a change. */
export function TakeBack({ turn, talk }: ChangeProps) {
  const { t } = useI18n()
  return (
    <Hint label={t('agent.undo')}>
      <Button variant="ghost" tone="muted" size="icon-sm" aria-label={t('agent.undo')} onClick={() => talk.takeBack(turn)}>
        <Undo2 aria-hidden />
      </Button>
    </Hint>
  )
}

interface ChangeProps {
  turn: Turn
  talk: AgentTalk
}

/** A finished change in one row: how the poster looks now, what is different by comparing the two, a look at before and the way back. The canvas has the result itself. */
export function ChangeRow({ turn, talk }: ChangeProps) {
  const { t } = useI18n()
  const wordsOf = useChangeWords()
  const { before, after } = turn
  const changes = useMemo(() => (after ? pageChanges(before, after) : []), [before, after])
  const stands = talk.standing(turn)
  if (!after || stands === 'later') return null
  if (stands === 'back')
    return (
      <div className="agent-row">
        <span className="agent-row__what">{t('agent.undone')}</span>
        <Button variant="ghost" tone="muted" size="sm" onClick={() => talk.bringBack(turn)}>
          {t('agent.redo')}
        </Button>
      </div>
    )
  const words = changes.map((change) => ({ id: change.kind === 'field' ? change.field : change.element.id, said: wordsOf(change, { before, after }, changes.length === 1) }))
  const row = (what: ReactNode) => (
    <div className="agent-row">
      <div className="agent-row__picture">
        <PageThumb page={after} label={t('agent.now')} />
      </div>
      <div className="agent-row__what">{what}</div>
      <HoldButton label={t('agent.compare')} onHold={(held) => talk.compare(held ? turn : undefined)}>
        <SquareSplitHorizontal aria-hidden />
      </HoldButton>
      <TakeBack turn={turn} talk={talk} />
    </div>
  )
  // "Colour" alone says less than the sentence above the row; what has a measure or a name says more.
  const [only] = changes
  if (words.length < 2) return row(only?.kind === 'element' && !only.sizes ? undefined : words[0]?.said)
  return (
    <Collapsible>
      {row(
        <CollapsibleTrigger render={<Button variant="ghost" tone="muted" size="xs" edge="both" />}>
          {t('agent.changed', { count: words.length })}
          <CollapsibleIndicator />
        </CollapsibleTrigger>,
      )}
      <CollapsibleContent>
        <ul className="agent-changes">
          {words.map(({ id, said }) => (
            <li key={id}>{said}</li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** Something the person should know: in a line, why, and what to do about it. */
function Trouble({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
  return (
    <div className="agent-trouble" role="status">
      <Icon aria-hidden size={16} />
      <div className="agent-trouble__words">
        <strong>{title}</strong>
        {children}
      </div>
    </div>
  )
}

/** Why a request came to nothing: first that the poster is as it was, then what to do. */
export function Failure({ turn, talk }: ChangeProps) {
  const { t } = useI18n()
  if (!turn.failure) return null
  const { reason, message, resets } = turn.failure
  const Icon = { limit: Clock, missing: Unplug, signedOut: Unplug, off: Unplug, moved: TriangleAlert, invalid: TriangleAlert, failed: TriangleAlert }[reason]
  const title = { limit: 'agent.limit', missing: 'agent.missing', signedOut: 'agent.signedOut', off: 'agent.off', moved: 'agent.moved', invalid: 'agent.notDone', failed: 'agent.notDone' } as const
  const what = {
    limit: resets ? t('agent.limit.until', { time: resets }) : t('agent.limit.how'),
    missing: t('agent.missing.how'),
    signedOut: t('agent.signedOut.how'),
    off: t('agent.off.how'),
    moved: t('agent.moved.how'),
    invalid: t('agent.invalid'),
    failed: message,
  }[reason]
  const last = talk.turns.at(-1) === turn
  return (
    <Trouble icon={Icon} title={t(title[reason])}>
      <p>{what}</p>
      {last && reason !== 'limit' ? (
        <Button variant="secondary" size="sm" disabled={talk.busy} onClick={() => talk.again(turn)}>
          {t('agent.again')}
        </Button>
      ) : null}
    </Trouble>
  )
}

/** What the measures of the drawn poster still find wrong after a change, one line each, in words. */
export function Left({ turn, talk }: ChangeProps) {
  const { t } = useI18n()
  const left = turn.done?.left
  if (!left?.length || talk.standing(turn) !== 'now') return null
  const said = left.map((line) => {
    const [, id, rest] = /^([^:]+): (.*)$/.exec(line) ?? [undefined, '', line]
    const name = talk.nameOf(id)
    const on = /^lies on (\S+)/.exec(rest)?.[1]
    if (on) return t('agent.left.on', { name, other: talk.nameOf(on) })
    if (/off the page/.test(rest)) return t('agent.left.off', { name })
    if (/^contrast /.test(rest)) return t('agent.left.faint', { name })
    if (/cannot be seen/.test(rest)) return t('agent.left.lost', { name })
    return line
  })
  return (
    <Trouble icon={TriangleAlert} title={t('agent.left')}>
      {[...new Set(said)].map((line) => (
        <p key={line}>{line}</p>
      ))}
    </Trouble>
  )
}
