import { ChatApproval, ChatComposer, ChatConversation, ChatMessage, ChatMessageList, ChatSuggestions, FeedbackState, Toggle } from '@atom63/ui-react'
import { Columns3, Lock } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n/context'
import { AtWork, ChangeRow, Failure, Left } from './AgentCards'
import { Said } from './AgentWords'
import { VersionsRow } from './AgentVersions'
import type { AgentTalk, Turn } from './useAgentTalk'

interface AgentPanelProps {
  talk: AgentTalk
  /** The chosen element, which what is said is about. */
  chosen?: string
}

/** What the agent does and did for one request: what it does while it works, then what came of it. */
function Answer({ turn, talk, old }: { turn: Turn; talk: AgentTalk; /** It was there when the conversation was opened: it does not come in once more. */ old: boolean }) {
  const { t, locale } = useI18n()
  const { done, state, steps } = turn
  const running = state === 'running'
  const names = done?.kept.map((id) => t('agent.named', { name: talk.nameOf(id) })) ?? []
  const locked = new Intl.ListFormat(locale, { type: 'conjunction' }).format(names)
  return (
    <div className="agent-answer" data-old={old || undefined}>
      {turn.versions?.length ? <VersionsRow turn={turn} talk={talk} /> : running ? <AtWork>{steps.at(-1) ?? t('agent.working')}</AtWork> : null}
      {/* The question about the lock says what was not done. */}
      {running || !turn.said || turn.failure || (names.length && !done?.changed) ? null : <Said text={turn.said} />}
      {done?.changed ? <ChangeRow turn={turn} talk={talk} /> : null}
      <Left turn={turn} talk={talk} />
      {!names.length ? null : turn.answer ? (
        <p className="agent-panel__note">{t(turn.answer === 'allowed' ? 'agent.unlock.done' : 'agent.unlock.kept', { names: locked })}</p>
      ) : (
        <ChatApproval
          className="agent-panel__turn"
          icon={<Lock />}
          title={t('agent.unlock', { names: locked })}
          status="requested"
          allowLabel={t('agent.unlock.yes')}
          denyLabel={t('agent.unlock.no')}
          onAllow={talk.busy ? undefined : () => talk.answer(turn, 'allowed')}
          onDeny={() => talk.answer(turn, 'denied')}
        />
      )}
      {state === 'stopped' ? <p className="agent-panel__note">{t('agent.stopped')}</p> : null}
      <Failure turn={turn} talk={talk} />
    </div>
  )
}

/** The conversation beside a page of the local workspace: a sentence goes to the Claude Code on this computer, the page changes. */
export function AgentPanel({ talk, chosen }: AgentPanelProps) {
  const { t } = useI18n()
  const { turns, busy, nameOf, send, stop, ready, look } = talk
  /** What is sent next asks for three versions. */
  const [three, setThree] = useState(false)
  const say = (text: string) => {
    talk.setDraft('')
    void (three ? talk.sendVersions : send)(text, chosen)
    // For one request: the next is most often about the version that was chosen.
    setThree(false)
  }
  /** The last answer that was whole when the conversation was opened. */
  const [opened] = useState(() => turns.findLast(({ state }) => state !== 'running')?.id ?? 0)
  const [typed] = useState(talk.draft)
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
                <ChatMessage className="agent-panel__turn" key={`${turn.id}-asked`} from="user" label={t('agent.you')}>
                  {turn.about ? <span className="agent-panel__about">{turn.about}</span> : null}
                  {turn.asked}
                </ChatMessage>
              ),
              <ChatMessage className="agent-panel__turn" key={`${turn.id}-said`} from="assistant" label={t('agent.name')} streaming={turn.state === 'running'}>
                <Answer turn={turn} talk={talk} old={turn.id <= opened && turn.state !== 'running'} />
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
        defaultValue={typed}
        onValueChange={talk.setDraft}
        onSubmit={say}
        layout="stacked"
        actions={
          <Toggle size="sm" tone="subtle" pressed={three} onPressedChange={setThree} disabled={busy}>
            <Columns3 aria-hidden />
            {t('agent.versions.ask')}
          </Toggle>
        }
        onStop={stop}
        footnote={<span className="agent-panel__foot">{t('agent.footnote')}</span>}
      />
    </section>
  )
}
