import { useEffect, useMemo, useRef, useState } from 'react'
import { changingPictures, elementRequest, elementSvg, frameOf, inkBounds, pictureOf, type Frame, type Picture } from '../page/render'
import type { ResolvedElement, ResolvedPage } from '../page/types'
import { outputKey, renderOutput } from '../render/outputs'
import { isAbort } from '../render/pool'
import { getToolImageInfo } from '../tools/image/store'
import { MAX_TIMELINE_FRAMES } from '../tools/timeline'
import type { ToolInputValues } from '../tools/types'
import type { Pixels } from './generate'
import { drawSheet, sheetGraphics } from './sheetPictures'

type Graphic = Extract<ResolvedElement, { kind: 'graphic' }>

/** A picture with its ink measured, and the address the canvas shows it from. */
export interface ShownPicture extends Picture {
  key: string
  href: string
}

/** The input values a picture element is drawn with. `lost` = it names a photo this browser does not hold; the sample stands in. */
export function elementInputs({ config }: Graphic): { inputs: ToolInputValues; lost: boolean } {
  const inputs: ToolInputValues = { ...config.texts }
  let lost = false
  for (const input of config.tool.inputs) {
    if (input.kind !== 'image') continue
    const ref = config.images[input.id]
    const key = 'sample' in ref ? `sample:${ref.sample}` : 'upload' in ref && getToolImageInfo(ref.upload) ? ref.upload : undefined
    if (!key) lost = true
    inputs[input.id] = key ?? input.defaultValue
  }
  return { inputs, lost }
}

const svgUrl = (svg: string) => URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))

