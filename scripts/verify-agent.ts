import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { agentHandler, DIRECTIONS, limitIn, lockedIn, makeVersions, newFindings } from '../cli/agent'
import { changedOn, EditStream, placeOf } from '../cli/agentEdits'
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
if (process.argv[2] === 'auth') {
  console.log(JSON.stringify({ loggedIn: false }, null, 2))
  process.exit(1)
}
let asked = ''
for await (const chunk of process.stdin) asked += chunk
const say = (value) => console.log(JSON.stringify(value))
// An Edit call as it is streamed, in pieces, and then made.
const edit = async (before, after) => {
  const event = (value) => say({ type: 'stream_event', event: { index: 1, ...value } })
  event({ type: 'message_start' })
  event({ type: 'content_block_start', content_block: { type: 'tool_use', name: 'Edit' } })
  for (const piece of JSON.stringify({ file_path: 'page.axis.json', old_string: before, new_string: after }).match(/.{1,7}/gs)) event({ type: 'content_block_delta', delta: { type: 'input_json_delta', partial_json: piece } })
  event({ type: 'content_block_stop' })
  // An edit is made once its message is whole.
  await new Promise((done) => setTimeout(done, 200))
  writeFileSync('page.axis.json', readFileSync('page.axis.json', 'utf8').replace(before, after))
  // The next round of a conversation begins when the file is written.
  await new Promise((done) => setTimeout(done, 200))
}
say({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read' }] } })
const p = JSON.parse(readFileSync('page.axis.json', 'utf8'))
const outside = ${JSON.stringify(file)}
if (asked.startsWith('The studio drew')) asked = 'p.elements[0].frame.rows = [1, 4]'
const broken = await eval('(async () => {' + asked.split('\\n\\n(')[0] + '})()')
writeFileSync('page.axis.json', broken ?? JSON.stringify(p, null, 2) + '\\n')
say({ type: 'assistant', message: { content: [{ type: 'text', text: 'key ' + process.env.ANTHROPIC_API_KEY + (asked.includes('needs small') ? '\\nLOCKED: small, title' : '') }] } })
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
const post = (text: string, options: { path?: string; origin?: string; type?: string; session?: string; unlock?: string[]; signal?: AbortSignal } = {}) =>
  fetch(`${base}/__axis/agent?path=${encodeURIComponent(options.path ?? 'a.axis.json')}`, {
    method: 'POST',
    headers: { origin: options.origin ?? base, 'content-type': options.type ?? 'application/json' },
    body: JSON.stringify({ text, session: options.session, unlock: options.unlock }),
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

  await check('what a request needs unlocked is named, and opens on the person’s word alone', async () => {
    assert.deepEqual(lockedIn('Done.\nLOCKED: `a`, b.'), { text: 'Done.', ids: ['a', 'b'] })
    assert.deepEqual(lockedIn('It is LOCKED: no'), { text: 'It is LOCKED: no', ids: [] })
    const events = await ask('/* needs small */ 0')
    const done = events.at(-1)
    assert.ok(done?.kind === 'done' && !done.changed && done.kept.join() === 'small', 'an element that is not locked is no obstacle')
    assert.ok(events.some((event) => event.kind === 'say' && event.text === 'key undefined'), 'the line for the studio is not read out')
    const opened = (await ask('p.elements[1].size = 90', { unlock: ['small'] })).at(-1)
    assert.ok(opened?.kind === 'done' && opened.changed && opened.kept.length === 0)
    assert.equal(read().elements[1].size, 90)
    assert.deepEqual(read().overrides, {})
    put()
    await ask('0', { unlock: ['small'] })
    assert.deepEqual(read(), start, 'unlocked for nothing, it stays locked')
  })

  await check('a used-up limit is told from other failures, with its end', () => {
    assert.deepEqual(limitIn("You've hit your limit · resets 3pm (America/Los_Angeles)"), { resets: '3pm' })
    assert.deepEqual(limitIn("You've hit your weekly limit"), {})
    assert.equal(limitIn('claude ended with 1'), undefined)
    return Promise.resolve()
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

  await check('what an edit is about is told before it is made, and the page after each', async () => {
    const text = JSON.stringify({ ...start, paper: { kind: 'riso' } }, null, 2)
    const on = (part: string) => placeOf(text, text.indexOf(part), text.indexOf(part) + part.length)
    assert.deepEqual(on('"size": 300'), { elements: ['title'], fields: [] })
    assert.deepEqual(on('"locked": true'), { elements: ['small'], fields: [] })
    assert.deepEqual(on('"kind": "riso"'), { elements: [], fields: ['paper'] })
    assert.deepEqual(on('"canvas": "4:5"'), { elements: [], fields: ['canvas'] })
    // An edit that only leans on what is locked says nothing of it, and an element that is new is named.
    const lean = JSON.stringify(start.overrides).slice(0, 30)
    const stream = new EditStream(JSON.stringify(start))
    stream.hear({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', name: 'Edit' } })
    const heard = stream.hear({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: `{"old_string":${JSON.stringify(lean)},` } })
    assert.deepEqual(heard, [])
    assert.deepEqual(changedOn(start, { ...start, paper: { kind: 'newsprint' }, elements: [...start.elements, { id: 'time' }] }), { elements: ['time'], fields: ['paper'] })
    // Every field, whatever it holds, ends where the next begins.
    for (const { id } of start.elements) assert.deepEqual(on(`"id": "${id}"`).elements, [id])
    const events = await ask(`await edit('"size": 300', '"size": 400'); await edit('"text": "Mondays"', '"text": "x"'); return readFileSync('page.axis.json', 'utf8')`)
    const told = events.flatMap((event) => (event.kind === 'step' && event.step === 'edit' ? [event.on?.elements.join()] : event.kind === 'draft' ? [JSON.parse(event.text) as typeof start] : []))
    assert.equal(told[0], 'title', 'known before the edit is whole')
    const drafts = told.filter((item) => typeof item === 'object')
    assert.equal(drafts.length, 2)
    assert.deepEqual(drafts.map(({ elements }) => elements[0].size), [400, 400])
    assert.equal(drafts[1].elements[1].text, 'Mondays', 'what is locked stays in what is shown too')
    assert.equal(read().elements[0].size, 400)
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

  await check('a version that does not go its own way is sent back', () => {
    const having = (change: (page: typeof start) => void) => {
      const page = structuredClone(start)
      change(page)
      return page
    }
    const larger = having((page) => void (page.elements[0].size = 900))
    for (const { short } of DIRECTIONS) assert.ok(short(start, larger), 'a larger title alone is taken for a version')
    const [, moved, recoloured] = DIRECTIONS
    assert.equal(moved.short({ elements: [{ id: 'a', frame: 1 }, { id: 'b', frame: 1 }] }, { elements: [{ id: 'a', frame: 2 }, { id: 'b', frame: 2 }] }), undefined)
    // What is locked cannot be asked to move.
    assert.equal(moved.short({ elements: [{ id: 'a', frame: 1 }, { id: 'b', frame: 1 }], overrides: { b: { locked: true } } }, { elements: [{ id: 'a', frame: 2 }, { id: 'b', frame: 1 }] }), undefined)
    assert.equal(recoloured.short({ palette: 'a', elements: [{ id: 'a' }] }, { palette: 'b', elements: [{ id: 'a', face: 'bebas' }] }), undefined)
    assert.ok(recoloured.short({ palette: 'a' }, { palette: 'b' }))
    return Promise.resolve()
  })

  await check('one of three versions is made again alone, and only as a version of this page', async () => {
    const remake = (path: string, place = 1) =>
      fetch(`${base}/__axis/agent?path=a.axis.json`, { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ text: 'p.elements[0].size = 200', remake: { path, place } }) })
    const lines = (await (await remake('a-v2.axis.json')).text()).trim().split('\n').map((line) => JSON.parse(line) as AgentEvent & { version?: string })
    assert.ok(lines.every(({ version }) => version === 'a-v2.axis.json'))
    assert.equal(lines.at(-1)?.kind, 'done')
    assert.deepEqual(readdirSync(root).filter((name) => /-v\d/.test(name)), ['a-v2.axis.json'])
    assert.deepEqual(read(), start)
    // What is there already is not written over.
    const again = (await (await remake('a-v2.axis.json')).text()).trim().split('\n').at(-1) ?? ''
    assert.equal((JSON.parse(again) as AgentEvent).kind, 'error')
    rmSync(join(root, 'a-v2.axis.json'))
    for (const path of ['a.axis.json', 'b-v2.axis.json', 'a-v2-v1.axis.json']) assert.equal((await remake(path)).status, 400, path)
    assert.equal((await remake('a-v2.axis.json', 7)).status, 400)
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
    // The next request need not wait to be asked until the stopped one has ended.
    const next = await post('p.elements[0].size = 400')
    assert.equal(next.status, 200)
    assert.deepEqual(read(), start)
    await next.text()
    assert.equal(read().elements[0].size, 400)
  })

  await check('a page that is gone is said to be, and the studio stays up', async () => {
    rmSync(file)
    for (const request of [{ versions: true }, { remake: { path: 'a-v1.axis.json', place: 0 } }, {}]) {
      const response = await fetch(`${base}/__axis/agent?path=a.axis.json`, { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ text: '0', ...request }) })
      const last = JSON.parse((await response.text()).trim().split('\n').at(-1) ?? '') as AgentEvent
      assert.equal(last.kind, 'error')
    }
    put()
  })

  await check('only the studio may ask, and only about pages of the folder', async () => {
    assert.equal((await post('0', { origin: 'https://example.com' })).status, 403)
    assert.equal((await post('x', { type: 'text/plain' })).status, 403)
    assert.equal((await post('x', { path: '../a.axis.json' })).status, 403)
    assert.equal((await post('x', { path: 'claude.mjs' })).status, 403)
  })

  await check('a computer without Claude Code, or without a sign-in, is told so', async () => {
    const ready = async () => (await fetch(`${base}/__axis/agent`)).json()
    assert.deepEqual(await ready(), { not: 'signedOut' })
    process.env.AXIS_AGENT = join(root, 'nowhere')
    const failed = (await ask('x')).at(-1)
    assert.ok(failed?.kind === 'error' && failed.reason === 'missing')
    assert.deepEqual(await ready(), { not: 'missing' })
  })
} finally {
  server.close()
  rmSync(root, { recursive: true, force: true })
}
