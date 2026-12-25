/**
 * Puts a finished set of posters in the site's library: `npm run library:add -- <folder> [<folder>…]`.
 *
 * A folder holds `set.json` (`{ "id", "name", "zh", "made" }`, and in `titles` the Chinese name of a poster by its own,
 * `"last-boat": "末班船"`; the ones the library has already stay) and one picture a poster, `01-last-boat.jpg`, with its
 * page beside it, `01-last-boat.axis.json`, and the photos the page names. The numbers give the order. Without a page, or
 * with one this version of the tools draws otherwise than its picture, a poster can be looked at but not opened as a page;
 * the script says which and why, and adding the folder again later puts that right.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, extname, join, resolve } from 'node:path'
import { chromium, type Page } from 'playwright'
import { run } from '../../cli/main'
import type { PosterSet } from '../../src/library/types'
import { mapPhotos, pagePhotos, photoType, readPhoto } from '../../src/page/photos'
import type { AxisPage } from '../../src/page/types'
import { UPLOAD_MAX_SIDE } from '../../src/render/decodeImageFile'

const PUBLIC = 'public/library'
const SETS = 'src/library/sets'
/** Width of the picture a poster is looked at in, and of its tile, px. */
const VIEW = 1080
const TILE = 480
/** Mean difference of a colour channel (0 to 255) from which a page no longer draws its picture. */
const SAME = Number(process.env.LIBRARY_SAME ?? 5)

const ID = /^[a-z][a-z0-9-]*$/

const toDataUrl = (bytes: Buffer, type: string) => `data:${type};base64,${bytes.toString('base64')}`

/** Draws a picture at most `side` px wide (`long`: on its longer side) as a WebP. */
async function webp(page: Page, source: string, side: number, quality: number, long = false) {
  const made = await page.evaluate(
    async ([href, side, quality, long]) => {
      const image = new Image()
      image.src = href
      await image.decode()
      const { naturalWidth: w, naturalHeight: h } = image
      const scale = Math.min(1, side / (long ? Math.max(w, h) : w))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(w * scale)
      canvas.height = Math.round(h * scale)
      const context = canvas.getContext('2d')!
      context.imageSmoothingQuality = 'high'
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      return { data: canvas.toDataURL('image/webp', quality).split(',')[1], width: canvas.width, height: canvas.height }
    },
    [source, side, quality, long] as const,
  )
  return { ...made, bytes: Buffer.from(made.data, 'base64') }
}

/** Mean difference of two pictures, looked at small enough for grain and sharpness not to count. */
function difference(page: Page, a: string, b: string) {
  return page.evaluate(
    async (sources) => {
      const [one, two] = await Promise.all(
        sources.map(async (href) => {
          const image = new Image()
          image.src = href
          await image.decode()
          const canvas = document.createElement('canvas')
          canvas.width = 160
          canvas.height = 200
          const context = canvas.getContext('2d')!
          context.imageSmoothingQuality = 'high'
          context.drawImage(image, 0, 0, 160, 200)
          return context.getImageData(0, 0, 160, 200).data
        }),
      )
      return one.reduce((sum, value, at) => sum + Math.abs(value - two[at]), 0) / ((one.length * 3) / 4)
    },
    [a, b],
  )
}

/** The page as the library keeps it, its photos stored once each under a name made from what is in them. */
async function storePage(browserPage: Page, folder: string, raw: AxisPage) {
  const { photos = {}, ...page } = raw
  const names = new Map<string, string>()
  for (const ref of pagePhotos(page)) {
    if (!('file' in ref) || !ref.file || names.has(ref.file)) continue
    const carried = Object.hasOwn(photos, ref.file) ? readPhoto(photos[ref.file]) : undefined
    const beside = join(folder, ref.file)
    if (!carried && !existsSync(beside)) throw new Error(`${ref.file} is not there`)
    const source = carried ? (photos[ref.file] as string) : toDataUrl(readFileSync(beside), photoType(ref.file) ?? 'image/png')
    const { bytes } = await webp(browserPage, source, UPLOAD_MAX_SIDE, 0.88, true)
    const name = `${createHash('sha256').update(bytes).digest('hex').slice(0, 12)}.webp`
    mkdirSync(join(PUBLIC, 'photos'), { recursive: true })
    writeFileSync(join(PUBLIC, 'photos', name), bytes)
    names.set(ref.file, name)
  }
  delete (page as { output?: unknown }).output
  return mapPhotos(page, (ref) => ('file' in ref && ref.file ? { file: names.get(ref.file)! } : ref))
}

