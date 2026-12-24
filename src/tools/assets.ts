import type { ToolAssetLoader } from './types'

/** Browser asset loader: fetches from Vite's public directory. */
export const fetchToolAsset: ToolAssetLoader = async (path) => {
  const response = await fetch(`${import.meta.env.BASE_URL}${path}`)
  if (!response.ok) throw new Error(`Unable to load ${path}: ${response.status}`)
  return response.arrayBuffer()
}
