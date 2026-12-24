import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { packPage, unpackPage } from '../../cli/page'
import type { ImageRef } from '../../src/config/types'
import { freePhotoName, mapPhotos, pagePhotos, photoType } from '../../src/page/photos'
import type { AxisPage } from '../../src/page/types'
import { assert, fc, holds, holdsAsync, type Property } from './harness'

const files = fc.constantFrom('a.jpg', 'a.png', 'one/a.jpg', 'two/a.jpg', 'a-2.jpg', '灯.webp')
const refs = fc.oneof({ weight: 4, arbitrary: files.map((file): ImageRef => ({ file })) }, { weight: 1, arbitrary: fc.constant<ImageRef>({ sample: 'banana' }) })
const elements = fc.array(refs, { maxLength: 5 }).map((list) => list.map((subject, at) => ({ id: `e${at}`, tool: 'subject-mask', inputs: { subject } })))
const pages = fc.record({ front: elements, sheet: elements }).map(({ front, sheet }): AxisPage => ({ format: 'axis/2', elements: [...front, { id: 's', sheet: 'card' }], sheets: { card: { elements: sheet } } }))
const nameOf = (ref: ImageRef) => ('file' in ref ? ref.file : undefined)

export const properties: Property[] = [
  {
    name: 'page photos: a page whose photos stay the same stays the same object, and a new name reaches every photo and nothing else',
    fix: 'no past bug: written with the photos a page file carries',
    check: () =>
      holds(pages, 300, (page) => {
        assert(mapPhotos(page, (ref) => ref) === page, 'a page nothing changed on is a new object')
        const renamed = mapPhotos(page, (ref) => (nameOf(ref) ? { file: `x/${nameOf(ref)}` } : ref))
        assert(JSON.stringify(pagePhotos(renamed).map(nameOf)) === JSON.stringify(pagePhotos(page).map((ref) => nameOf(ref) && `x/${nameOf(ref)}`)), 'a photo was missed')
        const back = mapPhotos(renamed, (ref) => (nameOf(ref) ? { file: nameOf(ref)!.slice(2) } : ref))
        assert(JSON.stringify(back) === JSON.stringify(page), 'more than the names changed')
      }),
  },
  {
    name: 'page photos: a page packed and unpacked elsewhere names the same bytes for every picture, and writes over nothing',
    fix: 'no past bug: written with the photos a page file carries',
    check: () =>
      holdsAsync(fc.record({ page: pages, bytes: fc.dictionary(files, fc.constantFrom('1', '22', '333')), there: fc.dictionary(fc.constantFrom('a.jpg', 'a-2.jpg', 'a.png'), fc.constantFrom('1', 'other')) }), 60, async ({ page, bytes, there }) => {
        const dir = await mkdtemp(join(tmpdir(), 'axis-photos-'))
        try {
          const put = async (path: string, text: string) => {
            await mkdir(dirname(join(dir, path)), { recursive: true })
            await writeFile(join(dir, path), text)
          }
          const content = (file: string) => bytes[file] ?? 'same'
          for (const ref of pagePhotos(page)) if (nameOf(ref)) await put(`from/${nameOf(ref)}`, content(nameOf(ref)!))
          await put('from/p.axis.json', JSON.stringify(page))
          for (const [file, text] of Object.entries(there)) await put(`to/${file}`, text)
          await put('to/p.axis.json', JSON.stringify(await packPage(join(dir, 'from/p.axis.json'))))
          const { page: out } = await unpackPage(join(dir, 'to/p.axis.json'), join(dir, 'to'))
          const [before, after] = [pagePhotos(page), pagePhotos(out)]
          assert(before.length === after.length && !out.photos, 'the page lost or kept photos')
          for (const [at, ref] of before.entries()) {
            const [was, is] = [nameOf(ref), nameOf(after[at])]
            assert(!was === !is && (!is || (await readFile(join(dir, 'to', is), 'utf8')) === content(was!)), `picture ${at} has another photo: ${was} became ${is}`)
          }
          for (const [file, text] of Object.entries(there)) assert((await readFile(join(dir, 'to', file), 'utf8')) === text, `${file} was written over`)
        } finally {
          await rm(dir, { recursive: true, force: true })
        }
      }),
  },
  {
    name: 'page photos: a carried photo of any name is a plain photo file, inside the folder and new to it',
    fix: 'no past bug: a page file comes from anywhere, so a name in it must not reach another file',
    check: () =>
      holds(fc.record({ type: fc.constantFrom('image/jpeg', 'image/png', 'image/avif'), name: fc.oneof(fc.string(), fc.constantFrom('..', '.', '../../x.png', '.bashrc', 'C:\\a.jpg', 'Makefile', 'p.axis.json')), taken: fc.array(fc.constantFrom('x.png', 'a.jpg', 'photo.jpg')) }), 500, ({ name, type, taken }) => {
        const free = freePhotoName(name, type, (candidate) => taken.includes(candidate))
        assert(!/[\\/]/.test(free) && !free.startsWith('.') && !!photoType(free) && !taken.includes(free), `${JSON.stringify(name)} became ${JSON.stringify(free)}`)
      }),
  },
]
