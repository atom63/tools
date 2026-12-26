import { Button, Card, ChatTypingIndicator } from '@atom63/ui-react'
import { X } from 'lucide-react'
import { useI18n } from '../i18n/context'
import { StatusLine } from './AgentCards'
import { PageThumb } from './PageThumb'
import { pageChanges } from './pageChanges'
import { useChangeWords } from './useChangeWords'
import type { AgentTalk, Turn, Version } from './useAgentTalk'

/** Long side of a version's drawing on the board, px. */
const LARGE = 1400
/** How many changes a version on the board names. */
const LINES = 3

const LETTERS = ['A', 'B', 'C'] as const
const DIRECTIONS = ['agent.version.near', 'agent.version.layout', 'agent.version.colour'] as const

/** Where one version is: at work, done, or without a poster. */
function VersionState({ version }: { version: Version }) {
  const { t } = useI18n()
  if (version.state === 'running')
    return (
      <span className="agent-status">
        <ChatTypingIndicator label={t('agent.working')} />
        {version.step}
      </span>
    )
  if (version.state === 'done') return <StatusLine is="done">{t('agent.step.done')}</StatusLine>
  return <StatusLine is={version.state === 'failed' ? 'trouble' : 'still'}>{t(version.state === 'failed' ? 'agent.version.failed' : 'agent.version.same')}</StatusLine>
}

interface VersionsProps {
  turn: Turn
  talk: AgentTalk
}

/** Three versions in the conversation: small, with where each is, and the one that was chosen. */
export function VersionsCard({ turn, talk }: VersionsProps) {
  const { t } = useI18n()
  const { versions = [], picked } = turn
  const chosen = versions.findIndex(({ path }) => path === picked)
  const good = versions.filter(({ state }) => state === 'done').length
  const running = turn.state === 'running'
  const stands = picked !== undefined && talk.standing(turn) === 'now'
  return (
    <Card variant="filled" padding="none" className="agent-card">
      {running ? <span className="agent-panel__note">{t('agent.versions.working')}</span> : <StatusLine is={good ? 'done' : 'still'}>{stands ? t('agent.versions.picked', { letter: LETTERS[chosen] }) : t('agent.versions.ready', { count: good })}</StatusLine>}
      <div className="agent-card__three">
        {versions.map((version, index) => (
          <figure key={version.path} data-picked={(stands && index === chosen) || undefined}>
            <PageThumb page={version.page ?? turn.before} label={LETTERS[index]} />
            <figcaption>{LETTERS[index]}</figcaption>
          </figure>
        ))}
      </div>
      <div className="agent-card__foot">
        <Button variant="secondary" size="xs" disabled={talk.board === turn.id} onClick={() => talk.setBoard(turn.id)}>
          {t('agent.versions.open')}
        </Button>
        {stands ? (
          <Button variant="ghost" tone="muted" size="xs" onClick={() => talk.takeBack(turn)}>
            {t('agent.undo')}
          </Button>
        ) : null}
      </div>
    </Card>
  )
}

/** Three versions side by side in the canvas's place, each as far as it is; one becomes the poster. */
export function VersionsBoard({ turn, talk }: VersionsProps) {
  const { t } = useI18n()
  const wordsOf = useChangeWords()
  const { versions = [], before } = turn
  return (
    <section className="versions-board" aria-label={t('agent.versions')}>
      <header className="versions-board__head">
        <h2 className="agent-panel__title">{turn.asked}</h2>
        <Button variant="ghost" tone="muted" size="icon-sm" aria-label={t('agent.versions.close')} onClick={() => talk.setBoard(undefined)}>
          <X aria-hidden />
        </Button>
      </header>
      <ul className="versions-board__list">
        {versions.map((version, index) => {
          const changes = version.page && version.state === 'done' ? pageChanges(before, version.page) : []
          const { page } = version
          return (
            <li key={version.path} className="versions-board__version" data-state={version.state}>
              <div className="versions-board__name">
                <strong>{LETTERS[index]}</strong>
                <span className="agent-panel__note">{t(DIRECTIONS[index])}</span>
              </div>
              <div className="versions-board__picture">
                <PageThumb page={page ?? before} label={LETTERS[index]} side={LARGE} />
              </div>
              <VersionState version={version} />
              {version.state === 'failed' ? <span className="agent-panel__note">{version.why}</span> : null}
              {changes.length ? (
                <ul className="agent-card__changes">
                  {changes.slice(0, LINES).map((change) => (
                    <li key={change.kind === 'field' ? change.field : change.element.id}>{wordsOf(change, { before, after: version.page ?? before })}</li>
                  ))}
                  {changes.length > LINES ? <li className="agent-panel__note">{t('agent.change.more', { count: changes.length - LINES })}</li> : null}
                </ul>
              ) : null}
              {version.state === 'done' && page ? (
                <Button variant="secondary" size="sm" onClick={() => talk.pick(turn, version)}>
                  {t('agent.versions.use', { letter: LETTERS[index] })}
                </Button>
              ) : null}
            </li>
          )
        })}
      </ul>
      <p className="agent-panel__note">{t('agent.versions.kept')}</p>
    </section>
  )
}
