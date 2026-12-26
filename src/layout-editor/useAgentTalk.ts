import { useCallback, useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n/context'
import type { MessageKey } from '../i18n/messages/zh'
import type { AxisPage } from '../page/types'
import { agentReady, askAgent } from '../workspace/agent'
import { readConfig } from '../workspace/api'
import type { AgentEvent, AgentFailure, AgentLine, AgentPlace, AgentReady, AgentRequest } from '../workspace/agentEvents'
import type { PageElement } from './document'
import { pageChanges } from './pageChanges'
import { useElementName } from './useElementName'
import type { LayoutEditor, PageSource } from './useLayoutEditor'

/** One of the versions made at once. */
export interface Version {
  /** Its file. */
  path: string
  state: 'running' | 'done' | 'same' | 'stopped' | 'failed'
  /** What is done to it now, in words. */
  step: string
  /** As far as it is. */
  page?: AxisPage
  /** What sets it apart, in its maker's words. */
  said?: string
  why?: string
}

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
  /** The versions it asked for, and the file of the one that became the page. */
  versions?: Version[]
  picked?: string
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

/** The two draw the same picture: a lock is none of it. */
const looksSame = (a: AxisPage, b: AxisPage) => a === b || pageChanges(a, b).length === 0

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
  /** The turn whose versions stand side by side over the canvas. */
  const [board, setBoard] = useState<number>()
  /** Versions are files of their own, so a change by hand does not disturb them. */
  const apart = useRef(false)
  /** How many requests about versions are out: the three at once, and any made again. */
  const making = useRef(0)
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
    if (last.outside === outside) {
      if (!apart.current) running.current?.abort()
    }
    else if (awaited.current) {
      const { id, before } = awaited.current
      light(before, root)
      awaited.current = undefined
      setTurns((now) => now.map((turn) => (turn.id === id ? { ...turn, after: root } : turn)))
    }
  }, [root, outside, light])

  /** What an edit is about, in words; `page` has the names of what it added. */
  const editWords = (on: AgentPlace, page: AxisPage) => {
    const names = [
      ...on.elements.map((item) => page.elements.find((element) => element.id === item)).flatMap((element) => (element ? [t('agent.named', { name: elementName(element, page.sheets) })] : [])),
      ...on.fields.flatMap((field) => FIELD_NAMES[field] ?? []).map((key) => t(key)),
    ]
    return names.length ? t('agent.on', { names: names.slice(0, 2).join(', ') }) : t('agent.editing')
  }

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
    const editing = (on: AgentPlace) => at('edit', editWords(on, latest), on)
    const hear = (event: AgentLine) => {
      if (stop.signal.aborted || event.kind === 'versions') return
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
      // The agent reads the file: a change made by hand a moment ago has to be in it.
      await source.settle()
      await askAgent(source.path, { text: text.trim(), selected: about, session: session.current, unlock }, hear, stop.signal)
    } catch (error) {
      patch(stop.signal.aborted ? { state: 'stopped' } : { state: 'failed', failure: { reason: error instanceof TypeError ? 'off' : 'failed', message: error instanceof Error ? error.message : String(error) } })
    }
    running.current = undefined
    // Written: what is shown stays until the file itself is in.
    if (!awaited.current) setGuest(undefined)
    setWork((now) => (now?.phase === 'done' ? now : undefined))
  }

  /** Asks for three versions at once. */
  async function sendVersions(text: string, about?: string) {
    if (!source || running.current || !text.trim()) return
    const id = (turns.at(-1)?.id ?? 0) + 1
    setTurns((now) => [...now, { id, asked: text.trim(), about: about && nameOf(about), selected: about, state: 'running', steps: [], before: root, versions: [] }])
    setBoard(id)
    await makeVersions(id, root, { text: text.trim(), selected: about, versions: true })
  }

  /** Makes one version of the last request once more in its place, while the others go on or stand there. */
  async function remake({ id, asked, selected, before }: Turn, path: string, place: number) {
    if (running.current && !apart.current) return
    setTurns((now) => now.map((turn) => (turn.id === id ? { ...turn, state: 'running', versions: turn.versions?.map((version) => (version.path === path ? { path, state: 'running', step: t('agent.reading') } : version)) } : turn)))
    await makeVersions(id, before, { text: asked, selected, remake: { path, place } })
  }

  /** One request about versions of the turn `id`; the turn runs until the last such request is through. */
  async function makeVersions(id: number, before: AxisPage, request: AgentRequest) {
    if (!source) return
    const stop = running.current ?? new AbortController()
    running.current = stop
    apart.current = true
    making.current += 1
    const only = request.remake?.path
    const patch = (change: Partial<Turn> | ((turn: Turn) => Partial<Turn>)) => setTurns((now) => now.map((turn) => (turn.id === id ? { ...turn, ...(typeof change === 'function' ? change(turn) : change) } : turn)))
    const set = (path: string, change: Partial<Version>) => patch(({ versions }) => ({ versions: versions?.map((version) => (version.path === path ? { ...version, ...change } : version)) }))
    /** The newest page of each version; one that takes longer to read does not come in after it. */
    const order: Record<string, number> = {}
    const latest: Record<string, AxisPage> = {}
    const show = (path: string, content: string, change: Partial<Version> = {}) => {
      const mine = (order[path] = (order[path] ?? 0) + 1)
      return source.read(content).then(
        (page) => {
          if (mine !== order[path]) return
          latest[path] = page
          set(path, { page, ...change })
        },
        // Half of a change may be no page.
        () => undefined,
      )
    }
    const last: Promise<unknown>[] = []
    const hear = (event: AgentLine) => {
      if (stop.signal.aborted) return
      if (event.kind === 'versions') return patch({ versions: event.paths.map((path) => ({ path, state: 'running', step: t('agent.reading') })) })
      const path = event.version
      if (!path) return event.kind === 'error' ? patch({ state: 'failed', failure: event }) : undefined
      if (event.kind === 'step') set(path, { step: event.step === 'edit' ? editWords(event.on ?? NOWHERE, latest[path] ?? before) : t(event.step === 'check' ? 'agent.checking' : 'agent.reading') })
      if (event.kind === 'draft') void show(path, event.text)
      if (event.kind === 'say') set(path, { said: event.text.replace(/[.\u3002]$/, '') })
      if (event.kind === 'error') set(path, { state: 'failed', why: event.reason === 'failed' ? event.message : t(event.reason === 'invalid' ? 'agent.invalid' : `agent.${event.reason}`) })
      if (event.kind === 'done') {
        if (!event.changed) set(path, { state: 'same' })
        else
          last.push(
            readConfig(path).then(({ text: whole }) => show(path, whole, { state: 'done' })).catch((error: unknown) => set(path, { state: 'failed', why: error instanceof Error ? error.message : String(error) })),
          )
      }
    }
    let ending: Partial<Turn> = {}
    let why: string | undefined
    try {
      // The agent reads the file: a change made by hand a moment ago has to be in it.
      await source.settle()
      await askAgent(source.path, request, hear, stop.signal)
      await Promise.all(last)
    } catch (error) {
      if (stop.signal.aborted) ending = { state: 'stopped' }
      else {
        why = error instanceof Error ? error.message : String(error)
        // One that could not be asked for again says so in its own place.
        if (!only) ending = { state: 'failed', failure: { reason: error instanceof TypeError ? 'off' : 'failed', message: why } }
      }
    }
    making.current -= 1
    // Those that were finished stay to be chosen.
    patch(({ versions, state }) => ({
      ...ending,
      ...(!making.current && !ending.state && state === 'running' && { state: 'done' }),
      versions: versions?.map((version) => (version.state === 'running' && (!only || version.path === only) && (only || !making.current || ending.state) ? { ...version, state: ending.state === 'stopped' ? 'stopped' : 'failed', why } : version)),
    }))
    if (making.current) return
    apart.current = false
    running.current = undefined
  }

  return {
    turns,
    busy,
    /** It works on this very page. */
    here: busy && !turns.at(-1)?.versions,
    sendVersions,
    /** Undefined where a version cannot be made again: a later request came, or the poster is another by now. */
    remake: (turn: Turn) => (turn.id === turns.at(-1)?.id && turn.picked === undefined && looksSame(root, turn.before) ? (path: string, place: number) => void remake(turn, path, place) : undefined),
    board,
    setBoard,
    /** Makes a version the page, in place of one chosen before; one step back undoes it. */
    pick(turn: Turn, { path, page }: Version) {
      if (!page) return
      if (turn.after && root === turn.after) editor.undo()
      editor.open(page)
      setTurns((now) => now.map((other) => (other.id === turn.id ? { ...other, picked: path, before: turn.after && root === turn.after ? turn.before : root, after: page } : other)))
      setBoard(undefined)
    },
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
    standing: ({ before, after }: Turn) => (after && looksSame(root, after) ? 'now' : looksSame(root, before) ? 'back' : 'later'),
    /** Takes the change back that the page stands at; an element locked since is no reason to keep it. */
    takeBack: ({ before, after }: Turn) => (root === after ? editor.undo() : editor.open(before)),
    /** Brings a change back that was taken back. */
    bringBack: ({ before, after }: Turn) => (root === before && editor.canRedo ? editor.redo() : after && editor.open(after)),
    /** Says the same thing once more. */
    again: (turn: Turn) => void (turn.versions ? sendVersions : send)(turn.asked, turn.selected),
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
