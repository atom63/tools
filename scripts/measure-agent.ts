import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { changePage } from '../cli/agent'
import type { AgentEvent } from '../src/workspace/agentEvents'

/*
 * How long a sentence takes and what it uses, with the real Claude Code of this computer (it spends its plan's usage):
 * `npx tsx scripts/measure-agent.ts <page.axis.json> <out folder> [model] [effort]`. The page itself is not touched:
 * each request changes a copy, and the ones in a row go on in one conversation, as in the studio.
 */

const [given, out, model, effort] = process.argv.slice(2)
if (!given || !out) throw new Error('usage: measure-agent <page.axis.json> <out folder> [model] [effort]')
if (model) process.env.AXIS_AGENT_MODEL = model
if (effort) process.env.AXIS_AGENT_EFFORT = effort

const REQUESTS = ['标题再大一点', '换成新闻纸', '整体换成深色，标题用强调色', '标题下面加一行小字：每周一 19:30', '把锁住的那行小字放大一倍']
const folder = mkdtempSync(join(tmpdir(), 'axis-measure-'))
const page = join(folder, 'page.axis.json')
copyFileSync(given, page)
let session: string | undefined
const name = [model ?? 'default', effort].filter(Boolean).join('-')
for (const [index, text] of REQUESTS.entries()) {
  const events: AgentEvent[] = []
  const began = Date.now()
  let first: number | undefined
  // When each thing the canvas can show became known, in ms.
  const timeline: string[] = []
  await changePage(
    page,
    { text, session },
    (event) => {
      first ??= Date.now() - began
      events.push(event)
      const on = event.kind === 'step' && event.on ? ` ${[...event.on.elements, ...event.on.fields].join('+') || 'new'}` : ''
      timeline.push(`${Date.now() - began} ${event.kind === 'step' ? event.step : event.kind}${on}`)
    },
    new AbortController().signal,
  )
  const last = events.at(-1)
  if (last?.kind === 'done') session = last.session
  copyFileSync(page, join(out, `${name}-${index + 1}.axis.json`))
  console.log(JSON.stringify({ name, text, first, timeline, said: events.findLast((event) => event.kind === 'say')?.text, last, bytes: readFileSync(page).length }))
}
rmSync(folder, { recursive: true, force: true })
