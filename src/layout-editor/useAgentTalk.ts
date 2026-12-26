import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useI18n } from '../i18n/context'
import type { MessageKey } from '../i18n/messages/zh'
import type { AxisPage } from '../page/types'
import { agentReady, askAgent } from '../workspace/agent'
import { readConfig } from '../workspace/api'
import type { AgentEvent, AgentFailure, AgentLine, AgentPlace, AgentReady, AgentRequest } from '../workspace/agentEvents'
import { createTalk, talkOf } from './agentTalks'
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
 * It works on when another poster is opened, and what it did is there when this one is opened again.
 */
export function useAgentTalk(editor: LayoutEditor, source: PageSource | undefined) {
  const { t } = useI18n()
  const elementName = useElementName()
  const [talk] = useState(() => (source ? talkOf(source.path) : createTalk()))
  const { turns, board, work } = useSyncExternalStore(talk.subscribe, talk.get)
  const setTurns = useCallback((change: (now: Turn[]) => Turn[]) => talk.set(({ turns }) => ({ turns: change(turns) })), [talk])
  const setWork = useCallback((change: (now?: Work) => Work | undefined) => talk.set(({ work }) => ({ work: change(work) })), [talk])
  const setBoard = useCallback((board?: number) => talk.set(() => ({ board })), [talk])
  const { root, outside, setGuest } = editor
  const kept = useRef({ root, outside })
  const lit = useRef<ReturnType<typeof setTimeout>>(undefined)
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
    setWork(() => ({ phase: 'done', label: '', on: changedPlaces(before, after), locked: [] }))
    lit.current = setTimeout(() => {
      setWork((now) => now && { ...now, phase: 'gone' })
      lit.current = setTimeout(() => setWork(() => undefined), FADE_MS)
    }, LIT_MS)
  }, [setWork])

  /** What the agent has so far, on the canvas of whatever editor the poster is open in. */
  const show = useCallback(
    (page?: AxisPage) => {
      talk.note({ guest: page })
      talk.run.stand?.setGuest(page)
    },
    [talk],
  )
  /** The change of a turn that came to the file while no editor was there to hear of it. */
  const land = useCallback(
    async (id: number, before: AxisPage) => {
      if (!source) return
      try {
        const { text } = await readConfig(source.path)
        const after = await source.read(text)
        setTurns((now) => now.map((turn) => (turn.id === id ? { ...turn, after } : turn)))
        // Opened again before the change was written: the news of it is still on its way there.
        const { stand } = talk.run
        if (stand && looksSame(stand.kept().root, before) && !looksSame(before, after)) talk.note({ awaited: { id, before } })
      } catch {
        // The file is gone or no page any more: there is nothing to compare with.
      }
    },
    [source, setTurns, talk],
  )

  useEffect(() => {
    const stand = { setGuest, kept: () => kept.current }
    talk.note({ stand })
    if (talk.run.guest) setGuest(talk.run.guest)
    return () => {
      if (talk.run.stand === stand) talk.note({ stand: undefined })
      clearTimeout(lit.current)
      setWork((now) => (now?.phase === 'done' || now?.phase === 'gone' ? undefined : now))
      if (!talk.run.awaited) return
      void land(talk.run.awaited.id, talk.run.awaited.before)
      talk.note({ awaited: undefined, guest: undefined })
    }
  }, [talk, setGuest, setWork, land])

  useEffect(() => {
    const last = kept.current
    kept.current = { root, outside }
    if (last.root === root) return
    if (last.outside === outside) {
      if (!talk.run.apart) talk.run.running?.abort()
    }
    else if (talk.run.awaited) {
      const { id, before } = talk.run.awaited
      light(before, root)
      talk.note({ awaited: undefined, guest: undefined })
      setTurns((now) => now.map((turn) => (turn.id === id ? { ...turn, after: root } : turn)))
    }
  }, [root, outside, light, talk, setTurns])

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
    if (!source || talk.run.running || !text.trim()) return
    const id = (turns.at(-1)?.id ?? 0) + 1
    const patch = (change: Partial<Turn>) => setTurns((now) => now.map((turn) => (turn.id === id ? { ...turn, ...change } : turn)))
    const before = root
    const began = outside
    const { stand } = talk.run
    const locked = before.elements.filter((element) => before.overrides?.[element.id]?.locked && !unlock?.includes(element.id))
    const at = (phase: 'read' | 'edit' | 'check', label: string, on = NOWHERE) => {
      setTurns((now) => now.map((turn) => (turn.id === id && turn.steps.at(-1) !== label ? { ...turn, steps: [...turn.steps, label] } : turn)))
      setWork(() => ({ phase, label, on, locked }))
    }
    const stop = new AbortController()
    talk.note({ running: stop })
    clearTimeout(lit.current)
    setTurns((now) => [...now, { id, asked: text.trim(), about: about && nameOf(about), selected: about, state: 'running', steps: [], before, ...(unlock && { goesOn: true }) }])
    at('read', t('agent.working'))
    /** The page with its edits so far, which has the names of what it added. */
    let latest = before
    let drafts = 0
    let landing: Promise<void> | undefined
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
            if (mine !== drafts || talk.run.running !== stop) return
            latest = page
            show(page)
          },
          // Half of a change may be no page; the next edit or the end shows more.
          () => undefined,
        )
      }
      if (event.kind === 'say') patch({ said: event.text })
      if (event.kind === 'error') patch({ state: 'failed', failure: event })
      if (event.kind === 'done') {
        talk.note({ session: event.session })
        patch({ state: 'done', done: event })
        if (!event.changed) return
        // Left, or left and opened again since: the file has the change.
        if (!stand || talk.run.stand !== stand) {
          landing = land(id, before)
          return
        }
        const now = stand.kept()
        // The file may have come in before this word of it.
        if (now.outside !== began) {
          light(before, now.root)
          patch({ after: now.root })
        } else talk.note({ awaited: { id, before } })
      }
    }
    try {
      // The agent reads the file: a change made by hand a moment ago has to be in it.
      await source.settle()
      await askAgent(source.path, { text: text.trim(), selected: about, session: talk.run.session, unlock }, hear, stop.signal)
      await landing
    } catch (error) {
      patch(stop.signal.aborted ? { state: 'stopped' } : { state: 'failed', failure: { reason: error instanceof TypeError ? 'off' : 'failed', message: error instanceof Error ? error.message : String(error) } })
    }
    talk.note({ running: undefined })
    // Written: what is shown stays until the file itself is in.
    if (!talk.run.awaited) show()
    setWork((now) => (now?.phase === 'done' ? now : undefined))
  }

  /** Asks for three versions at once. */
  async function sendVersions(text: string, about?: string) {
    if (!source || talk.run.running || !text.trim()) return
    const id = (turns.at(-1)?.id ?? 0) + 1
    setTurns((now) => [...now, { id, asked: text.trim(), about: about && nameOf(about), selected: about, state: 'running', steps: [], before: root, versions: [] }])
    setBoard(id)
    await makeVersions(id, root, { text: text.trim(), selected: about, versions: true })
  }

  /** Makes one version of the last request once more in its place, while the others go on or stand there. */
  async function remake({ id, asked, selected, before }: Turn, path: string, place: number) {
    if (talk.run.running && !talk.run.apart) return
    setTurns((now) => now.map((turn) => (turn.id === id ? { ...turn, state: 'running', versions: turn.versions?.map((version) => (version.path === path ? { path, state: 'running', step: t('agent.reading') } : version)) } : turn)))
    await makeVersions(id, before, { text: asked, selected, remake: { path, place } })
  }

  /** One request about versions of the turn `id`; the turn runs until the last such request is through. */
  async function makeVersions(id: number, before: AxisPage, request: AgentRequest) {
    if (!source) return
    const stop = talk.run.running ?? new AbortController()
    talk.note({ running: stop, apart: true })
    talk.note({ making: talk.run.making + 1 })
    const only = request.remake?.path
    const patch = (change: Partial<Turn> | ((turn: Turn) => Partial<Turn>)) => setTurns((now) => now.map((turn) => (turn.id === id ? { ...turn, ...(typeof change === 'function' ? change(turn) : change) } : turn)))
    const set = (path: string, change: Partial<Version>) => patch(({ versions }) => ({ versions: versions?.map((version) => (version.path === path ? { ...version, ...change } : version)) }))
    /** The newest page of each version; one that takes longer to read does not come in after it. */
    const order: Record<string, number> = {}
    const latest: Record<string, AxisPage> = {}
    const draw = (path: string, content: string, change: Partial<Version> = {}) => {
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
      if (event.kind === 'draft') void draw(path, event.text)
      if (event.kind === 'say') set(path, { said: event.text.replace(/[.\u3002]$/, '') })
      if (event.kind === 'error') set(path, { state: 'failed', why: event.reason === 'failed' ? event.message : t(event.reason === 'invalid' ? 'agent.invalid' : `agent.${event.reason}`) })
      if (event.kind === 'done') {
        if (!event.changed) set(path, { state: 'same' })
        else
          last.push(
            readConfig(path).then(({ text: whole }) => draw(path, whole, { state: 'done' })).catch((error: unknown) => set(path, { state: 'failed', why: error instanceof Error ? error.message : String(error) })),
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
    talk.note({ making: talk.run.making - 1 })
    // Those that were finished stay to be chosen.
    patch(({ versions, state }) => ({
      ...ending,
      ...(!talk.run.making && !ending.state && state === 'running' && { state: 'done' }),
      versions: versions?.map((version) => (version.state === 'running' && (!only || version.path === only) && (only || !talk.run.making || ending.state) ? { ...version, state: ending.state === 'stopped' ? 'stopped' : 'failed', why } : version)),
    }))
    if (talk.run.making) return
    talk.note({ apart: false, running: undefined })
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
      // Left and opened again since, the page is another object that says the same.
      const again = !!turn.after && looksSame(root, turn.after)
      if (root === turn.after) editor.undo()
      // One step back goes to the poster, not to the version that stood there.
      else if (again) editor.open(turn.before)
      editor.open(page)
      setTurns((now) => now.map((other) => (other.id === turn.id ? { ...other, picked: path, before: again ? turn.before : root, after: page } : other)))
      setBoard(undefined)
    },
    /** What the canvas marks. */
    work,
    nameOf,
    send,
    /** What is typed and not sent yet. */
    draft: talk.run.draft,
    setDraft: useCallback((draft: string) => talk.note({ draft }), [talk]),
    stop: useCallback(() => talk.run.running?.abort(), [talk]),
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
