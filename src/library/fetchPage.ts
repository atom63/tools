import { pagePhotos, photoDataUrl, photoType } from '../page/photos'
import type { AxisPage } from '../page/types'
import { posterPageUrl, posterPhotoUrl, type LibraryPoster } from './index'

async function get(url: string) {
  const response = await fetch(url)
  // The site answers an address it does not know with its own page.
  if (!response.ok || response.headers.get('content-type')?.startsWith('text/html')) throw new Error(`${url}: ${response.status}`)
  return response
}

function toBase64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve((reader.result as string).split(',')[1])
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

/** A poster's page with its photos in it, as a file that opens anywhere. */
export async function fetchPosterPage(poster: LibraryPoster): Promise<AxisPage> {
  const page = (await (await get(posterPageUrl(poster))).json()) as AxisPage
  const files = new Set(pagePhotos(page).flatMap((ref) => ('file' in ref && ref.file ? [ref.file] : [])))
  const photos = await Promise.all(
    [...files].map(async (file) => [file, photoDataUrl({ type: photoType(file)!, base64: await toBase64(await (await get(posterPhotoUrl(file))).blob()) })] as const),
  )
  return photos.length ? { ...page, photos: Object.fromEntries(photos) } : page
}
