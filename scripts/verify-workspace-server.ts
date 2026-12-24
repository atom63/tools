import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import { createServer, request, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { workspaceHandler, type WorkspaceEntry } from '../cli/workspace'

/*
 * The local workspace's HTTP API, without a browser: a temp folder served by the same middleware
 * the dev server uses. Run with `npm run verify:workspace-server`; throws on the first failure.
 */

const root = await mkdtemp(join(tmpdir(), 'axis-workspace-'))
const config = (tool: string, extra: Record<string, unknown> = {}) => `${JSON.stringify({ format: 'axis/1', tool, ...extra }, null, 2)}\n`
await mkdir(join(root, '作品'))
await mkdir(join(root, 'out'))
await mkdir(join(root, 'node_modules'))
await mkdir(join(root, '.hidden'))
await writeFile(join(root, 'a.axis.json'), config('contour'))
await writeFile(join(root, '作品', '台灯 3.axis.json'), config('image-stretch'))
await writeFile(join(root, 'broken.axis.json'), '{')
await writeFile(join(root, 'out', 'x.axis.json'), config('contour'))
await writeFile(join(root, 'node_modules', 'y.axis.json'), config('contour'))
await writeFile(join(root, '.hidden', 'z.axis.json'), config('contour'))
await copyFile('public/samples/table-lamp.jpg', join(root, 'lamp.jpg'))
const old = new Date(Date.now() - 60_000)
for (const path of ['作品/台灯 3.axis.json', 'broken.axis.json']) await utimes(join(root, path), old, old)

const handler = workspaceHandler(root)
const server = createServer((req, res) =>
  handler(req, res, () => {
    res.statusCode = 404
    res.end('next')
  }),
)
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
const at = (route: string, path: string, extra = '') => `${base}/__axis/${route}?path=${encodeURIComponent(path)}${extra}`

async function check(name: string, body: () => Promise<void>) {
  await body()
  console.log(`ok ${name}`)
}

await check('an unreadable entry is a tile, not a failed list', async () => {
  await mkdir(join(root, 'dir.axis.json'))
  await symlink(join(root, 'nowhere.json'), join(root, 'dangling.axis.json'))
  const response = await fetch(`${base}/__axis/list`)
  assert.equal(response.status, 200)
  const { configs } = (await response.json()) as { configs: WorkspaceEntry[] }
  assert.ok(!configs.some((entry) => entry.path === 'dir.axis.json'), 'a folder named like a configuration is not listed')
  assert.ok(configs.find((entry) => entry.path === 'dangling.axis.json')?.error, 'a dangling link lists with its error')
  await rm(join(root, 'dir.axis.json'), { recursive: true })
  await rm(join(root, 'dangling.axis.json'))
})

await check('list skips out/, node_modules and dot-folders, newest first', async () => {
  const listed = (await (await fetch(`${base}/__axis/list`)).json()) as { root: string; configs: WorkspaceEntry[] }
  assert.equal(listed.root, root.split('/').pop())
  assert.deepEqual(listed.configs.map((entry) => entry.path).sort(), ['a.axis.json', 'broken.axis.json', '作品/台灯 3.axis.json'])
  assert.equal(listed.configs[0].path, 'a.axis.json')
  assert.equal(listed.configs[0].tool, 'contour')
  const broken = listed.configs.find((entry) => entry.path === 'broken.axis.json')
  assert.ok(broken?.error, 'broken.axis.json lists its error')
  assert.equal(broken?.tool, undefined)
})

await check('config reads and writes, refusing non-configurations', async () => {
  const read = await fetch(at('config', '作品/台灯 3.axis.json'))
  assert.equal(read.status, 200)
  assert.equal(await read.text(), config('image-stretch'))
  const text = config('contour', { seed: 9 })
  const put = await fetch(at('config', '作品/台灯 3.axis.json'), { method: 'PUT', body: text })
  assert.equal(put.status, 200)
  assert.equal(typeof ((await put.json()) as { mtime: number }).mtime, 'number')
  assert.equal(await readFile(join(root, '作品', '台灯 3.axis.json'), 'utf8'), text)
  assert.equal((await fetch(at('config', 'a.axis.json'), { method: 'PUT', body: '{"format":"x"}' })).status, 400)
  assert.equal((await fetch(at('config', 'missing.axis.json'))).status, 404)
})

await check('a write based on an old read is refused, so the disk wins', async () => {
  const read = await fetch(at('config', 'a.axis.json'))
  const base = read.headers.get('x-axis-mtime')
  assert.ok(base, 'a read says the modified time it saw')
  await new Promise((done) => setTimeout(done, 20))
  await writeFile(join(root, 'a.axis.json'), config('contour', { seed: 40 }))
  const stale = await fetch(at('config', 'a.axis.json', `&base=${base}`), { method: 'PUT', body: config('contour', { seed: 41 }) })
  assert.equal(stale.status, 409)
  assert.equal(await readFile(join(root, 'a.axis.json'), 'utf8'), config('contour', { seed: 40 }))
  const fresh = await fetch(at('config', 'a.axis.json'))
  const ok = await fetch(at('config', 'a.axis.json', `&base=${fresh.headers.get('x-axis-mtime')}`), { method: 'PUT', body: config('contour', { seed: 42 }) })
  assert.equal(ok.status, 200)
  assert.equal((await fetch(at('config', 'gone.axis.json', `&base=${base}`), { method: 'PUT', body: config('contour') })).status, 409)
  assert.ok(!existsSync(join(root, 'gone.axis.json')), 'a based write never recreates a deleted file')
})

await check('paths that leave the folder or are not ours are refused', async () => {
  assert.equal((await fetch(at('config', '../evil.axis.json'), { method: 'PUT', body: config('contour') })).status, 403)
  assert.equal((await fetch(at('config', 'a.json'), { method: 'PUT', body: config('contour') })).status, 403)
  assert.equal((await fetch(at('file', '../../etc/hosts'))).status, 403)
  assert.equal((await fetch(at('file', 'a.axis.json'))).status, 403)
  assert.ok(!existsSync(join(root, '..', 'evil.axis.json')))
})

await check('files serve images and new names never overwrite', async () => {
  const photo = await fetch(at('file', 'lamp.jpg'))
  assert.equal(photo.status, 200)
  assert.equal(photo.headers.get('content-type'), 'image/jpeg')
  assert.deepEqual(Buffer.from(await photo.arrayBuffer()), await readFile(join(root, 'lamp.jpg')))
  const same = await fetch(at('file', 'lamp.jpg'), { method: 'PUT', body: await readFile(join(root, 'lamp.jpg')) })
  assert.deepEqual(await same.json(), { path: 'lamp.jpg' })
  const other = await fetch(at('file', 'lamp.jpg'), { method: 'PUT', body: await readFile('public/samples/chair.jpg') })
  assert.deepEqual(await other.json(), { path: 'lamp-2.jpg' })
  assert.deepEqual(await readFile(join(root, 'lamp-2.jpg')), await readFile('public/samples/chair.jpg'))
})

await check('exports land in out/ beside the configuration', async () => {
  const written = await fetch(at('out', '作品/台灯 3.axis.json', '&ext=png'), { method: 'PUT', body: Buffer.from('png') })
  assert.deepEqual(await written.json(), { path: '作品/out/台灯 3.png' })
  assert.equal(await readFile(join(root, '作品', 'out', '台灯 3.png'), 'utf8'), 'png')
  assert.equal((await fetch(at('out', 'a.axis.json', '&ext=exe'), { method: 'PUT', body: 'x' })).status, 403)
  // The loop export falls back to WebM where the browser cannot encode MP4.
  assert.deepEqual(await (await fetch(at('out', 'a.axis.json', '&ext=webm'), { method: 'PUT', body: 'w' })).json(), { path: 'out/a.webm' })
})

await check('separation plates land in out/ beside the configuration', async () => {
  const written = await fetch(at('out', '作品/台灯 3.axis.json', '&ext=plate-accent.png'), { method: 'PUT', body: Buffer.from('plate') })
  assert.deepEqual(await written.json(), { path: '作品/out/台灯 3.plate-accent.png' })
  assert.equal(await readFile(join(root, '作品', 'out', '台灯 3.plate-accent.png'), 'utf8'), 'plate')
  assert.equal((await fetch(at('out', 'a.axis.json', '&ext=plate-paper.png'), { method: 'PUT', body: 'x' })).status, 403)
})

await check('events report a changed configuration', async () => {
  const event = await new Promise<{ path: string; kind: string }>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('no change event within 2 s')), 2000)
    request(`${base}/__axis/events`, (res: IncomingMessage) => {
      assert.equal(res.headers['content-type'], 'text/event-stream')
      let buffer = ''
      res.setEncoding('utf8')
      res.on('data', (chunk: string) => {
        buffer += chunk
        const line = buffer.split('\n').find((item) => item.startsWith('data: ') && item.includes('a.axis.json'))
        if (!line) return
        clearTimeout(timer)
        res.destroy()
        resolve(JSON.parse(line.slice(6)) as { path: string; kind: string })
      })
      setTimeout(() => void writeFile(join(root, 'a.axis.json'), config('contour', { seed: 3 })), 100)
    })
      .on('error', () => undefined)
      .end()
  })
  assert.deepEqual(event, { path: 'a.axis.json', kind: 'change' })
})

