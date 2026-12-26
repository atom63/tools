import { ChatApproval, ChatComposer, ChatConversation, ChatMessage, ChatMessageList, ChatStep, ChatSteps, ChatSuggestions, FeedbackState, Toggle } from '@atom63/ui-react'
import { Columns3, Lock } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n/context'
import { ChangeCard, FailureCard, LeftCard, StatusLine } from './AgentCards'
import { VersionsCard } from './AgentVersions'
import type { AgentTalk, Turn } from './useAgentTalk'

interface AgentPanelProps {
  talk: AgentTalk
  /** The chosen element, which what is said is about. */
  chosen?: string
}

/** What the agent does and did for one request: the steps while it works, then what came of it. */
function Answer({ turn, talk }: { turn: Turn; talk: AgentTalk }) {
  const { t, locale } = useI18n()
  const { done, state, steps } = turn
  const running = state === 'running'
  const names = done?.kept.map((id) => t('agent.named', { name: talk.nameOf(id) })) ?? []
  const locked = new Intl.ListFormat(locale, { type: 'conjunction' }).format(names)
  return (
    <div className="agent-answer">
      {turn.versions?.length ? <VersionsCard turn={turn} talk={talk} /> : null}
      {(running && !turn.versions?.length) || done ? (
        <ChatSteps
          key={running ? 'running' : 'done'}
          defaultOpen={running}
          label={running ? (steps.at(-1) ?? t('agent.working')) : t('agent.took', { seconds: Math.round((done?.ms ?? 0) / 1000) })}
        >
          {steps.map((step, index) => (
            <ChatStep key={`${index}-${step}`} status={running && index === steps.length - 1 ? 'running' : 'complete'} statusLabel={t(running && index === steps.length - 1 ? 'agent.step.now' : 'agent.step.done')}>
              {step}
            </ChatStep>
          ))}
          {done?.repaired ? <ChatStep statusLabel={t('agent.step.done')}>{t('agent.repaired')}</ChatStep> : null}
        </ChatSteps>
      ) : null}
      {running || !turn.said || turn.failure ? null : <p className="agent-answer__said">{turn.said}</p>}
      {done?.changed ? <ChangeCard turn={turn} talk={talk} /> : null}
      <LeftCard turn={turn} talk={talk} />
      {names.length ? (
        <ChatApproval
          icon={<Lock />}
          title={t('agent.unlock', { names: locked })}
          status={turn.answer ?? 'requested'}
          allowLabel={t('agent.unlock.yes')}
          denyLabel={t('agent.unlock.no')}
          resultLabel={t(turn.answer === 'allowed' ? 'agent.unlock.done' : 'agent.unlock.kept')}
          onAllow={talk.busy ? undefined : () => talk.answer(turn, 'allowed')}
          onDeny={() => talk.answer(turn, 'denied')}
        />
      ) : null}
      {state === 'stopped' ? <StatusLine is="still">{t('agent.stopped')}</StatusLine> : null}
      <FailureCard turn={turn} talk={talk} />
    </div>
  )
}

/** The conversation beside a page of the local workspace: a sentence goes to the Claude Code on this computer, the page changes. */
export function AgentPanel({ talk, chosen }: AgentPanelProps) {
  const { t } = useI18n()
  const { turns, busy, nameOf, send, stop, ready, look } = talk
  /** What is sent next asks for three versions. */
  const [three, setThree] = useState(false)
  const say = (text: string) => void (three ? talk.sendVersions : send)(text, chosen)
  const viewport = useRef<HTMLDivElement>(null)
  const last = turns.at(-1)
  // An older card folds to a line while the new one opens, which the conversation takes for scrolling up.
  useEffect(() => {
    const frame = requestAnimationFrame(() => viewport.current?.scrollTo({ top: viewport.current.scrollHeight }))
    return () => cancelAnimationFrame(frame)
  }, [last?.id, last?.state, last?.after])
  const not = ready === 'off' ? 'off' : ready?.not
  return (
    <section className="agent-panel" aria-label={t('agent.title')}>
      <h2 className="agent-panel__title">{t('agent.title')}</h2>
      {not && turns.length === 0 ? (
        <FeedbackState
          className="agent-panel__talk"
          state="offline"
          size="panel"
          title={t(`agent.${not}`)}
          description={t(`agent.${not}.how`)}
          actions={[{ label: t(not === 'signedOut' ? 'agent.signedOut.again' : 'agent.connect'), onClick: look }]}
        />
      ) : (
        <ChatConversation className="agent-panel__talk" jumpLabel={t('agent.latest')} viewportRef={viewport}>
          <ChatMessageList aria-label={t('agent.title')}>
            {turns.length === 0 ? <p className="agent-panel__note">{t('agent.empty')}</p> : null}
            {turns.flatMap((turn) => [
              turn.goesOn ? null : (
                <ChatMessage key={`${turn.id}-asked`} from="user" label={t('agent.you')}>
                  {turn.about ? <span className="agent-panel__about">{turn.about}</span> : null}
                  {turn.asked}
                </ChatMessage>
              ),
              <ChatMessage key={`${turn.id}-said`} from="assistant" label={t('agent.name')} streaming={turn.state === 'running'}>
                <Answer turn={turn} talk={talk} />
              </ChatMessage>,
            ])}
          </ChatMessageList>
        </ChatConversation>
      )}
      {turns.length === 0 && !not ? <ChatSuggestions suggestions={[t('agent.try.title'), t('agent.try.paper'), t('agent.try.space')]} onSelect={say} /> : null}
      <ChatComposer
        label={t('agent.ask')}
        placeholder={chosen ? t('agent.askAbout', { name: nameOf(chosen) }) : t('agent.ask')}
        status={busy ? 'streaming' : 'idle'}
        disabled={!!not && turns.length === 0}
        sendLabel={t('agent.send')}
        stopLabel={t('agent.stop')}
        recallValue={turns.at(-1)?.asked}
        onSubmit={say}
        layout="stacked"
        actions={
          <Toggle size="sm" tone="subtle" pressed={three} onPressedChange={setThree} disabled={busy}>
            <Columns3 aria-hidden />
            {t('agent.versions.ask')}
          </Toggle>
        }
        onStop={stop}
        footnote={t('agent.footnote')}
      />
    </section>
  )
}
