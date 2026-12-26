import { Button } from '@atom63/ui-react'
import { X } from 'lucide-react'
import { Hint } from '../components/Hint'
import { useI18n } from '../i18n/context'
import type { MessageKey } from '../i18n/messages/zh'
import { AtWork, TakeBack } from './AgentCards'
import { Said, Swap } from './AgentWords'
import { PageThumb } from './PageThumb'
import { pageChanges } from './pageChanges'
import { useChangeWords } from './useChangeWords'
import type { AgentTalk, Turn, Version } from './useAgentTalk'

/** Long side of a version's drawing on the board, px. */
const LARGE = 1400

/** What sets each apart from the start, in the order the studio makes them (DIRECTIONS in cli/agent.ts). */
const WAYS: MessageKey[] = ['agent.version.way.0', 'agent.version.way.1', 'agent.version.way.2']

interface VersionsProps {
  turn: Turn
  talk: AgentTalk
}

/** The versions in the conversation: a line while they stand over the canvas, and their small pictures as the way back to them. */
export function VersionsRow({ turn, talk }: VersionsProps) {
  const { t } = useI18n()
  const { versions = [], picked } = turn
  const good = versions.filter(({ state }) => state === 'done').length
  const open = talk.board === turn.id
  const stands = picked !== undefined && talk.standing(turn) === 'now'
  return (
    <>
      {turn.state === 'running' ? <AtWork still={open}>{t('agent.versions.working')}</AtWork> : <Said key={stands ? 'picked' : 'ready'} text={t(!good ? 'agent.versions.none' : stands ? 'agent.versions.picked' : 'agent.versions.ready')} />}
      {open ? null : (
        <div className="agent-row">
          <Hint label={t('agent.versions.open')}>
            {/* eslint-disable-next-line atom63/no-raw-control -- one press on three small pictures together; MediaTile holds one */}
            <button type="button" className="agent-row__versions" aria-label={t('agent.versions.open')} onClick={() => talk.setBoard(turn.id)}>
              {versions.map(({ path, page }, index) => (
                <span key={path} className="agent-row__picture" data-picked={(stands && path === picked) || undefined}>
                  <PageThumb page={page ?? turn.before} label={t('agent.version', { number: index + 1 })} />
                </span>
              ))}
            </button>
          </Hint>
          <span className="agent-row__what" />
          {stands ? <TakeBack turn={turn} talk={talk} /> : null}
        </div>
      )}
    </>
  )
}

/** One version, as large as the board allows; pressing the picture makes it the poster. */
function VersionPicture({ version, number, turn, talk }: VersionsProps & { version: Version; number: number }) {
  const { t } = useI18n()
  const wordsOf = useChangeWords()
  const { before } = turn
  const { page, state } = version
  const differs = () => {
    const [first] = page ? pageChanges(before, page) : []
    return first && page ? wordsOf(first, { before, after: page }) : undefined
  }
  const line = {
    running: () => version.step,
    done: () => version.said ?? differs(),
    same: () => t('agent.version.same'),
    stopped: () => t('agent.version.stopped'),
    failed: () => [t('agent.version.failed'), version.why].filter(Boolean).join(t('agent.list')),
  }[state]()
  const again = state === 'running' || state === 'done' ? undefined : talk.remake(turn)
  const way = WAYS[number - 1]
  return (
    <li className="versions-board__version" data-state={state}>
      <div className="versions-board__picture">
        <PageThumb page={page ?? before} label={t('agent.version', { number })} side={LARGE} />
        {state === 'done' && page ? (
          // eslint-disable-next-line atom63/no-raw-control -- lies over the picture of the whole poster, which is what is pressed; MediaTile crops to its own shapes and stays pressed
          <button type="button" className="versions-board__pick" aria-label={t('agent.versions.use', { number })} onClick={() => talk.pick(turn, version)}>
            <span className="versions-board__use" aria-hidden>
              {t('agent.versions.this')}
            </span>
          </button>
        ) : null}
        {again ? (
          <Button className="versions-board__again" variant="secondary" size="sm" aria-label={t('agent.version.again', { number })} onClick={() => again(version.path, number - 1)}>
            {t('agent.again')}
          </Button>
        ) : null}
      </div>
      <div className="versions-board__line">
        {way ? <p className="versions-board__way">{t(way)}</p> : null}
        <Swap text={line ?? ''} />
      </div>
    </li>
  )
}

/** The versions side by side in the canvas's place, each as far as it is; the one that is pressed becomes the poster. */
export function VersionsBoard({ turn, talk }: VersionsProps) {
  const { t } = useI18n()
  return (
    <section className="versions-board" aria-label={t('agent.versions')}>
      <ul className="versions-board__list">
        {turn.versions?.map((version, index) => (
          <VersionPicture key={version.path} version={version} number={index + 1} turn={turn} talk={talk} />
        ))}
      </ul>
      <Hint label={t('agent.versions.close')}>
        <Button className="versions-board__close" variant="ghost" tone="muted" size="icon-sm" aria-label={t('agent.versions.close')} onClick={() => talk.setBoard(undefined)}>
          <X aria-hidden />
        </Button>
      </Hint>
    </section>
  )
}
