import { Alert, AlertDescription, AlertIcon, AlertTitle, Button, Card } from '@atom63/ui-react'
import { CircleCheck, CircleSlash, Clock, TriangleAlert, Unplug } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import { useI18n } from '../i18n/context'
import type { MessageKey } from '../i18n/messages/zh'
import { HoldButton } from './HoldButton'
import { PageThumb } from './PageThumb'
import { pageChanges, type PageChange } from './pageChanges'
import type { AgentTalk, Turn } from './useAgentTalk'
import { useElementName } from './useElementName'

/** How many lines of what changed a card shows; the rest is counted. */
const LINES = 4

/** Where something stands, in one mark and a few words: done, over without a change, or in trouble. */
export function StatusLine({ is, children }: { is: 'done' | 'still' | 'trouble'; children: ReactNode }) {
  const Icon = { done: CircleCheck, still: CircleSlash, trouble: TriangleAlert }[is]
  return (
    <span className="agent-status" data-is={is}>
      <Icon aria-hidden size={16} />
      {children}
    </span>
  )
}

/** Puts what is different between two pages into words. */
function useChangeWords() {
  const { t, text, locale } = useI18n()
  const elementName = useElementName()
  return (change: PageChange, { before, after }: { before: Turn['before']; after: Turn['before'] }) => {
    const list = (words: string[]) => new Intl.ListFormat(locale, { type: 'conjunction' }).format(words)
    if (change.kind === 'field') {
      const name = t(`agent.field.${change.field}` as MessageKey)
      const kind = (value: unknown) => {
        if (value === undefined) return undefined
        if (typeof value === 'string') return change.field === 'canvas' ? value : undefined
        const of = (value as { kind?: unknown }).kind
        return typeof of === 'string' ? text(`page.${change.field}.${of}`, '') || undefined : undefined
      }
      const [from, to] = [kind(change.from), kind(change.to)]
      if (change.to === undefined) return t('agent.change.off', { name })
      if (to && to !== from) return t('agent.change.to', { name, to })
      return t('agent.change.field', { name })
    }
    const name = elementName(change.element, (change.kind === 'removed' ? before : after).sheets)
    if (change.kind !== 'element') return t(`agent.change.${change.kind}`, { name })
    const words = change.what.map((what) => (what === 'size' && change.sizes ? t('agent.change.sizes', { from: change.sizes[0], to: change.sizes[1] }) : t(`agent.change.${what}`)))
    return t('agent.change.element', { name, what: list(words) })
  }
}

interface ChangeCardProps {
  turn: Turn
  talk: AgentTalk
}

/** What a finished change did: the poster before and now, what is different by comparing the two, and the way back. */
export function ChangeCard({ turn, talk }: ChangeCardProps) {
  const { t } = useI18n()
  const wordsOf = useChangeWords()
  const { before, after } = turn
  const changes = useMemo(() => (after ? pageChanges(before, after) : []), [before, after])
  const stands = talk.standing(turn)
  if (!after) return null
  const count = t(changes.length === 1 ? 'agent.changed.one' : 'agent.changed', { count: changes.length })
  if (stands !== 'now')
    return (
      <div className="agent-line">
        <StatusLine is={stands === 'back' ? 'still' : 'done'}>{stands === 'back' ? t('agent.undone') : count}</StatusLine>
        {stands === 'back' ? (
          talk.canRedo && (
            <Button variant="ghost" tone="muted" size="xs" onClick={talk.redo}>
              {t('agent.redo')}
            </Button>
          )
        ) : (
          <span className="agent-panel__note">{t('agent.later')}</span>
        )}
      </div>
    )
  const rest = changes.length - LINES
  return (
    <Card variant="filled" padding="none" className="agent-card">
      <StatusLine is="done">{count}</StatusLine>
      <div className="agent-card__pair">
        <figure>
          <PageThumb page={before} label={t('agent.before')} />
          <figcaption>{t('agent.before')}</figcaption>
        </figure>
        <figure>
          <PageThumb page={after} label={t('agent.now')} />
          <figcaption>{t('agent.now')}</figcaption>
        </figure>
      </div>
      <ul className="agent-card__changes">
        {changes.slice(0, rest > 1 ? LINES : LINES + 1).map((change) => (
          <li key={change.kind === 'field' ? change.field : change.element.id}>{wordsOf(change, { before, after })}</li>
        ))}
        {rest > 1 ? <li className="agent-panel__note">{t('agent.change.more', { count: rest })}</li> : null}
      </ul>
      <div className="agent-card__foot">
        <Button variant="secondary" size="xs" onClick={talk.takeBack}>
          {t('agent.undo')}
        </Button>
        <HoldButton label={t('agent.compare')} onHold={(held) => talk.compare(held ? turn : undefined)} />
      </div>
    </Card>
  )
}

/** Why a request came to nothing: first that the poster is as it was, then what to do. */
export function FailureCard({ turn, talk }: ChangeCardProps) {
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
    <Alert variant={reason === 'invalid' || reason === 'failed' ? 'error' : 'warning'}>
      <AlertIcon>
        <Icon aria-hidden />
      </AlertIcon>
      <AlertTitle>{t(title[reason])}</AlertTitle>
      <AlertDescription>
        <p className="agent-card__why">{what}</p>
        {last && reason !== 'limit' ? (
          <Button variant="secondary" size="xs" disabled={talk.busy} onClick={() => talk.again(turn)}>
            {t('agent.again')}
          </Button>
        ) : null}
      </AlertDescription>
    </Alert>
  )
}

/** What the measures of the drawn poster still find wrong after a change, one line each, in words. */
export function LeftCard({ turn, talk }: ChangeCardProps) {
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
    <Alert variant="warning">
      <AlertIcon>
        <TriangleAlert aria-hidden />
      </AlertIcon>
      <AlertTitle>{t('agent.left')}</AlertTitle>
      <AlertDescription>
        {[...new Set(said)].map((line) => (
          <p key={line} className="agent-card__why">
            {line}
          </p>
        ))}
      </AlertDescription>
    </Alert>
  )
}
