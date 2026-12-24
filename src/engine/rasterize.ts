import { applyEffects } from '../effects/browser'
import type { EffectPass } from '../effects/shader'
import { drawSvg } from './drawSvg'

export async function svgToPngBlob(svg: string, width: number, height: number, effects?: EffectPass, back?: HTMLCanvasElement): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is unavailable')
  await drawSvg(ctx, svg, width, height)
  if (effects) await applyEffects(canvas, effects, back)
  return canvasPng(canvas)
}

export function canvasPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG export failed'))), 'image/png')
  })
}
