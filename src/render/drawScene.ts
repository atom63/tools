import type { CameraRect } from '../tools/camera'
import type { ToolScene } from '../tools/types'

/** Path2D objects per scene, so a redraw after a resize does not parse the outlines again. */
const parsed = new WeakMap<ToolScene, Path2D[]>()
function paths(scene: ToolScene) {
  let list = parsed.get(scene)
  if (!list) {
    list = scene.paths.map((d) => new Path2D(d))
    parsed.set(scene, list)
  }
  return list
}

/**
 * Draws a tool's draw list (see `ToolScene`) at `scale` times its size, resizing the canvas to
 * fit. A canvas fill per glyph costs the main thread a few milliseconds, where the same picture
 * as an SVG image costs it tens of milliseconds to paint. `verify:render-worker` checks that
 * the drawing matches the SVG. `view` is the camera rect in canvas fractions (see `camera.ts`):
 * the canvas shows that part of the picture, as `applyCamera` frames the SVG.
 */
export function drawScene(canvas: HTMLCanvasElement | OffscreenCanvas, scene: ToolScene, scale: number, view?: CameraRect) {
  // Typed by hand: TypeScript resolves getContext on the canvas union by check order, not by overload.
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
  if (!ctx) return
  const width = Math.max(1, Math.round(scene.width * scale))
  const height = Math.max(1, Math.round(scene.height * scale))
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.fillStyle = scene.background
  ctx.fillRect(0, 0, width, height)
  const shapes = paths(scene)
  const k = width / (scene.width * (view?.w ?? 1))
  const ox = -(view?.x ?? 0) * scene.width * k
  const oy = -(view?.y ?? 0) * scene.height * k
  const { glyphs, fills } = scene
  let fill = -1
  for (let i = 0; i < glyphs.length; i += 5) {
    if (glyphs[i + 1] !== fill) {
      fill = glyphs[i + 1]
      ctx.fillStyle = fills[fill]
    }
    const s = glyphs[i + 2] * k
    ctx.setTransform(s, 0, 0, s, ox + glyphs[i + 3] * k, oy + glyphs[i + 4] * k)
    ctx.fill(shapes[glyphs[i]])
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0)
}
