import type { ToolRunRequest } from '../types'

/* What the pieces that lie on a page share: their shadow, their edges and their colours. */

export const fmt = (value: number) => Number(value.toFixed(3)).toString()

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** A shadow that falls to the lower right of the page however the piece is turned; lengths in the px it is used in. */
export function shadow(id: string, turn: number, { by, soft, dark }: { by: number; soft: number; dark: number }): string {
  const angle = ((70 - turn) * Math.PI) / 180
  return `<filter id="${id}" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="${fmt(by * Math.cos(angle))}" dy="${fmt(by * Math.sin(angle))}" stdDeviation="${fmt(soft)}" flood-opacity="${dark}" /></filter>`
}

/** The same shadow without the piece that throws it, for a translucent one. `region` is the filter's, where a share of the piece is too little. */
export function cast(id: string, turn: number, { by, soft, dark }: { by: number; soft: number; dark: number }, region = 'x="-30%" y="-30%" width="160%" height="160%"'): string {
  const angle = ((70 - turn) * Math.PI) / 180
  return `<filter id="${id}" ${region}><feGaussianBlur in="SourceAlpha" stdDeviation="${fmt(soft)}" /><feOffset dx="${fmt(by * Math.cos(angle))}" dy="${fmt(by * Math.sin(angle))}" /><feComponentTransfer><feFuncA type="linear" slope="${dark}" /></feComponentTransfer></filter>`
}

/**
 * Room for the shadows in a masked group: Safari's engine cuts such a group to its shapes, without what their filters
 * add around them.
 */
export const shadowRoom = (all: string) => `<rect ${all} fill="none" />`

/** A piece on its ground, as every tool's picture is written. */
export const pictureSvg = ({ canvas: { width, height }, palette }: Pick<ToolRunRequest, 'canvas' | 'palette'>, name: string, defs: string, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${name}">
<defs>${defs}</defs>
<rect width="100%" height="100%" fill="${palette.background}" />
${body}
</svg>`

export const roundedRect = ({ x, y, w, h }: Box, r: number) => `M${fmt(x + r)} ${fmt(y)}H${fmt(x + w - r)}Q${fmt(x + w)} ${fmt(y)} ${fmt(x + w)} ${fmt(y + r)}V${fmt(y + h - r)}Q${fmt(x + w)} ${fmt(y + h)} ${fmt(x + w - r)} ${fmt(y + h)}H${fmt(x + r)}Q${fmt(x)} ${fmt(y + h)} ${fmt(x)} ${fmt(y + h - r)}V${fmt(y + r)}Q${fmt(x)} ${fmt(y)} ${fmt(x + r)} ${fmt(y)}Z`

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const value = parseInt(hex.slice(at, at + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrast(a: string, b: string) {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (high + 0.05) / (low + 0.05)
}

/** The one of these colours that is easiest to read on `ground`. */
export const readable = (ground: string, colors: string[]) => colors.reduce((best, color) => (contrast(color, ground) > contrast(best, ground) ? color : best))
