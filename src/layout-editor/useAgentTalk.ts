import { useCallback, useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n/context'
import type { MessageKey } from '../i18n/messages/zh'
import type { AxisPage } from '../page/types'
import { agentReady, askAgent } from '../workspace/agent'
import type { AgentEvent, AgentFailure, AgentPlace, AgentReady } from '../workspace/agentEvents'
import type { PageElement } from './document'
import { useElementName } from './useElementName'
import type { LayoutEditor, PageSource } from './useLayoutEditor'

export interface Turn {
  id: number
  asked: string
  /** The name of the element it was about. */
  about?: string
  state: 'running' | 'done' | 'stopped' | 'failed'
  /** The id of that element. */
  selected?: string
  /** What it did so far, in words; the last is what it does now. */
  steps: string[]
  said?: string
  /** `off`: the studio itself does not answer. */
  failure?: { reason: AgentFailure | 'off'; message: string; resets?: string }
  done?: Extract<AgentEvent, { kind: 'done' }>
  /** The page before the change. */
  before: AxisPage
  /** The page once the change had come in. */
  after?: AxisPage
  /** The request before this one goes on here, with what was locked open. */
  goesOn?: true
  /** What the person said to unlocking what is locked. */
  answer?: 'allowed' | 'denied'
}

/** What the canvas shows of the agent: where it is, or, once it is `done`, what is different now, until that is `gone`. */
export interface Work {
  phase: 'read' | 'edit' | 'check' | 'done' | 'gone'
  label: string
  on: AgentPlace
  /** What it will not touch. */
  locked: PageElement[]
}

const NOWHERE: AgentPlace = { elements: [], fields: [] }
/** How long what changed stays marked, and what the mark has to fade out. */
const LIT_MS = 1400
const FADE_MS = 1000
const FIELD_NAMES: Partial<Record<string, MessageKey>> = {
  canvas: 'page.ratio',
  palette: 'page.palette',
  grid: 'page.grid',
  paper: 'page.paper',
  effects: 'page.effects',
  finish: 'page.finish',
  wear: 'page.wear',
  fold: 'page.fold',
  film: 'page.film',
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Where `after` is not as `before`. */
export function changedPlaces(before: AxisPage, after: AxisPage): AgentPlace {
  const elements = after.elements.filter((element) => !same(element, before.elements.find(({ id }) => id === element.id)) || !same(before.overrides?.[element.id], after.overrides?.[element.id]))
  const fields = Object.keys(FIELD_NAMES).filter((key) => !same(before[key as keyof AxisPage], after[key as keyof AxisPage]))
  return { elements: elements.map(({ id }) => id), fields }
}

/**
 * The conversation about a page of the local workspace. While the agent works, the page it has so far stands on the
 * canvas in place of the kept one, which only changes when the finished file comes in; a change by hand stops the agent.
 */
export function useAgentTalk(editor: LayoutEditor, source: PageSource | undefined) {
  const { t } = useI18n()
  const elementName = useElementName()
  const [turns, setTurns] = useState<Turn[]>([])
  const [work, setWork] = useState<Work>()
  const session = useRef<string>(undefined)
  const running = useRef<AbortController>(undefined)
  const { root, outside, setGuest } = editor
  const kept = useRef({ root, outside })
  const lit = useRef<ReturnType<typeof setTimeout>>(undefined)
  /** The page before a change that is written and has not come in yet. */
  const awaited = useRef<{ id: number; before: AxisPage }>(undefined)
  const busy = turns.at(-1)?.state === 'running'
  const [ready, setReady] = useState<AgentReady | 'off'>()
  const workspace = !!source
  const look = useCallback(() => void agentReady().then(setReady), [])
  useEffect(() => {
    if (workspace) look()
  }, [workspace, look])

  const nameOf = useCallback(
    (id: string) => {
      const element = root.elements.find((other) => other.id === id)
      return element ? elementName(element, root.sheets) : id
    },
    [root, elementName],
  )

  const light = useCallback((before: AxisPage, after: AxisPage) => {
    clearTimeout(lit.current)
    setWork({ phase: 'done', label: '', on: changedPlaces(before, after), locked: [] })
    lit.current = setTimeout(() => {
      setWork((now) => now && { ...now, phase: 'gone' })
      lit.current = setTimeout(() => setWork(undefined), FADE_MS)
    }, LIT_MS)
  }, [])

  useEffect(
    () => () => {
      running.current?.abort()
      clearTimeout(lit.current)
    },
    [],
  )

  useEffect(() => {
    const last = kept.current
    kept.current = { root, outside }
    if (last.root === root) return
    if (last.outside === outside) running.current?.abort()
    else if (awaited.current) {
      const { id, before } = awaited.current
      light(before, root)
      awaited.current = undefined
      setTurns((now) => now.map((turn) => (turn.id === id ? { ...turn, after: root } : turn)))
    }
  }, [root, outside, light])

  /** `unlock`: locked elements it may change this once. */
  async function send(text: string, about?: string, unlock?: string[]) {
    if (!source || running.current || !text.trim()) return
    const id = (turns.at(-1)?.id ?? 0) + 1
    const patch = (change: Partial<Turn>) => setTurns((now) => now.map((turn) => (turn.id === id ? { ...turn, ...change } : turn)))
    const before = root
    const began = outside
    const locked = before.elements.filter((element) => before.overrides?.[element.id]?.locked && !unlock?.includes(element.id))
    const at = (phase: 'read' | 'edit' | 'check', label: string, on = NOWHERE) => {
      setTurns((now) => now.map((turn) => (turn.id === id && turn.steps.at(-1) !== label ? { ...turn, steps: [...turn.steps, label] } : turn)))
      setWork({ phase, label, on, locked })
    }
    const stop = new AbortController()
    running.current = stop
    clearTimeout(lit.current)
    setTurns((now) => [...now, { id, asked: text.trim(), about: about && nameOf(about), selected: about, state: 'running', steps: [], before, ...(unlock && { goesOn: true }) }])
    at('read', t('agent.working'))
    /** The page with its edits so far, which has the names of what it added. */
    let latest = before
    let drafts = 0
    const editing = (on: AgentPlace) => {
      const names = [
        ...on.elements.map((item) => latest.elements.find((element) => element.id === item)).flatMap((element) => (element ? [t('agent.named', { name: elementName(element, latest.sheets) })] : [])),
        ...on.fields.flatMap((field) => FIELD_NAMES[field] ?? []).map((key) => t(key)),
      ]
      at('edit', names.length ? t('agent.on', { names: names.slice(0, 2).join(', ') }) : t('agent.editing'), on)
    }
    const hear = (event: AgentEvent) => {
      if (stop.signal.aborted) return
      if (event.kind === 'step') {
        if (event.step === 'edit') editing(event.on ?? NOWHERE)
        else at(event.step, t(event.step === 'check' ? 'agent.checking' : 'agent.reading'))
      }
      if (event.kind === 'draft') {
        drafts += 1
        const mine = drafts
        source.read(event.text).then(
          (page) => {
            if (mine !== drafts || running.current !== stop) return
            latest = page
            setGuest(page)
          },
          // Half of a change may be no page; the next edit or the end shows more.
          () => undefined,
        )
      }
      if (event.kind === 'say') patch({ said: event.text })
      if (event.kind === 'error') patch({ state: 'failed', failure: event })
      if (event.kind === 'done') {
        session.current = event.session
        patch({ state: 'done', done: event })
        if (!event.changed) return
        // The file may have come in before this word of it.
        if (kept.current.outside !== began) {
          light(before, kept.current.root)
          patch({ after: kept.current.root })
        } else awaited.current = { id, before }
      }
    }
    try {
      await askAgent(source.path, { text: text.trim(), selected: about, session: session.current, unlock }, hear, stop.signal)
    } catch (error) {
      patch(stop.signal.aborted ? { state: 'stopped' } : { state: 'failed', failure: { reason: error instanceof TypeError ? 'off' : 'failed', message: error instanceof Error ? error.message : String(error) } })
    }
    running.current = undefined
    // Written: what is shown stays until the file itself is in.
    if (!awaited.current) setGuest(undefined)
    setWork((now) => (now?.phase === 'done' ? now : undefined))
  }

  return {
    turns,
    busy,
    /** What the canvas marks. */
    work,
    nameOf,
    send,
    stop: useCallback(() => running.current?.abort(), []),
    /** Whether Claude Code can be asked; undefined until that is known. */
    ready,
    /** Asks that again. */
    look,
    /** Whether the page is as a turn left it, back as it was before, or something else by now. */
    standing: ({ before, after }: Turn) => (root === after ? 'now' : root === before ? 'back' : 'later'),
    /** Takes the change back that the page stands at. */
    takeBack: editor.undo,
    canRedo: editor.canRedo,
    redo: editor.redo,
    /** Says the same thing once more. */
    again: (turn: Turn) => void send(turn.asked, turn.selected),
    /** The person's word on what is locked: a yes sends the request again with those elements open. */
    answer(turn: Turn, answer: 'allowed' | 'denied') {
      setTurns((now) => now.map((other) => (other.id === turn.id ? { ...other, answer } : other)))
      if (answer === 'allowed') void send(turn.asked, turn.selected, turn.done?.kept)
    },
    /** Shows the page as it was before a change, until it is called without one. */
    compare: (turn?: Turn) => setGuest(turn?.before),
  }
}

export type AgentTalk = ReturnType<typeof useAgentTalk>