await check('a file replaced by a rename still reports its next change', async () => {
  const seen: string[] = []
  const controller = new AbortController()
  const stream = await fetch(`${base}/__axis/events`, { signal: controller.signal })
  const reader = stream.body!.getReader()
  const decoder = new TextDecoder()
  void (async () => {
    for (;;) {
      const { value, done } = await reader.read().catch(() => ({ value: undefined, done: true }))
      if (done) return
      seen.push(decoder.decode(value))
    }
  })()
  await new Promise((done) => setTimeout(done, 300))
  const read = await fetch(at('config', 'a.axis.json'))
  await fetch(at('config', 'a.axis.json', `&base=${read.headers.get('x-axis-mtime')}`), { method: 'PUT', body: config('contour', { seed: 50 }) })
  await new Promise((done) => setTimeout(done, 400))
  seen.length = 0
  await writeFile(join(root, 'a.axis.json'), config('contour', { seed: 51 }))
  for (let waited = 0; waited < 3000 && !seen.join('').includes('a.axis.json'); waited += 100) await new Promise((done) => setTimeout(done, 100))
  controller.abort()
  assert.ok(seen.join('').includes('a.axis.json'), 'no event for an agent write after the server replaced the file')
})

/** The events of one stream until `until` returns, as text. */
async function events(during: () => Promise<void>, until: (text: string) => boolean) {
  const seen: string[] = []
  const controller = new AbortController()
  const stream = await fetch(`${base}/__axis/events`, { signal: controller.signal })
  const reader = stream.body!.getReader()
  const decoder = new TextDecoder()
  void (async () => {
    for (;;) {
      const { value, done } = await reader.read().catch(() => ({ value: undefined, done: true }))
      if (done) return
      seen.push(decoder.decode(value))
    }
  })()
  await new Promise((done) => setTimeout(done, 300))
  await during()
  for (let waited = 0; waited < 3000 && !until(seen.join('')); waited += 100) await new Promise((done) => setTimeout(done, 100))
  controller.abort()
  return seen.join('')
}

