import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { createInterface } from 'node:readline'
import type { Plugin } from 'vite'
import type { AgentEvent, AgentFailure, AgentLine, AgentReady, AgentRequest } from '../src/workspace/agentEvents'
import { EditStream, type StreamEvent } from './agentEdits'
import { body, configPath, Refused, writeWhole } from './workspace'

/*
 * The conversation beside a page in the local studio: a sentence goes to the Claude Code installed on this computer,
 * under its own sign-in, and the page it writes comes back. It works on a copy in a folder of its own with nothing
 * but Read and Edit, so the page on screen only ever becomes a whole, valid version, and no other file is in reach.
 */

const REPOSITORY = resolve(import.meta.dirname, '..')
const COPY = 'page.axis.json'
/** The program asked; a check puts a stand-in here. */
const program = () => process.env.AXIS_AGENT ?? 'claude'

type Json = Record<string, unknown>
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** `after` with every element locked in `before` as it was there, and the ids of those that had been changed. */
export function keepLocked(before: Json, after: Json): { page: Json; kept: string[] } {
  // No page at all: the check after this says so, and putting elements into it would hide that.
  if (!Array.isArray(after.elements)) return { page: after, kept: [] }
  const elements = (page: Json) => (Array.isArray(page.elements) ? (page.elements as Json[]) : [])
  const overrides = (page: Json) => (page.overrides ?? {}) as Record<string, Json | undefined>
  const next = [...elements(after)]
  const set = { ...overrides(after) }
  const kept: string[] = []
  elements(before).forEach((element, index) => {
    const id = String(element.id)
    if (!overrides(before)[id]?.locked) return
    const at = next.findIndex((other) => other.id === id)
    if (at >= 0 && same(next[at], element) && same(set[id], overrides(before)[id])) return
    kept.push(id)
    if (at >= 0) next[at] = element
    else next.splice(index, 0, element)
    set[id] = overrides(before)[id]
  })
  return { page: kept.length ? { ...after, elements: next, overrides: set } : after, kept }
}

/** Runs this repository's `axis`; gives what it printed and whether it ended well. */
function axis(args: string[], signal?: AbortSignal): Promise<{ ok: boolean; out: string }> {
  return new Promise((done) => {
    const child = spawn(process.execPath, [join(REPOSITORY, 'bin/axis.mjs'), ...args], { cwd: REPOSITORY, signal })
    let out = ''
    child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()))
    child.stderr.on('data', (chunk: Buffer) => (out += chunk.toString()))
    child.on('error', (error) => done({ ok: false, out: error.message }))
    child.on('close', (code) => done({ ok: code === 0, out: out.trim() }))
  })
}

/** What `axis inspect` finds wrong on the drawn page; undefined where it cannot be drawn here (no Chromium). */
async function findings(path: string, signal: AbortSignal): Promise<string[] | undefined> {
  const { out } = await axis(['inspect', path], signal)
  if (!/: (\d+ to put right|nothing to put right)$/m.test(out)) return undefined
  return out.split('\n').flatMap((line) => (line.startsWith('  ! ') ? [line.slice(4)] : []))
}

/** Those of `now` that were not there `before`, whatever their measures: what was wrong already may be meant. */
export function newFindings(before: string[], now: string[]): string[] {
  const bare = (line: string) => line.replace(/\d+(\.\d+)?/g, '#')
  const known = new Set(before.map(bare))
  return now.filter((line) => !known.has(bare(line)))
}

