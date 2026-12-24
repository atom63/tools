/**
 * The camera: which part of a finished picture a loop video shows. A camera is "zoom|cx|cy"
 * (zoom 1..4, centre in fractions of the canvas); the empty string is the whole picture.
 *
 * The camera frames the tool's output, it does not change what the tool draws: a camera move
 * over a still renders the tool once, and every tool gets push-ins, pull-outs and pans for free.
 * Tools fit their subject to the canvas, so moving the crop of the photo they read would not
 * read as a camera move; moving the frame over their output does.
 */

export interface CameraFrame {
  /** 1 = the whole canvas; 2 = half its width and height. */
  zoom: number
  /** Centre of the view, in fractions of the canvas. */
  cx: number
  cy: number
}

export interface CameraRect {
  x: number
  y: number
  w: number
  h: number
}

export const MAX_CAMERA_ZOOM = 4
export const WIDE_CAMERA: CameraFrame = { zoom: 1, cx: 0.5, cy: 0.5 }

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function round4(value: number) {
  return Math.round(value * 10_000) / 10_000
}

export function isWide(frame: CameraFrame) {
  return frame.zoom <= 1.0001
}

export function parseCamera(raw: string | number | boolean | undefined): CameraFrame {
  if (typeof raw !== 'string' || !raw) return WIDE_CAMERA
  const [zoom, cx, cy] = raw.split('|').map(Number)
  if (![zoom, cx, cy].every(Number.isFinite)) return WIDE_CAMERA
  return settle({ zoom, cx, cy })
}

/**
 * Keeps a frame inside the canvas: zoom in range and the centre where the view really is, so
 * a camera parked against an edge starts moving the moment its key says so.
 */
export function settle(frame: CameraFrame): CameraFrame {
  const zoom = clamp(frame.zoom, 1, MAX_CAMERA_ZOOM)
  const half = 0.5 / zoom
  return { zoom, cx: clamp(frame.cx, half, 1 - half), cy: clamp(frame.cy, half, 1 - half) }
}

/** Always names all three numbers, so a key reads the same whatever it holds. */
export function formatCamera(frame: CameraFrame) {
  const settled = settle(frame)
  return [round4(settled.zoom), round4(settled.cx), round4(settled.cy)].join('|')
}

/** The view rect in canvas fractions. */
export function cameraRect(frame: CameraFrame): CameraRect {
  const settled = settle(frame)
  const w = 1 / settled.zoom
  return { x: settled.cx - w / 2, y: settled.cy - w / 2, w, h: w }
}

/**
 * Camera between two keys at eased progress u. Zoom and pan are one motion: the view scales about the single
 * point the two keys share on screen (their homothety centre), with the zoom travelling geometrically (so a
 * push-in covers the same share of the picture every frame). Every point of the picture, the subject included,
 * moves in step with the zoom; with a straight-line centre and a geometric zoom the subject trailed the zoom.
 * Equal zooms are a straight pan. Both ends are inside the canvas, and so is every frame between.
 * The demo recorder uses this same function, so the studio's camera and the videos' camera match.
 */
export function cameraBetween(a: CameraFrame, b: CameraFrame, u: number): CameraFrame {
  if (u <= 0) return settle(a)
  if (u >= 1) return settle(b)
  const from = settle(a)
  const to = settle(b)
  const ratio = to.zoom / from.zoom
  if (Math.abs(Math.log(ratio)) < 1e-4) {
    // Nearly equal zooms: a straight pan. Settled, because a centre between two keys of slightly different
    // zooms can sit a hair outside what the interpolated zoom allows.
    return settle({ zoom: from.zoom * ratio ** u, cx: from.cx + (to.cx - from.cx) * u, cy: from.cy + (to.cy - from.cy) * u })
  }
  const zoom = from.zoom * ratio ** u
  // View sizes are 1/zoom; the fixed point P solves (P - c0) * z0 = (P - c1) * z1.
  const pivot = (c0: number, c1: number) => (c1 * to.zoom - c0 * from.zoom) / (to.zoom - from.zoom)
  const px = pivot(from.cx, to.cx)
  const py = pivot(from.cy, to.cy)
  const k = from.zoom / zoom
  return { zoom, cx: px + (from.cx - px) * k, cy: py + (from.cy - py) * k }
}

function formatNumber(value: number) {
  return String(Math.round(value * 1000) / 1000)
}

/**
 * Frames a tool's SVG with the camera: the picture is nested, untouched, in an outer SVG of the
 * same size whose viewBox is the view. Nesting (rather than rewriting the root viewBox) keeps
 * the picture's own viewport, so its `width="100%"` backgrounds still fill the frame. The picture
 * stays vector, so a push-in is as sharp as the still, and the frame size never changes.
 */
export function applyCamera(svg: string, camera: string | undefined) {
  const frame = parseCamera(camera)
  if (isWide(frame)) return svg
  const open = svg.indexOf('<svg')
  const end = open < 0 ? -1 : svg.indexOf('>', open)
  if (end < 0) return svg
  const tag = svg.slice(open, end)
  const box = /\sviewBox="\s*([-\d.e]+)[\s,]+([-\d.e]+)[\s,]+([-\d.e]+)[\s,]+([-\d.e]+)\s*"/.exec(tag)
  const width = Number(/\swidth="([\d.]+)"/.exec(tag)?.[1] ?? box?.[3])
  const height = Number(/\sheight="([\d.]+)"/.exec(tag)?.[1] ?? box?.[4])
  if (!(width > 0) || !(height > 0)) return svg
  const rect = cameraRect(frame)
  const view = [rect.x * width, rect.y * height, rect.w * width, rect.h * height].map(formatNumber).join(' ')
  return `${svg.slice(0, open)}<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${view}">${svg.slice(open)}</svg>`
}
