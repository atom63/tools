import { copyFileSync, mkdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { makeVersions } from '../cli/agent'
import type { AgentEvent } from '../src/workspace/agentEvents'

/*
 * How long three versions at once take and what they use, with the real Claude Code of this computer (it spends its
 * plan's usage): `npx tsx scripts/measure-versions.ts <page.axis.json> <out folder> <request> [model]`.
 */

const [given, out, text, model] = process.argv.slice(2)
if (!given || !out || !text) throw new Error('usage: measure-versions <page.axis.json> <out folder> <request> [model]')
if (model) process.env.AXIS_AGENT_MODEL = model
mkdirSync(out, { recursive: true })
const page = join(out, 'page.axis.json')
copyFileSync(given, page)
const locked = (path: string) => {
  const { elements, overrides = {} } = JSON.parse(readFileSync(path, 'utf8')) as { elements: { id: string }[]; overrides?: Record<string, { locked?: boolean }> }
  return JSON.stringify(elements.filter(({ id }) => overrides[id]?.locked))
}
const began = Date.now()
const heard = new Map<string, AgentEvent[]>()
const paths = await makeVersions(page, { text }, (path, event) => heard.set(path, [...(heard.get(path) ?? []), event]), new AbortController().signal)
const total = Date.now() - began
for (const path of paths) {
  const events = heard.get(path) ?? []
  const last = events.at(-1)
  const written = last?.kind === 'done' && last.changed
  console.log(JSON.stringify({ version: basename(path), said: events.findLast((event) => event.kind === 'say')?.text, last, lockedSame: written ? locked(path) === locked(page) : undefined }))
}
console.log(JSON.stringify({ total, usd: paths.reduce((sum, path) => { const last = heard.get(path)?.at(-1); return sum + (last?.kind === 'done' ? (last.usd ?? 0) : 0) }, 0) }))