/** Draws a stored page; the reason it cannot be opened when there is one. */
async function draw(browserPage: Page, page: AxisPage, picture: string, work: string): Promise<string | undefined> {
  const file = join(work, 'page.axis.json')
  // The photos are looked for beside the page.
  const beside = mapPhotos(page, (ref) => ('file' in ref && ref.file ? { file: resolve(PUBLIC, 'photos', ref.file) } : ref))
  writeFileSync(file, JSON.stringify({ ...beside, output: { svg: false, png: { scale: 1 } } }))
  let said = ''
  const code = await run(['render', file, '--out', work], { cwd: process.cwd(), stdout: () => undefined, stderr: (text) => { said += text } })
  if (code) return said.trim().split('\n')[0]
  const unknown = said.split('\n').find((line) => /unknown|not a (valid|face|field)/.test(line))
  if (unknown) return unknown.replace(/^.*?\.axis\.json: /, '')
  const off = await difference(browserPage, picture, toDataUrl(readFileSync(join(work, 'page.png')), 'image/png'))
  return off > SAME ? `drawn otherwise than its picture (${off.toFixed(1)})` : undefined
}

const folders = process.argv.slice(2)
if (!folders.length) throw new Error('usage: npm run library:add -- <folder> [<folder>…]')
const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM })
const work = mkdtempSync(join(tmpdir(), 'library-'))
try {
  const browserPage = await browser.newPage()
  mkdirSync(SETS, { recursive: true })
  for (const folder of folders) {
    const { id, name, zh, made, titles = {} } = JSON.parse(readFileSync(join(folder, 'set.json'), 'utf8')) as PosterSet & { titles?: Record<string, string> }
    if (!ID.test(id) || !name || !zh || !/^\d{4}-\d{2}-\d{2}$/.test(made)) throw new Error(`${folder}/set.json needs id, name, zh and made (a date)`)
    const before = join(SETS, `${id}.json`)
    const known = existsSync(before) ? (JSON.parse(readFileSync(before, 'utf8')) as PosterSet).posters : []
    const out = join(PUBLIC, id)
    rmSync(out, { recursive: true, force: true })
    mkdirSync(out, { recursive: true })
    const set: PosterSet = { id, name, zh, made, posters: [] }
    for (const file of readdirSync(folder).filter((entry) => /^\d+-.*\.(jpe?g|png|webp)$/i.test(entry)).sort()) {
      const stem = basename(file, extname(file))
      const slug = stem.replace(/^\d+-/, '')
      if (!ID.test(slug) || set.posters.some((poster) => poster.id === slug)) throw new Error(`${folder}/${file}: a poster needs a name of its own in small letters`)
      const picture = toDataUrl(readFileSync(join(folder, file)), photoType(file)!)
      const view = await webp(browserPage, picture, VIEW, 0.72)
      writeFileSync(join(out, `${slug}.webp`), view.bytes)
      writeFileSync(join(out, `${slug}-tile.webp`), (await webp(browserPage, picture, TILE, 0.8)).bytes)
      const pageFile = join(folder, `${stem}.axis.json`)
      let closed: string | undefined = 'no page'
      if (existsSync(pageFile)) {
        const page = await storePage(browserPage, folder, JSON.parse(readFileSync(pageFile, 'utf8')) as AxisPage)
        closed = await draw(browserPage, page, picture, work)
        if (!closed) writeFileSync(join(out, `${slug}.axis.json`), JSON.stringify(page))
      }
      const title = titles[slug] ?? known.find((poster) => poster.id === slug)?.zh
      set.posters.push({ id: slug, ...(title ? { zh: title } : {}), width: view.width, height: view.height, ...(closed ? {} : { page: true }) })
      console.log(`${id}/${slug}: ${closed ? `to look at only, ${closed}` : 'opens'}`)
    }
    writeFileSync(join(SETS, `${id}.json`), `${JSON.stringify(set, undefined, 2)}\n`)
  }
  // Photos only an earlier version of a set drew.
  const drawn = readdirSync(PUBLIC, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.axis.json')).map((file) => readFileSync(join(PUBLIC, file), 'utf8')).join()
  for (const photo of existsSync(join(PUBLIC, 'photos')) ? readdirSync(join(PUBLIC, 'photos')) : []) if (!drawn.includes(photo)) rmSync(join(PUBLIC, 'photos', photo))
} finally {
  await browser.close()
  rmSync(work, { recursive: true, force: true })
}