await check('a page is listed as one and saved in place', async () => {
  const text = JSON.stringify({ format: 'axis/2', elements: [] })
  await writeFile(join(root, 'poster.axis.json'), text)
  await writeFile(join(root, 'hollow.axis.json'), JSON.stringify({ format: 'axis/2' }))
  const { configs } = (await (await fetch(`${base}/__axis/list`)).json()) as { configs: WorkspaceEntry[] }
  assert.equal(configs.find(({ path }) => path === 'poster.axis.json')?.page, true)
  assert.match(configs.find(({ path }) => path === 'hollow.axis.json')?.error ?? '', /elements/)
  await rm(join(root, 'hollow.axis.json'))
})

await check('the last version the studio did not write is kept beside the file', async () => {
  const path = join(root, 'poster.axis.json')
  const original = () => readFile(join(root, '.axis', 'poster.axis.json'), 'utf8')
  const version = (n: number) => JSON.stringify({ format: 'axis/2', elements: [], t: n / 10 })
  const save = async (n: number) => {
    const read = await fetch(at('config', 'poster.axis.json'))
    await read.text()
    assert.equal((await fetch(at('config', 'poster.axis.json', `&base=${read.headers.get('x-axis-mtime')}`), { method: 'PUT', body: version(n) })).status, 200)
  }
  await writeFile(path, version(1))
  await save(2)
  assert.equal(await original(), version(1))
  await save(3)
  assert.equal(await original(), version(1), 'a second save took the first one for the original')
  await writeFile(path, version(4))
  await save(5)
  assert.equal(await original(), version(4), "the agent's next version is not kept")
  const refused = await fetch(at('config', 'poster.axis.json', '&base=1'), { method: 'PUT', body: version(6) })
  assert.equal(refused.status, 409)
  assert.equal(await original(), version(4))
  const { configs } = (await (await fetch(`${base}/__axis/list`)).json()) as { configs: WorkspaceEntry[] }
  assert.ok(!configs.some(({ path }) => path.startsWith('.axis/')), 'an original is listed as a configuration')
  await rm(path)
})

