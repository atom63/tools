import { bytesToBase64 } from '../image/raster'
import type { ToolAssetLoader } from '../types'

/** The cut-out pictures in one folder of `public/`, each loaded once and kept as a data URI. */
export function pictureFolder(folder: string) {
  const hrefs = new Map<string, string>()
  const loads = new Map<string, Promise<void>>()
  return {
    /** The picture, or nothing until it has loaded. */
    href: (name: string) => hrefs.get(name) ?? '',
    load(name: string, loadAsset: ToolAssetLoader) {
      if (hrefs.has(name)) return undefined
      const load =
        loads.get(name) ??
        loadAsset(`${folder}/${name}.png`).then(
          (bytes) => void hrefs.set(name, `data:image/png;base64,${bytesToBase64(new Uint8Array(bytes))}`),
          (error: unknown) => {
            loads.delete(name)
            throw error
          },
        )
      loads.set(name, load)
      return load
    },
  }
}
