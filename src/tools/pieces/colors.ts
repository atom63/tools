import type { ToolRunRequest } from '../types'
import { mix } from '../sign-wall/colours'
import { contrast } from './draw'

/** How far two colours are from each other in red, green and blue together, 0 to 442. */
const far = (a: string, b: string) => Math.hypot(...[1, 3, 5].map((at) => parseInt(a.slice(at, at + 2), 16) - parseInt(b.slice(at, at + 2), 16)))

/**
 * Four colours that can be told apart: the palette's own as far as it has them, then mixes of them. None is close
 * to another, whichever two meet.
 */
export function fourColors({ background, ink, accent, secondary }: ToolRunRequest['palette']): string[] {
  const colors = [background, ink]
  const mixes = [mix(background, ink, 0.5), mix(background, '#000000', 0.45), mix(background, '#ffffff', 0.55), mix(ink, '#000000', 0.45), mix(ink, '#ffffff', 0.55)]
  // Two colours of one lightness still part where their hues are far from each other.
  const told = (a: string, b: string, apart: number) => contrast(a, b) > apart || (contrast(a, b) > 1.2 && far(a, b) > 110)
  for (const apart of [1.35, 1.12]) {
    for (const color of [accent, secondary, ...mixes]) {
      if (color && colors.length < 4 && colors.every((own) => told(own, color, apart))) colors.push(color)
    }
  }
  return colors
}