await check('a verdict stays through changes by hand and ends with the next version', async () => {
  const path = join(root, 'judged.axis.json')
  const version = (n: number) => JSON.stringify({ format: 'axis/2', elements: [], t: n / 10 })
  const entry = async () => ((await (await fetch(`${base}/__axis/list`)).json()) as { configs: WorkspaceEntry[] }).configs.find((one) => one.path === 'judged.axis.json')!
  const say = async (body: unknown, mtime?: number) => (await fetch(at('verdict', 'judged.axis.json', `&base=${mtime ?? (await entry()).mtime}`), { method: 'PUT', body: JSON.stringify(body) })).status
  const save = async (n: number) => assert.equal((await fetch(at('config', 'judged.axis.json', `&base=${(await entry()).mtime}`), { method: 'PUT', body: version(n) })).status, 200)
  await writeFile(path, version(1))
  assert.equal((await entry()).verdict, undefined)
  assert.equal(await say({ verdict: 'no', reasons: ['paper', 'picture', 'mood'] }), 200)
  assert.deepEqual((await entry()).verdict, { verdict: 'no', reasons: ['picture', 'paper'] })
  assert.equal(await readFile(path, 'utf8'), version(1), 'a verdict changed the file')
  await save(2)
  await save(3)
  assert.deepEqual((await entry()).verdict, { verdict: 'no', reasons: ['picture', 'paper'] }, 'a change by hand dropped the verdict')
  assert.equal(await say({ verdict: 'yes', reasons: ['paper'] }), 200)
  await save(4)
  assert.deepEqual((await entry()).verdict, { verdict: 'yes' }, 'a verdict on a version changed by hand ends with the next change')
  const seen = (await entry()).mtime
  await writeFile(path, version(5))
  await utimes(path, new Date(seen + 5000), new Date(seen + 5000))
  assert.equal((await entry()).verdict, undefined, "the agent's next version has the verdict of the last one")
  assert.equal(await say({ verdict: 'yes' }, seen), 409, 'a verdict on a version no longer there is taken')
  assert.equal(await say({ verdict: 'maybe' }), 400)
  assert.equal(await say({ verdict: 'yes' }), 200)
  assert.equal(await say(null), 200)
  assert.equal((await entry()).verdict, undefined)
  await rm(path)
})

await check('a file opened and deleted before the watch reported it still reports its deletion', async () => {
  const unlinked = (text: string) => text.includes('"path":"brief.axis.json","kind":"unlink"')
  const text = await events(async () => {
    // Written, read by an editor and deleted inside one debounce: no event for it has gone out yet.
    await writeFile(join(root, 'brief.axis.json'), config('contour'))
    assert.equal((await fetch(at('config', 'brief.axis.json'))).status, 200)
    await rm(join(root, 'brief.axis.json'))
  }, unlinked)
  assert.ok(unlinked(text), `no unlink for a file an editor had open: ${text.trim() || 'no events'}`)
})

await check('every photo type the upload accepts is stored', async () => {
  const put = await fetch(at('file', 'shot.avif'), { method: 'PUT', body: Buffer.from('avif') })
  assert.equal(put.status, 200)
  assert.equal((await fetch(at('file', 'shot.avif'))).headers.get('content-type'), 'image/avif')
})

await check('the production build carries no workspace code', async () => {
  assert.ok(existsSync('dist/index.html'), 'run `npm run build` first: this check reads dist/')
  const files = (await readdir('dist', { recursive: true })).filter((name) => /\.(js|html)$/.test(name))
  for (const name of files) {
    const text = await readFile(join('dist', name), 'utf8')
    for (const marker of ['/__axis', 'workspace-seen', 'workspace-tile', 'from: cycle']) assert.ok(!text.includes(marker), `dist/${name} carries workspace code (${marker})`)
  }
})

server.close()
console.log('Workspace server verification passed.')
process.exit(0)
