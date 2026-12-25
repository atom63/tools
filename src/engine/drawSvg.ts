import { svgImageUrl } from './svgImage'

/** Draws an SVG over a canvas at `width × height`. */
export async function drawSvg(ctx: CanvasRenderingContext2D, svg: string, width: number, height: number) {
  const url = svgImageUrl(svg)
  try {
    const img = new Image()
    img.decoding = 'async'
    const loaded = new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error('Unable to rasterize SVG'))
    })
    img.src = url
    await loaded
    ctx.drawImage(img, 0, 0, width, height)
  } finally {
    URL.revokeObjectURL(url)
  }
}
