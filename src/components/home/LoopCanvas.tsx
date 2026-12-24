import { useEffect, useRef } from 'react'
import { FPS, type Frames } from './loop'

interface LoopCanvasProps extends Frames {
  /** How many frames the loop has once they are all in. */
  total: number
  moving: boolean
  /** The frame it starts from. */
  from?: number
}

/** Plays rendered frames. While they are still coming each shows as it lands; at rest the first one shows, on ground of its own colour. */
export function LoopCanvas({ frames, width, height, total, moving, from = 0 }: LoopCanvasProps) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context || !frames.length) return
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
      context.drawImage(frames[0], 0, 0)
      // A picture that does not fill the tile goes on in the colour of its corner.
      const [red, green, blue] = context.getImageData(0, 0, 1, 1).data
      canvas.style.setProperty('--loop-ground', `rgb(${red} ${green} ${blue})`)
    }
    const complete = frames.length === total
    let index = !moving ? 0 : complete ? from : frames.length - 1
    context.drawImage(frames[index], 0, 0)
    if (!moving || !complete) return
    const timer = window.setInterval(() => {
      index = (index + 1) % total
      context.drawImage(frames[index], 0, 0)
    }, 1000 / FPS)
    return () => window.clearInterval(timer)
  }, [frames, width, height, total, moving, from])
  return <canvas ref={ref} className="loop-canvas" aria-hidden />
}
