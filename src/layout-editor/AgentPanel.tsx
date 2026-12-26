import { Button, ChatComposer, ChatConversation, ChatMessage, ChatMessageList, ChatSuggestions, ChatTypingIndicator } from '@atom63/ui-react'
import { useI18n } from '../i18n/context'
import { HoldButton } from './HoldButton'
import type { AgentTalk, Turn } from './useAgentTalk'

interface AgentPanelProps {
  talk: AgentTalk
  canUndo: boolean
  /** The chosen element, which what is said is about. */
  chosen?: string
}

/** The conversation beside a page of the local workspace: a sentence goes to the Claude Code on this computer, the page changes. */
export function AgentPanel({ talk: { turns, busy, nameOf, send, stop, takeBack, compare }, canUndo, chosen }: AgentPanelProps) {
  const { t } = useI18n()

  const outcome = ({ state, done, undone }: Turn) => {
    if (state === 'stopped') return t('agent.stopped')
    if (!done) return undefined
    if (undone) return t('agent.undone')
    const seconds = t('agent.took', { seconds: Math.round(done.ms / 1000) })
    if (done.kept.length) return `${t('agent.kept', { names: done.kept.map(nameOf).join(', ') })} ${seconds}`
    return done.changed ? seconds : `${t('agent.unchanged')} ${seconds}`
  }

  return (
    <section className="agent-panel" aria-label={t('agent.title')}>
      <h2 className="agent-panel__title">{t('agent.title')}</h2>
      <ChatConversation className="agent-panel__talk" jumpLabel={t('agent.latest')}>
        <ChatMessageList aria-label={t('agent.title')}>
          {turns.length === 0 ? <p className="agent-panel__note">{t('agent.empty')}</p> : null}
          {turns.flatMap((turn, index) => [
            <ChatMessage key={`${turn.id}-asked`} from="user" label={t('agent.you')}>
              {turn.about ? <span className="agent-panel__about">{turn.about}</span> : null}
              {turn.asked}
            </ChatMessage>,
            <ChatMessage
              key={`${turn.id}-said`}
              from="assistant"
              label={t('agent.name')}
              streaming={turn.state === 'running'}
              error={turn.error}
              actions={
                turn.done?.changed && !turn.undone && index === turns.length - 1 ? (
                  <>
                    <Button variant="ghost" tone="muted" size="xs" disabled={!canUndo} onClick={() => takeBack(turn)}>
                      {t('agent.undo')}
                    </Button>
                    <HoldButton label={t('agent.compare')} onHold={(held) => compare(held ? turn : undefined)} />
                  </>
                ) : undefined
              }
            >
              {turn.state === 'running' ? (
                <span className="agent-panel__step">
                  <ChatTypingIndicator label={t('agent.working')} />
                  {turn.doing}
                </span>
              ) : (
                turn.error ? undefined : turn.said
              )}
              {outcome(turn) ? <span className="agent-panel__note">{outcome(turn)}</span> : null}
            </ChatMessage>,
          ])}
        </ChatMessageList>
      </ChatConversation>
      {turns.length === 0 ? <ChatSuggestions suggestions={[t('agent.try.title'), t('agent.try.paper'), t('agent.try.space')]} onSelect={(text) => void send(text, chosen)} /> : null}
      <ChatComposer
        label={t('agent.ask')}
        placeholder={chosen ? t('agent.askAbout', { name: nameOf(chosen) }) : t('agent.ask')}
        status={busy ? 'streaming' : 'idle'}
        sendLabel={t('agent.send')}
        stopLabel={t('agent.stop')}
        recallValue={turns.at(-1)?.asked}
        onSubmit={(text) => void send(text, chosen)}
        onStop={stop}
        footnote={t('agent.footnote')}
      />
    </section>
  )
}
