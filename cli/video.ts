import { spawn } from 'node:child_process'
import { frameCount, frameTime, videoSize, type Timeline } from '../src/tools/timeline'
import type { ToolInputValues } from '../src/tools/types'
import type { ResolvedConfig } from '../src/config/types'
import type { RenderSession } from './browser'
import { renderSvg, toolSize } from './load'
import { separatedPngs, separationOptions } from './separate'

/** Encodes every frame of a loop with ffmpeg as H.264 MP4; `frame` gives the PNG at a loop position. */
export async function encodeTimeline(timeline: Timeline, frame: (t: number) => Promise<Uint8Array>, outPath: string, moves = timeline.tracks.some((track) => !track.muted)): Promise<void> {
  if (!moves) throw new Error('timeline: no tracks to animate; add one in the configuration or the studio')
  const ffmpeg = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(timeline.fps), '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outPath], { stdio: ['pipe', 'ignore', 'pipe'] })
  let stderr = ''
  ffmpeg.stderr.on('data', (chunk) => (stderr += chunk))
  let failed = false
  const done = new Promise<void>((resolve, reject) => {
    ffmpeg.on('error', (error: NodeJS.ErrnoException) => {
      failed = true
      reject(error.code === 'ENOENT' ? new Error('ffmpeg not found; install it (brew install ffmpeg) to render MP4') : error)
    })
    ffmpeg.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg failed: ${stderr.trim()}`))))
  })
  // Awaited after the frames; until then a failure must not surface as an unhandled rejection.
  done.catch(() => undefined)
  ffmpeg.stdin.on('error', () => undefined)
  try {
    for (let index = 0; index < frameCount(timeline) && !failed; index += 1) {
      const png = await frame(frameTime(timeline, index))
      if (failed) break
      // If ffmpeg exits mid-way there is no drain; `done` settles instead.
      if (!ffmpeg.stdin.write(png)) await Promise.race([new Promise((resolve) => ffmpeg.stdin.once('drain', resolve)), done.catch(() => undefined)])
    }
  } finally {
    ffmpeg.stdin.end()
  }
  await done
}

/** Renders every frame of a configuration's loop through Chromium. */
export async function renderVideo(resolved: ResolvedConfig, inputs: ToolInputValues, session: RenderSession, outPath: string): Promise<void> {
  const size = toolSize(resolved)
  const { width, height } = videoSize(size.width, size.height)
  const separated = resolved.output.separation !== null
  await encodeTimeline(
    resolved.timeline,
    async (t) => {
      const svg = await renderSvg(resolved, inputs, t)
      const separation = separated && separationOptions(resolved, width / size.width, t)
      return separation ? (await separatedPngs(svg, width, height, separation, session, false)).preview : session.rasterize(svg, width, height)
    },
    outPath,
  )
}
