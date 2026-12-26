import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { agentHandler, makeVersions, newFindings } from '../cli/agent'
import type { AgentEvent } from '../src/workspace/agentEvents'

/*
 * The conversation beside a page, with a stand-in for Claude Code: what it may do to the page's file, and who may ask.
 * Run with `npm run verify:agent`; throws on the first failure.
 */

const root = mkdtempSync(join(tmpdir(), 'axis-agent-check-'))
const file = join(root, 'a.axis.json')
const start = {
  format: 'axis/2',
  canvas: '4:5',
  elements: [
    { id: 'title', text: 'Leap', size: 300, frame: { columns: [1, 12], rows: [1, 4] } },
    { id: 'small', text: 'Mondays', size: 40, frame: { columns: [1, 6], rows: [14, 15] } },
  ],
  overrides: { small: { locked: true } },
}
const put = () => writeFileSync(file, `${JSON.stringify(start, null, 2)}\n`)
const read = () => JSON.parse(readFileSync(file, 'utf8')) as typeof start

// The stand-in runs the request as code on the page `p`, then ends as Claude Code does.
const standIn = join(root, 'claude.mjs')
writeFileSync(
  standIn,
  `#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs'
let asked = ''
for await (const chunk of process.stdin) asked += chunk
const say = (value) => console.log(JSON.stringify(value))
say({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read' }] } })
const p = JSON.parse(readFileSync('page.axis.json', 'utf8'))
const outside = ${JSON.stringify(file)}
if (asked.startsWith('The studio drew')) asked = 'p.elements[0].frame.rows = [1, 4]'
const broken = await eval('(async () => {' + asked.split('\\n\\n(')[0] + '})()')
writeFileSync('page.axis.json', broken ?? JSON.stringify(p, null, 2) + '\\n')
say({ type: 'assistant', message: { content: [{ type: 'text', text: 'key ' + process.env.ANTHROPIC_API_KEY }] } })
say({ type: 'result', is_error: false, result: '', session_id: process.argv.includes('--resume') ? 'again' : 'first', total_cost_usd: 0.01, num_turns: 2 })
`,
)
chmodSync(standIn, 0o755)
process.env.AXIS_AGENT = standIn
process.env.ANTHROPIC_API_KEY = 'secret'

const handler = agentHandler(root)
const server = createServer((req, res) => handler(req, res, () => res.end('next')))
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
const post = (text: string, options: { path?: string; origin?: string; type?: string; session?: string; signal?: AbortSignal } = {}) =>
  fetch(`${base}/__axis/agent?path=${encodeURIComponent(options.path ?? 'a.axis.json')}`, {
    method: 'POST',
    headers: { origin: options.origin ?? base, 'content-type': options.type ?? 'application/json' },
    body: JSON.stringify({ text, session: options.session }),
    signal: options.signal,
  })
const ask = async (...args: Parameters<typeof post>) => {
  const response = await post(...args)
  assert.equal(response.status, 200)
  return (await response.text()).trim().split('\n').map((line) => JSON.parse(line) as AgentEvent)
}

async function check(name: string, body: () => Promise<void>) {
  put()
  await body()
  console.log(`ok ${name}`)
}