/** A picture's pixels at its own size, RGBA. */
export async function picturePixels({ svg, width, height, background }: Omit<Picture, 'ink'>): Promise<Pixels | undefined> {
  const url = svgUrl(svg)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) return undefined
    context.drawImage(image, 0, 0, width, height)
    return { data: context.getImageData(0, 0, width, height).data, width, height, background }
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** The address the canvas shows an element's picture from. */
const shownFrom = (id: string, { svg, width, height, background }: Frame) => svgUrl(elementSvg({ svg, width, height }, id, background).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" '))

/** The drawings of the pictures that change inside, for a loop position: what an export draws a frame with. */
export async function framesAt(page: ResolvedPage, t: number, signal?: AbortSignal): Promise<Record<string, Frame>> {
  const frames = changingPictures(page).map(async (element) => {
    const request = elementRequest(page, element, elementInputs(element).inputs, t)
    return [element.id, frameOf(await renderOutput(element.config.tool.id, request, { lane: 1, signal }), request)] as const
  })
  return Object.fromEntries(await Promise.all(frames))
}

export interface ShownFrame extends Frame {
  href: string
}

/**
 * The pictures that change inside, as they are at a loop position. While the next drawing is on its way the last one
 * stays up, and one that comes after a later one is passed over: a slow tool plays at the pace its worker keeps.
 */
export function useFramePictures(page: ResolvedPage | undefined, t: number): Record<string, ShownFrame> {
  const kept = useRef(new Map<string, ShownFrame>())
  const asked = useRef(0)
  const [shown, setShown] = useState<Record<string, { frame: ShownFrame; order: number }>>({})
  const wanted = useMemo(() => {
    if (!page) return []
    return changingPictures(page).map((element) => {
      const { id, config } = element
      const request = elementRequest(page, element, elementInputs(element).inputs, t)
      return { id, tool: config.tool.id, request, key: outputKey(config.tool.id, request) }
    })
  }, [page, t])

  useEffect(() => {
    const order = ++asked.current
    const controller = new AbortController()
    for (const { id, tool, request, key } of wanted) {
      const place = `${id} ${key}`
      const show = (frame: ShownFrame) => setShown((current) => ((current[id]?.order ?? 0) > order ? current : { ...current, [id]: { frame, order } }))
      const before = kept.current.get(place)
      if (before) {
        show(before)
        continue
      }
      renderOutput(tool, request, { lane: 0, signal: controller.signal, key }).then(
        async (output) => {
          const drawn = frameOf(output, request)
          const frame = kept.current.get(place) ?? { ...drawn, href: shownFrom(id, drawn) }
          kept.current.set(place, frame)
          for (const [old, { href }] of kept.current) {
            if (kept.current.size <= MAX_TIMELINE_FRAMES) break
            kept.current.delete(old)
            URL.revokeObjectURL(href)
          }
          // Decoded first, so the canvas never shows a gap between two drawings.
          const image = new Image()
          image.src = frame.href
          await image.decode()
          show(frame)
        },
      ).catch(() => {
        // Overtaken, or the tool cannot draw it: the still picture says so.
      })
    }
    return () => controller.abort()
  }, [wanted])

  useEffect(() => {
    const drawings = kept.current
    return () => {
      for (const { href } of drawings.values()) URL.revokeObjectURL(href)
      drawings.clear()
    }
  }, [])

  return useMemo(() => Object.fromEntries(wanted.flatMap(({ id }) => (shown[id] ? [[id, shown[id].frame]] : []))), [wanted, shown])
}

/** What a tool draws for an element, with its ink measured. */
export async function drawGraphic(element: Graphic, request: ReturnType<typeof elementRequest>, key: string, signal?: AbortSignal): Promise<Picture> {
  const output = await renderOutput(element.config.tool.id, request, { lane: 1, signal, key })
  const picture = pictureOf(output, request)
  const { width, height, background } = picture
  if (!picture.exact) {
    const pixels = await picturePixels(picture)
    picture.ink = (pixels && inkBounds(pixels.data, width, height, background)) ?? picture.ink
  }
  return picture
}

interface Wanted {
  id: string
  key: string
  /** It names a photo this browser does not hold. */
  lost: boolean
  draw: (signal: AbortSignal) => Promise<ShownPicture>
  /** A change waits for the drawing before it instead of ending it. */
  steady?: boolean
}

/** The drawing of an element's picture that was asked for last. */
interface Run {
  key: string
  controller: AbortController
  busy?: boolean
  next?: Wanted
}

/** What an element's picture is drawn from; undefined for text and shapes, which are no pictures. */
function wantedOf(page: ResolvedPage, element: ResolvedElement): Wanted | undefined {
  const { id } = element
  if (element.kind === 'graphic') {
    const { inputs, lost } = elementInputs(element)
    const request = elementRequest(page, element, inputs)
    const key = outputKey(element.config.tool.id, request)
    return {
      id,
      key,
      lost,
      draw: async (signal) => {
        const picture = await drawGraphic(element, request, key, signal)
        return { ...picture, key, href: shownFrom(id, picture) }
      },
    }
  }
  if (element.kind !== 'sheet') return undefined
  const { sheet, flip } = element
  const graphics = sheetGraphics(sheet)
  const ground = page.palette.roles.background
  // A tool is a constant, and its element's request says all that is set on it.
  const key = JSON.stringify([flip, ground, graphics.map((item) => item.key), sheet], (name, value) => (name === 'config' || name === 'issues' ? undefined : value))
  const draw = async (signal: AbortSignal) => {
    const picture = await drawSheet(sheet, flip, ground, 1, signal)
    // Decoded first: until then the canvas would show the sheet of before where this one lies.
    const image = new Image()
    image.src = picture.href
    await image.decode()
    return { ...picture, key }
  }
  return { id, key, lost: graphics.some((item) => item.lost), steady: true, draw }
}

/**
 * The page's pictures by element id, drawn in the render workers and measured here. Moving a frame draws
 * nothing again; while a changed picture is on its way the last one stays up.
 */
export function usePagePictures(page: ResolvedPage | undefined, ready: boolean) {
  const [pictures, setPictures] = useState<Record<string, ShownPicture>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const asked = useRef(new Map<string, Run>())
  /** What each picture in `pictures` was drawn from: coming back out of a sheet draws only what changed. */
  const held = useRef(new Map<string, string>())
  const wanted = useMemo(() => {
    if (!page || !ready) return []
    return page.elements.flatMap((element) => {
      const item = page.overrides[element.id]?.hidden ? undefined : wantedOf(page, element)
      return item ? [item] : []
    })
  }, [page, ready])

  useEffect(() => {
    const running = asked.current
    for (const [id, { controller }] of running) {
      if (wanted.some((item) => item.id === id)) continue
      controller.abort()
      running.delete(id)
    }
    const start = ({ id, key, draw }: Wanted) => {
      const run: Run = { key, controller: new AbortController() }
      running.set(id, run)
      if (held.current.get(id) === key) return
      run.busy = true
      const done = () => {
        run.busy = false
        if (run.next) start(run.next)
      }
      draw(run.controller.signal).then(
        (picture) => {
          if (running.get(id) !== run) {
            URL.revokeObjectURL(picture.href)
            return
          }
          setErrors((current) => (id in current ? Object.fromEntries(Object.entries(current).filter(([other]) => other !== id)) : current))
          held.current.set(id, key)
          setPictures((current) => {
            const old = current[id]
            // The old address is still on screen until the next paint.
            if (old) setTimeout(() => URL.revokeObjectURL(old.href), 1000)
            return { ...current, [id]: picture }
          })
          done()
        },
        (error: unknown) => {
          if (isAbort(error) || running.get(id) !== run) return
          if (run.next) return done()
          running.delete(id)
          held.current.delete(id)
          setErrors((current) => ({ ...current, [id]: error instanceof Error ? error.message : String(error) }))
        },
      )
    }
    for (const item of wanted) {
      const run = running.get(item.id)
      if (run?.key === item.key) {
        run.next = undefined
        continue
      }
      // A hand that folds a sheet sees it move: what is being drawn is finished and shown, then only the newest is drawn.
      if (run?.busy && item.steady) {
        run.next = item
        continue
      }
      run?.controller.abort()
      start(item)
    }
  }, [wanted])

  useEffect(() => {
    const running = asked.current
    return () => {
      for (const { controller } of running.values()) controller.abort()
      running.clear()
    }
  }, [])

  return {
    pictures,
    errors,
    /** Elements whose photo is not in this browser. */
    lost: wanted.filter((item) => item.lost).map(({ id }) => id),
    /** Every picture on the page is the one its settings ask for. */
    settled: ready && wanted.every(({ id, key }) => pictures[id]?.key === key),
  }
}
