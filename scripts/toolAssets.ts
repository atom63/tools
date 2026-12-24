import { readFile } from 'node:fs/promises'
import type { ToolAssetLoader } from '../src/tools/types'

/** Node asset loader for harness scripts: reads from `public/`. */
export const readToolAsset: ToolAssetLoader = async (path) => {
  const buffer = await readFile(new URL(`../public/${path}`, import.meta.url))
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer
}