try {
  await check('a change is written to the page, and the conversation goes on', async () => {
    const events = await ask('p.elements[0].size = 400')
    const done = events.at(-1)
    assert.ok(done?.kind === 'done' && done.changed && done.session === 'first' && done.kept.length === 0, JSON.stringify(events))
    assert.equal(read().elements[0].size, 400)
    assert.deepEqual(readdirSync(root).sort(), ['a.axis.json', 'claude.mjs'], 'nothing is left beside the page')
    const next = (await ask('p.elements[0].size = 410', { session: 'first' })).at(-1)
    assert.ok(next?.kind === 'done' && next.session === 'again')
  })

  await check('a key in the environment is not handed on', async () => {
    assert.ok((await ask('0')).some((event) => event.kind === 'say' && event.text === 'key undefined'))
  })

  await check('what is locked is put back, changed, removed or unlocked', async () => {
    for (const change of ['p.elements[1].size = 90', 'p.elements.splice(1, 1)', 'p.overrides = {}']) {
      put()
      const done = (await ask(`p.elements[0].size = 400; ${change}`)).at(-1)
      assert.ok(done?.kind === 'done' && done.kept.join() === 'small', change)
      assert.deepEqual(read().elements[1], start.elements[1])
      assert.deepEqual(read().overrides, start.overrides)
      assert.equal(read().elements[0].size, 400, 'the rest of the change stays')
    }
  })

  await check('an unusable page is not written', async () => {
    for (const change of ['return "{"', 'p.elements[0].text = 5', 'p.elements = 4']) {
      const failed = (await ask(change)).at(-1)
      assert.ok(failed?.kind === 'error' && failed.reason === 'invalid', change)
      assert.deepEqual(read(), start)
    }
  })

  await check('what a change puts wrong goes back to the agent once', async () => {
    assert.deepEqual(newFindings(['a: lies on b (4 px)'], ['a: lies on b (9 px)', 'c: lies on b (9 px)']), ['c: lies on b (9 px)'])
    // The second request is prose, which the stand-in answers by moving the title back up.
    const over = await ask('p.elements[0].frame = { columns: [1, 12], rows: [12, 15] }')
    const done = over.at(-1)
    assert.ok(done?.kind === 'done' && done.repaired && done.left?.length === 0, JSON.stringify(over))
    assert.deepEqual(read().elements[0].frame, start.elements[0].frame)
    assert.ok(over.some((event) => event.kind === 'step' && event.step === 'check'))
  })

  await check('three versions at once are new files, and the page and what is locked stay', async () => {
    const ended: AgentEvent[] = []
    const paths = await makeVersions(file, { text: 'p.elements[0].size = 200; p.elements[1].size = 90' }, (_, event) => event.kind === 'done' && ended.push(event), new AbortController().signal)
    assert.equal(new Set(paths).size, 3)
    assert.equal(ended.length, 3)
    assert.deepEqual(read(), start)
    for (const path of paths) {
      const version = JSON.parse(readFileSync(path, 'utf8')) as typeof start
      assert.equal(version.elements[0].size, 200)
      assert.deepEqual(version.elements[1], start.elements[1])
      rmSync(path)
    }
  })

  await check('a page changed by hand meanwhile keeps the hand’s version', async () => {
    const failed = (await ask('const q = JSON.parse(readFileSync(outside, "utf8")); q.elements[0].text = "Hand"; writeFileSync(outside, JSON.stringify(q)); p.elements[0].size = 400')).at(-1)
    assert.ok(failed?.kind === 'error' && failed.reason === 'moved')
    assert.equal(read().elements[0].text, 'Hand')
  })

  await check('stopping leaves the page, and the next request is taken', async () => {
    const stop = new AbortController()
    const response = await post('await new Promise((done) => setTimeout(done, 1500)); p.elements[0].size = 400', { signal: stop.signal })
    assert.equal(response.status, 200)
    assert.equal((await post('0')).status, 409, 'one at a time')
    stop.abort()
    await new Promise((done) => setTimeout(done, 2000))
    assert.deepEqual(read(), start)
    await ask('p.elements[0].size = 400')
  })

  await check('only the studio may ask, and only about pages of the folder', async () => {
    assert.equal((await post('0', { origin: 'https://example.com' })).status, 403)
    assert.equal((await post('x', { type: 'text/plain' })).status, 403)
    assert.equal((await post('x', { path: '../a.axis.json' })).status, 403)
    assert.equal((await post('x', { path: 'claude.mjs' })).status, 403)
  })

  await check('a computer without Claude Code is told so', async () => {
    process.env.AXIS_AGENT = join(root, 'nowhere')
    const failed = (await ask('x')).at(-1)
    assert.ok(failed?.kind === 'error' && failed.reason === 'missing')
  })
} finally {
  server.close()
  rmSync(root, { recursive: true, force: true })
}
