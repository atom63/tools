import { svgDataUrl } from '../engine/render'

/** An SVG drawn into a canvas of this size. */
export async function rasterise(svg: string, width: number, height: number) {
  const image = new Image()
  image.decoding = 'async'
  image.src = svgDataUrl(svg)
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  canvas.getContext('2d')?.drawImage(image, 0, 0, width, height)
  return canvas
}
