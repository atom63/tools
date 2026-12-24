import type { CSSProperties } from 'react'

/**
 * Runtime geometry for the crop and camera previews, passed as custom properties that App.css reads
 * (`.crop-control__preview` and `.crop-control__rect`), so the markup sets no style of its own.
 */
export function aspectStyle(width: number, height: number): CSSProperties {
  return { '--crop-aspect': `${width} / ${height}` } as CSSProperties
}

export function rectStyle(rect: { x: number; y: number; w: number; h: number }): CSSProperties {
  return {
    '--crop-x': `${rect.x * 100}%`,
    '--crop-y': `${rect.y * 100}%`,
    '--crop-w': `${rect.w * 100}%`,
    '--crop-h': `${rect.h * 100}%`,
  } as CSSProperties
}
