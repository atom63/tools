import { Button, ChatComposer, ChatConversation, ChatMessage, ChatMessageList, ChatSuggestions, ChatTypingIndicator } from '@atom63/ui-react'
import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n/context'
import { askAgent } from '../workspace/agent'
import type { AgentEvent } from '../workspace/agentEvents'
import { useElementName } from './useElementName'
import type { LayoutEditor } from './useLayoutEditor'

interface Turn {
  id: number
  asked: string
  /** The name of the element it was about. */
  about?: string
  state: 'running' | 'done' | 'stopped' | 'failed'
  step?: 'read' | 'edit' | 'check'
  said?: string
  error?: string
  done?: Extract<AgentEvent, { kind: 'done' }>
  /** The person took the change back. */
  undone?: true
}

interface AgentPanelProps {
  editor: LayoutEditor
  /** The page's file in the workspace folder. */
  path: string
  selected?: string
}

/** The conversation beside a page of the local workspace: a sentence goes to the Claude Code on this computer, the page changes. */
export function AgentPanel({ editor, path, selected }: AgentPanelProps) {
  const { t } = useI18n()
  const elementName = useElementName()
  const [turns, setTurns] = useState<Turn[]>([])
  const session = useRef<string>(undefined)
  const running = useRef<AbortController>(undefined)
  useEffect(() => () => running.current?.abort(), [])
  const busy = turns.at(-1)?.state === 'running'
  const { page } = editor
  const nameOf = (id: string) => {
    const element = page.elements.find((other) => other.id === id)
    return element ? elementName(element, page.sheets) : id
  }
  const chosen = selected && page.elements.some(({ id }) => id === selected) ? selected : undefined

  async function send(text: string) {
    if (busy || !text.trim()) return
    const id = (turns.at(-1)?.id ?? 0) + 1
    const patch = (change: Partial<Turn>) => setTurns((now) => now.map((turn) => (turn.id === id ? { ...turn, ...change } : turn)))
    setTurns((now) => [...now, { id, asked: text.trim(), about: chosen && nameOf(chosen), state: 'running' }])
    const stop = new AbortController()
    running.current = stop
    const hear = (event: AgentEvent) => {
      if (event.kind === 'step') patch({ step: event.step })
      if (event.kind === 'say') patch({ said: event.text })
      if (event.kind === 'error') patch({ state: 'failed', error: event.reason === 'failed' ? t('agent.failed', { error: event.message }) : t(`agent.${event.reason}`) })
      if (event.kind === 'done') {
        session.current = event.session
        patch({ state: 'done', done: event })
      }
    }
    try {
      await askAgent(path, { text: text.trim(), selected: chosen, session: session.current }, hear, stop.signal)
    } catch (error) {
      patch(stop.signal.aborted ? { state: 'stopped' } : { state: 'failed', error: t('agent.failed', { error: error instanceof Error ? error.message : String(error) }) })
    }
  }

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
                  <Button
                    variant="ghost"
                    tone="muted"
                    size="xs"
                    disabled={!editor.canUndo}
                    onClick={() => {
                      editor.undo()
                      setTurns((now) => now.map((other) => (other.id === turn.id ? { ...other, undone: true } : other)))
                    }}
                  >
                    {t('agent.undo')}
                  </Button>
                ) : undefined
              }
            >
              {turn.state === 'running' ? (
                <span className="agent-panel__step">
                  <ChatTypingIndicator label={t('agent.working')} />
                  {t(turn.step === 'check' ? 'agent.checking' : turn.step === 'edit' ? 'agent.editing' : turn.step === 'read' ? 'agent.reading' : 'agent.working')}
                </span>
              ) : (
                turn.error ? undefined : turn.said
              )}
              {outcome(turn) ? <span className="agent-panel__note">{outcome(turn)}</span> : null}
            </ChatMessage>,
          ])}
        </ChatMessageList>
      </ChatConversation>
      {turns.length === 0 ? <ChatSuggestions suggestions={[t('agent.try.title'), t('agent.try.paper'), t('agent.try.space')]} onSelect={(text) => void send(text)} /> : null}
      <ChatComposer
        label={t('agent.ask')}
        placeholder={chosen ? t('agent.askAbout', { name: nameOf(chosen) }) : t('agent.ask')}
        status={busy ? 'streaming' : 'idle'}
        sendLabel={t('agent.send')}
        stopLabel={t('agent.stop')}
        recallValue={turns.at(-1)?.asked}
        onSubmit={(text) => void send(text)}
        onStop={() => running.current?.abort()}
        footnote={t('agent.footnote')}
      />
    </section>
  )
}
