import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { drawScene } from '../render/drawScene'
import { cameraRect, isWide, parseCamera } from '../tools/camera'
import type { ToolScene } from '../tools/types'

/** A number per scene, for tests and tools that want to see that the picture changed. */
const ids = new WeakMap<ToolScene, number>()
let nextId = 1

function sceneId(scene: ToolScene) {
  let id = ids.get(scene)
  if (!id) {
    id = nextId++
    ids.set(scene, id)
  }
  return id
}

interface SceneCanvasProps {
  scene: ToolScene
  /** The camera at the playhead ("zoom|cx|cy"); empty or absent is the whole picture. */
  camera?: string
  label: string
  requestedSeed: number
  seed: number
}

/** The stage picture for outputs that carry a draw list. Sized by the same CSS as the stage image. */
export function SceneCanvas({ scene, camera, label, requestedSeed, seed }: SceneCanvasProps) {
  const ref = useRef<HTMLCanvasElement>(null)
  // The drawing scale follows the shown size; until it is measured, draw at half size.
  const [scale, setScale] = useState(0.5)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      const box = entry.contentRect
      if (box.width <= 0 || box.height <= 0) return
      // object-fit: contain fits the drawing inside the box; draw at that size times the pixel ratio.
      const fit = Math.min(box.width / scene.width, box.height / scene.height) * (window.devicePixelRatio || 1)
      // Steps of 1/16 so that a box a pixel wider or narrower does not redraw.
      setScale(Math.min(1, Math.max(0.0625, Math.ceil(fit * 16) / 16)))
    })
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [scene.width, scene.height])

  useLayoutEffect(() => {
    const frame = parseCamera(camera)
    if (ref.current) drawScene(ref.current, scene, scale, isWide(frame) ? undefined : cameraRect(frame))
  }, [scene, scale, camera])

  return (
    <canvas
      ref={ref}
      width={Math.round(scene.width * scale)}
      height={Math.round(scene.height * scale)}
      role="img"
      aria-label={label}
      data-scene={sceneId(scene)}
      data-requested-seed={requestedSeed}
      data-resolved-seed={seed}
    />
  )
}