/** How the last line of an answer begins that names the locked elements a request needs. */
const LOCKED = 'LOCKED:'
/** An answer without that line, and the ids in it. */
export function lockedIn(answer: string): { text: string; ids: string[] } {
  const at = answer.lastIndexOf(LOCKED)
  if (at < 0 || (at > 0 && answer[at - 1] !== '\n')) return { text: answer, ids: [] }
  const ids = answer.slice(at + LOCKED.length).split(',').map((id) => id.trim().replace(/^["'`]|["'`.]$/g, '')).filter(Boolean)
  return { text: answer.slice(0, at).trim(), ids }
}

/** The page with the locks of `ids` taken off. */
function unlocked(text: string, ids: string[]): string {
  const page = JSON.parse(text) as Json
  const overrides = page.overrides as Record<string, Json | undefined> | undefined
  if (!ids.some((id) => overrides?.[id]?.locked)) return text
  for (const id of ids) {
    if (!overrides?.[id]?.locked) continue
    delete overrides[id].locked
    if (!Object.keys(overrides[id]).length) delete overrides[id]
  }
  return `${JSON.stringify(page, null, 2)}\n`
}

/** When a used-up limit ends, from what Claude Code says about it ("… · resets 3pm (America/Los_Angeles)"); undefined where it is no such message. */
export function limitIn(message: string): { resets?: string } | undefined {
  if (!/\bhit your\b.*\blimit\b|\busage limit\b|\bout of usage credits\b/i.test(message)) return undefined
  const resets = /\bresets\s+(?:at\s+)?([^·|\n(]+)/i.exec(message)?.[1].trim()
  return resets ? { resets } : {}
}

let instructions: Promise<string> | undefined
/** What the agent is told: how a page file is written, from the guide every agent reads, and what it accepts. */
function told() {
  instructions ??= (async () => {
    const guide = await readFile(join(REPOSITORY, 'docs/AGENT.md'), 'utf8')
    const pages = guide.slice(guide.indexOf('\n## Pages:'), guide.indexOf('\n## Variants'))
    const accepted = await axis(['describe', 'page'])
    if (!accepted.ok) throw new Error(accepted.out)
    return `You change one poster for the person who has it open in the ATOM63 Tools layout editor.

The poster is ${COPY} in the working folder. For every request: read it (it may have changed since you last did), change it with as few edits as the request needs, and stop. Put several changes into one round of Edit calls. Leave everything you were not asked to change as it is. An element whose override says "locked": true was set by hand: never change it. If the request needs a locked element changed, do the rest of it, say so, and end your answer with a line of its own: ${LOCKED} and the ids, separated by commas. You have no other files or tools and cannot see the poster; the studio draws and measures it when you stop, and may come back once with what is wrong.

Write nothing before or between the edits, and do not think aloud: your answer at the end is all the person reads. Answer in the language the request is written in, also when you refuse (a Chinese request gets a Chinese answer, with full-width punctuation), in one short, plain sentence (two at most) that says what is different now on the poster, without a list of every element (the studio shows one) or a word about what is locked (it asks about that itself), without file names, ids or numbers of canvas pixels. If the request cannot be done in the file, change nothing and say why. If it is a question, answer it and change nothing.

# How a page file is written
${pages}

# What it accepts (axis describe page)
${JSON.stringify(JSON.parse(accepted.out))}`
  })()
  instructions.catch(() => (instructions = undefined))
  return instructions
}

/** The folder a page's copy is worked on in: always the same one, because Claude Code finds a conversation again by it. */
async function workFolder(absolute: string) {
  const folder = join(tmpdir(), 'axis-agent', createHash('sha256').update(absolute).digest('hex').slice(0, 16))
  await mkdir(folder, { recursive: true })
  return realpath(folder)
}

/** The variables Claude Code runs with. A key in them would be billed in place of the sign-in; a session around the studio is none of its business. */
function environment() {
  const env = { ...process.env }
  for (const name of Object.keys(env)) if (name === 'ANTHROPIC_API_KEY' || name === 'ANTHROPIC_AUTH_TOKEN' || name === 'CLAUDECODE' || name.startsWith('CLAUDE_CODE_')) delete env[name]
  // The sign-in made for scripts with `claude setup-token`.
  if (process.env.CLAUDE_CODE_OAUTH_TOKEN) env.CLAUDE_CODE_OAUTH_TOKEN = process.env.CLAUDE_CODE_OAUTH_TOKEN
  return env
}

class Failure extends Error {
  readonly reason: AgentFailure
  readonly resets?: string
  constructor(reason: AgentFailure, message: string, resets?: string) {
    super(message)
    this.reason = reason
    this.resets = resets
  }
}

interface Ran {
  session?: string
  usd?: number
  turns?: number
  /** Locked elements it says the request needs. */
  needs: string[]
}

/** One request to Claude Code in `folder`; `tell` hears of what it does. Aborting `signal` ends it. */
async function ask(folder: string, request: AgentRequest, tell: (event: AgentEvent) => void, signal: AbortSignal): Promise<Ran> {
  const args = ['-p', '--output-format', 'stream-json', '--include-partial-messages', '--verbose', '--tools', 'Read,Edit', '--permission-mode', 'acceptEdits', '--strict-mcp-config', '--setting-sources', '', '--disable-slash-commands', '--system-prompt', await told()]
  if (process.env.AXIS_AGENT_MODEL) args.push('--model', process.env.AXIS_AGENT_MODEL)
  if (process.env.AXIS_AGENT_EFFORT) args.push('--effort', process.env.AXIS_AGENT_EFFORT)
  if (request.session) args.push('--resume', request.session)
  const copy = join(folder, COPY)
  const edits = new EditStream(await readFile(copy, 'utf8'))
  let locked = {} as Json
  try {
    locked = JSON.parse(edits.text) as Json
  } catch {
    // Not a page to begin with: no version of it is shown on the way.
  }
  signal.throwIfAborted()
  const child = spawn(program(), args, { cwd: folder, env: environment(), signal })
  let complaint = ''
  child.stderr.on('data', (chunk: Buffer) => (complaint = (complaint + chunk.toString()).slice(-2000)))
  const ended = new Promise<number | null>((done, fail) => {
    child.on('error', (error: NodeJS.ErrnoException) => fail(error.code === 'ENOENT' ? new Failure('missing', error.message) : error))
    child.on('close', done)
  })
  // Rejects while the output is still being read, when the program is missing or stopped.
  ended.catch(() => undefined)
  child.stdin.on('error', () => undefined)
  child.stdin.end(request.selected ? `${request.text}\n\n(Chosen in the editor: ${JSON.stringify(request.selected)})` : request.text)
  let result: Json | undefined
  let signedOut = false
  let limited = false
  let needs: string[] = []
  for await (const line of createInterface({ input: child.stdout })) {
    let message: Json
    try {
      message = JSON.parse(line) as Json
    } catch {
      continue
    }
    if (message.type === 'stream_event') {
      const event = message.event as StreamEvent
      // What was written so far has run by the time it goes on; the file is what counts.
      if (event.type === 'message_start') edits.text = await readFile(copy, 'utf8')
      for (const heard of edits.hear(event)) {
        if (heard.kind === 'read') tell({ kind: 'step', step: 'read' })
        else if (heard.kind === 'on') tell({ kind: 'step', step: 'edit', on: heard.on })
        else tell({ kind: 'draft', text: JSON.stringify(keepLocked(locked, heard.page).page) })
      }
    }
    if (message.type === 'assistant') {
      signedOut ||= message.error === 'authentication_failed'
      const { content } = message.message as { content?: { type: string; text?: string }[] }
      limited ||= message.error === 'rate_limit' || message.error === 'billing_error'
      if (message.error) continue
      for (const part of content ?? []) {
        if (part.type !== 'text' || !part.text?.trim()) continue
        const { text, ids } = lockedIn(part.text.trim())
        if (ids.length) needs = ids
        if (text) tell({ kind: 'say', text })
      }
    }
    if (message.type === 'result') result = message
  }
  const code = await ended
  if (signedOut) throw new Failure('signedOut', String(result?.result ?? complaint))
  if (code !== 0 || !result || result.is_error) {
    const said = String(result?.result ?? (complaint.trim() || `claude ended with ${code}`))
    const limit = limitIn(said) ?? (limited ? {} : undefined)
    throw new Failure(limit ? 'limit' : 'failed', said, limit?.resets)
  }
  return { session: result.session_id as string, usd: result.total_cost_usd as number, turns: result.num_turns as number, needs }
}

interface Worked {
  /** The page as it is to be written. */
  text: string
  kept: string[]
  ran: Ran
  left?: string[]
  repaired: boolean
}

/** `written` with what is locked in `text` put back, once `axis check` accepts it; `measure` gets the file it is in meanwhile. */
async function whole<T>(absolute: string, text: string, written: string, measure: (path: string) => Promise<T>): Promise<{ next: string; kept: string[]; used: T }> {
  let next = written
  let kept: string[]
  try {
    const locked = keepLocked(JSON.parse(text) as Json, JSON.parse(written) as Json)
    kept = locked.kept
    if (kept.length) next = `${JSON.stringify(locked.page, null, 2)}\n`
  } catch (error) {
    throw new Failure('invalid', (error as Error).message)
  }
  // Beside the page, where the photos it names are; hidden, so the studio does not list it.
  const trial = join(dirname(absolute), `.${basename(absolute, '.axis.json')}.agent.axis.json`)
  try {
    await writeFile(trial, next)
    const checked = await axis(['check', trial])
    if (!checked.ok) throw new Failure('invalid', checked.out)
    return { next, kept, used: await measure(trial) }
  } finally {
    await rm(trial, { force: true })
  }
}

/**
 * Has `request` done to the page `text`, which stands or will stand at `absolute`. The drawn result is measured, and what
 * the change put wrong, or what it falls `short` of, goes back to the agent once; a repair that leaves as much wrong is dropped.
 */
async function work(absolute: string, text: string, request: AgentRequest, before: Promise<string[] | undefined>, tell: (event: AgentEvent) => void, signal: AbortSignal, short?: Direction['short']): Promise<Worked> {
  const folder = await workFolder(absolute)
  const copy = join(folder, COPY)
  await writeFile(copy, text)
  let ran = await ask(folder, request, tell, signal)
  const written = await readFile(copy, 'utf8')
  if (written === text) return { text, kept: [], ran, repaired: false }
  const measure = async (path: string) => {
    tell({ kind: 'step', step: 'check' })
    const [was, now] = await Promise.all([before, findings(path, signal)])
    const wrong = was && now && newFindings(was, now)
    const missed = short?.(JSON.parse(text) as Json, JSON.parse(await readFile(path, 'utf8')) as Json)
    return { wrong, all: [...(missed ? [missed] : []), ...(wrong ?? [])] }
  }
  const first = await whole(absolute, text, written, measure)
  signal.throwIfAborted()
  if (!first.used.all.length) return { text: first.next, kept: first.kept, ran, left: first.used.wrong, repaired: false }
  // It goes on from what was measured, with the locked elements back in place.
  await writeFile(copy, first.next)
  const again = `The studio drew the poster and measured it. This is not right yet:\n${first.used.all.map((line) => `- ${line}`).join('\n')}\n\nPut it right with as few edits as you can and keep what was asked for. Then answer again about the whole change, in the language of this request: ${request.text}`
  try {
    ran = await ask(folder, { text: again, session: ran.session }, tell, signal)
    const second = await whole(absolute, text, await readFile(copy, 'utf8'), measure)
    if (second.used.all.length < first.used.all.length) return { text: second.next, kept: [...new Set([...first.kept, ...second.kept])], ran, left: second.used.wrong, repaired: true }
  } catch (error) {
    signal.throwIfAborted()
    if (!(error instanceof Failure)) throw error
  }
  return { text: first.next, kept: first.kept, ran, left: first.used.wrong, repaired: false }
}

/** What `done` says of a run on the page `text`: the elements that are locked there and stood in its way, by its word or by what was put back. */
function ranOn({ needs, ...ran }: Ran, kept: string[], text: string) {
  const { overrides } = JSON.parse(text) as { overrides?: Record<string, { locked?: boolean } | undefined> }
  return { ...ran, kept: [...new Set([...kept, ...needs.filter((id) => overrides?.[id]?.locked)])] }
}

const failure = (error: unknown): AgentEvent => ({ kind: 'error', ...(error instanceof Failure ? { reason: error.reason, resets: error.resets } : { reason: 'failed' as const }), message: error instanceof Error ? error.message : String(error) })

/** Asks for a change to the page at `absolute` and writes it there once it is whole; nothing is written on a failure or a stop. */
export async function changePage(absolute: string, request: AgentRequest, tell: (event: AgentEvent) => void, signal: AbortSignal): Promise<void> {
  const began = Date.now()
  try {
    // Its time first: a save between the two is then one that came after, and is not written over.
    const base = (await stat(absolute)).mtimeMs
    const text = await readFile(absolute, 'utf8')
    // Measured while the agent reads, so it costs no wait.
    const open = request.unlock?.length ? unlocked(text, request.unlock) : text
    const { ran, kept, left, repaired, text: next } = await work(absolute, open, request, findings(absolute, signal), tell, signal)
    signal.throwIfAborted()
    // Unlocked and then not changed, it stays as it was, lock and all.
    const changed = next !== open
    if (changed) {
      if ((await stat(absolute).catch(() => undefined))?.mtimeMs !== base) throw new Failure('moved', 'the page changed meanwhile')
      await writeWhole(absolute, next)
    }
    tell({ kind: 'done', ...ranOn(ran, kept, open), changed, left, repaired, ms: Date.now() - began })
  } catch (error) {
    if (!signal.aborted) tell(failure(error))
  }
}

interface Direction {
  /** What sets this version apart, for the agent: each is made without sight of the others. */
  told: string
  /** What `now` misses of that beside the poster it was made from. */
  short: (was: Json, now: Json) => string | undefined
}

const elementsOf = (page: Json) => (Array.isArray(page.elements) ? (page.elements as Json[]) : [])
/** The elements of `now` that `was` has not, or has with other `keys`; with none, anything about them counts. */
function changed(was: Json, now: Json, keys?: string[]): Json[] {
  const set = (page: Json, id: unknown) => (page.overrides as Json | undefined)?.[String(id)] as Json | undefined
  return elementsOf(now).filter((element) => {
    const before = elementsOf(was).find(({ id }) => id === element.id)
    if (!before) return true
    return keys ? keys.some((key) => !same({ ...before, ...set(was, element.id) }[key], { ...element, ...set(now, element.id) }[key])) : !same(before, element) || !same(set(was, element.id), set(now, element.id))
  })
}

export const DIRECTIONS: Direction[] = [
  {
    told: 'the same arrangement and palette, played out with what stands on the poster. The title and the picture stay about where they are. Answer with contrast of size, a turn or a tilt, weight, the accent colour on some of the words, and shapes or marks you add; at least three elements are plainly different or new. Making the title larger alone is not enough. No shape lies under text in a colour close to it.',
    short: (was, now) => (changed(was, now).length < 3 ? 'too close to the poster it began from: fewer than three elements are different or new. Go further with size, tilt, the accent colour or added shapes' : undefined),
  },
  {
    told: 'another arrangement, in the same palette. The title and the picture both go to other columns and rows, and the small texts follow them; use another alignment, another reading order and a stronger contrast of scale. Turning or recolouring things where they are is not another arrangement. Keep clear space between any two texts.',
    short: (was, now) => (changed(was, now, ['frame']).length < Math.min(2, elementsOf(was).filter(({ id }) => !((was.overrides as Json | undefined)?.[String(id)] as Json | undefined)?.locked).length) ? 'not another arrangement: the elements stand in the frames they had. Move at least the title and the picture' : undefined),
  },
  {
    told: 'the same arrangement in other colour and material: another palette whose ground is plainly another colour, chosen for these words and not for being the loudest, its accent on one or two elements, a face and weight for the title that go with it, and a paper or print finish where it suits. Every line of text stays plain to read: no film, foil or pattern over text, and strong contrast with the ground.',
    short: (was, now) =>
      same(was.palette, now.palette)
        ? 'still in the old palette. Choose another whose ground is plainly another colour'
        : changed(was, now).length
          ? undefined
          : 'only the ground is different. Let the face, the weight or the colour of the title go with the new palette and with the words',
  },
]

/** What is asked for one version of `count`: the words of the person, the direction and how to answer. */
const versionOf = (text: string, count: number, { told }: Direction) => `${text}

(This is one of ${count} versions made at the same time, side by side for the person to choose from. First settle for yourself what these words ask of a poster. A feeling, such as livelier or calmer, is met by several means that work together, never by one value. Faces, weights, sizes and distances may change in every version, so that nothing on the poster speaks against the words. Someone shown the old poster and yours has to name what was asked for as the difference. A mood is met by rhythm, density, scale and tone; a time, a place or a trade has faces, forms, colours and printing people know it by, so use several of those and not its colour alone. Think of three answers and take the one that fits these words and would fit few others. What comes first to anyone is a large disc in the accent colour behind the picture, a few loose dots, a heavy title standing upright or an orange ground: leave these out unless the words themselves call for them.

This version's way there: ${told}

In place of the usual sentences your whole answer is a caption for the picture, in the language of the person's words above: one phrase of at most six words or ten Chinese characters with the ONE thing a viewer sees first. Describe the finished picture, not what you did, and only by what is sure: a colour, a tilt, a face or something added, in plain words such as 「绿底上的手写字」 or "Script on a green ground", which are no hint for this poster. You cannot see the poster, so say nothing of what is above, below, touching, smaller or larger.)`

/**
 * One request answered by three versions at once, as new files beside the page (`<name>-v1.axis.json` on), which itself
 * stays as it is. Every version is a conversation of its own. `named` gets the files they will be before any is made, and
 * `tell` the version's file with each event.
 */
export async function makeVersions(absolute: string, request: AgentRequest, tell: (path: string, event: AgentEvent) => void, signal: AbortSignal, named: (paths: string[]) => void = () => undefined): Promise<string[]> {
  const text = await readFile(absolute, 'utf8')
  const before = findings(absolute, signal)
  const stem = absolute.slice(0, -'.axis.json'.length)
  const taken = new Set(await readdir(dirname(absolute)))
  const paths: string[] = []
  for (let n = 1; paths.length < DIRECTIONS.length; n += 1) if (!taken.has(basename(`${stem}-v${n}.axis.json`))) paths.push(`${stem}-v${n}.axis.json`)
  named(paths)
  await Promise.all(paths.map((path, place) => makeVersion({ path, place }, text, before, request, (event) => tell(path, event), signal)))
  return paths
}

/** The version for the direction at `place`, made from the page `text` and written to `path`, which must not be there yet. */
async function makeVersion({ path, place }: { path: string; place: number }, text: string, before: ReturnType<typeof findings>, request: AgentRequest, hear: (event: AgentEvent) => void, signal: AbortSignal) {
  const began = Date.now()
  const direction = DIRECTIONS[place]
  try {
    const { ran, kept, left, repaired, text: next } = await work(path, text, { ...request, text: versionOf(request.text, DIRECTIONS.length, direction) }, before, hear, signal, direction.short)
    signal.throwIfAborted()
    const changed = next !== text
    if (changed) await writeFile(path, next, { flag: 'wx' })
    hear({ kind: 'done', ...ranOn(ran, kept, text), changed, left, repaired, ms: Date.now() - began })
  } catch (error) {
    if (!signal.aborted) hear(failure(error))
  }
}

/** Whether Claude Code is on this computer and signed in, by its own word. What it does not say is no reason to stop anyone. */
function ready(): Promise<AgentReady> {
  return new Promise((done) => {
    const child = execFile(program(), ['auth', 'status'], { cwd: tmpdir(), env: environment(), timeout: 5000 }, (error, stdout) => {
      if (error?.code === 'ENOENT') return done({ not: 'missing' })
      done(/"loggedIn":\s*false/.test(stdout) ? { not: 'signedOut' } : {})
    })
    child.stdin?.end()
  })
}

/** `POST /__axis/agent?path=`, and `GET /__axis/agent`, whether it can be asked, for the folder at `root`; other requests go to `next`. Closing the request stops the agent. */
export function agentHandler(root: string): (req: IncomingMessage, res: ServerResponse, next: () => void) => void {
  const folder = resolve(root)
  /** The run on each file, and when it is over. */
  const busy = new Map<string, { stop: AbortSignal; over: Promise<void> }>()
  const handle = async (req: IncomingMessage, res: ServerResponse, path: string | null) => {
    if (req.method === 'GET') {
      res.setHeader('content-type', 'application/json; charset=utf-8')
      res.end(JSON.stringify(await ready()))
      return
    }
    if (req.method !== 'POST') throw new Refused(405, 'GET and POST only')
    // It spends the person's own Claude usage: a page of another site must not be able to ask.
    const { origin, host } = req.headers
    if (!origin || new URL(origin).host !== host || req.headers['content-type'] !== 'application/json') throw new Refused(403, 'only the studio may ask')
    const { absolute } = configPath(folder, path)
    const request = JSON.parse((await body(req)).toString('utf8')) as AgentRequest
    if (typeof request.text !== 'string' || !request.text.trim()) throw new Refused(400, 'text is required')
    if (request.unlock !== undefined && !(Array.isArray(request.unlock) && request.unlock.every((id) => typeof id === 'string'))) throw new Refused(400, 'unlock is a list of ids')
    const { remake } = request
    // Its versions are files of their own: one is made again while the others are still at it.
    const written = remake ? configPath(folder, remake.path).absolute : absolute
    if (remake && !(remake.place in DIRECTIONS && dirname(written) === dirname(absolute) && /^-v\d+$/.test(basename(written, '.axis.json').slice(basename(absolute, '.axis.json').length)) && basename(written).startsWith(basename(absolute, '.axis.json')))) throw new Refused(400, 'remake is a version of this page')
    // One that was stopped still has to end; the next waits for that.
    for (let run = busy.get(written); run; run = busy.get(written)) {
      if (!run.stop.aborted) throw new Refused(409, 'the agent is still at work on this page')
      await run.over
    }
    const stop = new AbortController()
    let over = () => {}
    busy.set(written, { stop: stop.signal, over: new Promise((done) => (over = done)) })
    res.on('close', () => stop.abort())
    if (res.closed) stop.abort()
    res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-cache' })
    const line = (event: AgentLine) => res.write(`${JSON.stringify(event)}\n`)
    try {
      const inFolder = (file: string) => relative(folder, file).split(sep).join('/')
      if (remake) await makeVersion({ path: written, place: remake.place }, await readFile(absolute, 'utf8'), findings(absolute, stop.signal), request, (event) => line({ ...event, version: inFolder(written) }), stop.signal)
      else if (request.versions) await makeVersions(absolute, request, (file, event) => line({ ...event, version: inFolder(file) }), stop.signal, (files) => line({ kind: 'versions', paths: files.map(inFolder) }))
      else await changePage(absolute, request, line, stop.signal)
    } catch (error) {
      // The answer has begun: what went wrong is a line of it.
      if (!stop.signal.aborted) line(failure(error))
    } finally {
      busy.delete(written)
      over()
      res.end()
    }
  }
  return (req, res, next) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (url.pathname !== '/__axis/agent') return next()
    handle(req, res, url.searchParams.get('path')).catch((error: unknown) => {
      if (!res.headersSent) res.statusCode = error instanceof Refused ? error.status : 500
      res.end(error instanceof Error ? error.message : String(error))
    })
  }
}

/** The dev-server plugin `npm run studio` adds before the workspace's own, which answers every other `/__axis/` address. */
export function axisAgent(root: string): Plugin {
  return {
    name: 'axis-agent',
    configureServer(server) {
      server.middlewares.use(agentHandler(root))
    },
  }
}
