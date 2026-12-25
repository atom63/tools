/** The poster library: every set's index matches its files, and every page in it is one this version draws in full. */
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PosterSet } from '../src/library/types'
import { pagePhotos } from '../src/page/photos'
import { resolvePage } from '../src/page/resolve'
import { tools } from '../src/tools'

const SETS = 'src/library/sets'
const PUBLIC = 'public/library'

const sets = readdirSync(SETS).map((file) => {
  const set = JSON.parse(readFileSync(join(SETS, file), 'utf8')) as PosterSet
  assert.equal(file, `${set.id}.json`)
  return set
})
const photos = new Set<string>()
let pages = 0
for (const set of sets) {
  assert.ok(set.name && set.zh && /^\d{4}-\d{2}-\d{2}$/.test(set.made), `${set.id}: needs name, zh and made`)
  const files = set.posters.flatMap(({ id, page }) => [`${id}.webp`, `${id}-tile.webp`, ...(page ? [`${id}.axis.json`] : [])])
  assert.deepEqual(readdirSync(join(PUBLIC, set.id)).sort(), files.sort(), `${set.id}: its files are not the ones its index names`)
  for (const poster of set.posters.filter(({ page }) => page)) {
    const where = `${set.id}/${poster.id}`
    const page = JSON.parse(readFileSync(join(PUBLIC, `${where}.axis.json`), 'utf8'))
    const read = resolvePage(page, tools)
    // A setting left over from an element that was taken off the page changes nothing.
    assert.deepEqual(read.issues.filter(({ message }) => !message.startsWith('no element has this id')), [], `${where}: not drawn in full`)
    for (const ref of pagePhotos(page)) {
      if (!('file' in ref) || !ref.file) continue
      assert.ok(existsSync(join(PUBLIC, 'photos', ref.file)), `${where}: ${ref.file} is missing`)
      photos.add(ref.file)
    }
    pages += 1
  }
}
assert.deepEqual(readdirSync(PUBLIC).filter((name) => name !== 'photos').sort(), sets.map(({ id }) => id).sort(), 'a folder without a set')
assert.deepEqual(readdirSync(join(PUBLIC, 'photos')).filter((name) => !photos.has(name)), [], 'photos no page draws')
console.log(`library ok: ${sets.length} sets, ${sets.reduce((sum, { posters }) => sum + posters.length, 0)} posters, ${pages} open as pages`)
