import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import type { Plugin } from 'vite'
import type { AgentEvent, AgentFailure, AgentRequest } from '../src/workspace/agentEvents'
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

/** `after` with every element locked in `before` as it was there, and the ids of those that had been changed. */
export function keepLocked(before: Json, after: Json): { page: Json; kept: string[] } {
  // No page at all: the check after this says so, and putting elements into it would hide that.
  if (!Array.isArray(after.elements)) return { page: after, kept: [] }
  const elements = (page: Json) => (Array.isArray(page.elements) ? (page.elements as Json[]) : [])
  const overrides = (page: Json) => (page.overrides ?? {}) as Record<string, Json | undefined>
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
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
function axis(args: string[]): Promise<{ ok: boolean; out: string }> {
  return new Promise((done) => {
    const child = spawn(process.execPath, [join(REPOSITORY, 'bin/axis.mjs'), ...args], { cwd: REPOSITORY })
    let out = ''
    child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()))
    child.stderr.on('data', (chunk: Buffer) => (out += chunk.toString()))
    child.on('error', (error) => done({ ok: false, out: error.message }))
    child.on('close', (code) => done({ ok: code === 0, out: out.trim() }))
  })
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

The poster is ${COPY} in the working folder. For every request: read it (it may have changed since you last did), change it with as few edits as the request needs, and stop. Put several changes into one round of Edit calls. Leave everything you were not asked to change as it is. An element whose override says "locked": true was set by hand: never change it, and say so if the request is about it. You have no other files or tools and cannot see the poster; it is redrawn for the person when you stop.

Answer in the language the request is written in, also when you refuse (a Chinese request gets a Chinese answer), in one or two short, plain sentences that say what is different now on the poster, without file names, ids or numbers of canvas pixels. If the request cannot be done in the file, change nothing and say why. If it is a question, answer it and change nothing.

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
  constructor(reason: AgentFailure, message: string) {
    super(message)
    this.reason = reason
  }
}

interface Ran {
  session?: string
  usd?: number
  turns?: number
}

/** One request to Claude Code in `folder`; `tell` hears of what it does. Aborting `signal` ends it. */
async function ask(folder: string, request: AgentRequest, tell: (event: AgentEvent) => void, signal: AbortSignal): Promise<Ran> {
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--tools', 'Read,Edit', '--permission-mode', 'acceptEdits', '--strict-mcp-config', '--setting-sources', '', '--disable-slash-commands', '--system-prompt', await told()]
  if (process.env.AXIS_AGENT_MODEL) args.push('--model', process.env.AXIS_AGENT_MODEL)
  if (process.env.AXIS_AGENT_EFFORT) args.push('--effort', process.env.AXIS_AGENT_EFFORT)
  if (request.session) args.push('--resume', request.session)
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
  for await (const line of createInterface({ input: child.stdout })) {
    let message: Json
    try {
      message = JSON.parse(line) as Json
    } catch {
      continue
    }
    if (message.type === 'assistant') {
      signedOut ||= message.error === 'authentication_failed'
      const { content } = message.message as { content?: { type: string; text?: string; name?: string }[] }
      if (message.error) continue
      for (const part of content ?? []) {
        if (part.type === 'text' && part.text?.trim()) tell({ kind: 'say', text: part.text.trim() })
        if (part.type === 'tool_use') tell({ kind: 'step', step: part.name === 'Edit' ? 'edit' : 'read' })
      }
    }
    if (message.type === 'result') result = message
  }
  const code = await ended
  if (signedOut) throw new Failure('signedOut', String(result?.result ?? complaint))
  if (code !== 0 || !result || result.is_error) throw new Failure('failed', String(result?.result ?? (complaint.trim() || `claude ended with ${code}`)))
  return { session: result.session_id as string, usd: result.total_cost_usd as number, turns: result.num_turns as number }
}

/** Asks for a change to the page at `absolute` and writes it there once it is whole; nothing is written on a failure or a stop. */
export async function changePage(absolute: string, request: AgentRequest, tell: (event: AgentEvent) => void, signal: AbortSignal): Promise<void> {
  const began = Date.now()
  const folder = await workFolder(absolute)
  const copy = join(folder, COPY)
  try {
    const text = await readFile(absolute, 'utf8')
    const base = (await stat(absolute)).mtimeMs
    await writeFile(copy, text)
    const ran = await ask(folder, request, tell, signal)
    const written = await readFile(copy, 'utf8')
    let changed = false
    let kept: string[] = []
    if (written !== text) {
      let next = written
      try {
        const locked = keepLocked(JSON.parse(text) as Json, JSON.parse(written) as Json)
        kept = locked.kept
        if (kept.length) next = `${JSON.stringify(locked.page, null, 2)}\n`
      } catch (error) {
        throw new Failure('invalid', (error as Error).message)
      }
      // Beside the page, where the photos it names are; hidden, so the studio does not list it.
      const trial = join(dirname(absolute), `.${basename(absolute, '.axis.json')}.agent.axis.json`)
      await writeFile(trial, next)
      const checked = await axis(['check', trial]).finally(() => rm(trial, { force: true }))
      if (!checked.ok) throw new Failure('invalid', checked.out)
      signal.throwIfAborted()
      if ((await stat(absolute).catch(() => undefined))?.mtimeMs !== base) throw new Failure('moved', 'the page changed meanwhile')
      changed = next !== text
      if (changed) await writeWhole(absolute, next)
    }
    tell({ kind: 'done', ...ran, changed, kept, ms: Date.now() - began })
  } catch (error) {
    if (signal.aborted) return
    tell({ kind: 'error', reason: error instanceof Failure ? error.reason : 'failed', message: error instanceof Error ? error.message : String(error) })
  }
}

/** `POST /__axis/agent?path=` for the folder at `root`; other requests go to `next`. Closing the request stops the agent. */
export function agentHandler(root: string): (req: IncomingMessage, res: ServerResponse, next: () => void) => void {
  const folder = resolve(root)
  const busy = new Set<string>()
  const handle = async (req: IncomingMessage, res: ServerResponse, path: string | null) => {
    if (req.method !== 'POST') throw new Refused(405, 'POST only')
    // It spends the person's own Claude usage: a page of another site must not be able to ask.
    const { origin, host } = req.headers
    if (!origin || new URL(origin).host !== host || req.headers['content-type'] !== 'application/json') throw new Refused(403, 'only the studio may ask')
    const { absolute } = configPath(folder, path)
    const request = JSON.parse((await body(req)).toString('utf8')) as AgentRequest
    if (typeof request.text !== 'string' || !request.text.trim()) throw new Refused(400, 'text is required')
    if (busy.has(absolute)) throw new Refused(409, 'the agent is still at work on this page')
    busy.add(absolute)
    const stop = new AbortController()
    res.on('close', () => stop.abort())
    res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-cache' })
    try {
      await changePage(absolute, request, (event) => res.write(`${JSON.stringify(event)}\n`), stop.signal)
    } finally {
      busy.delete(absolute)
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
