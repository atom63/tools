import { applyEffects } from '../effects/browser'
import type { EffectPass } from '../effects/shader'
import { drawSvg } from '../engine/drawSvg'
import { ArrayBufferTarget as Mp4Target, Muxer as Mp4Muxer } from 'mp4-muxer'
import { ArrayBufferTarget as WebmTarget, Muxer as WebmMuxer } from 'webm-muxer'

export interface LoopEncodeOptions {
  width: number
  height: number
  fps: number
  frameCount: number
  /** Returns the SVG for frame i. */
  /** SVG of frame `index`; may come from a render worker. */
  frame: (index: number) => string | Promise<string>
  /** Drawn over frame `index`. */
  effects?: (index: number) => EffectPass | undefined
  /** The other side of a page that folds, as it is in every frame. */
  back?: HTMLCanvasElement
  onProgress?: (done: number, total: number) => void
  signal?: AbortSignal
}

export interface EncodedVideo {
  blob: Blob
  extension: 'mp4' | 'webm'
  codec: string
}

interface CodecChoice {
  container: 'mp4' | 'webm'
  codec: string
  muxerCodec: 'avc' | 'V_VP9' | 'V_VP8'
}

const CANDIDATES: CodecChoice[] = [
  { container: 'mp4', codec: 'avc1.640028', muxerCodec: 'avc' },
  { container: 'mp4', codec: 'avc1.42E028', muxerCodec: 'avc' },
  { container: 'webm', codec: 'vp09.00.40.08', muxerCodec: 'V_VP9' },
  { container: 'webm', codec: 'vp8', muxerCodec: 'V_VP8' },
]

export function videoExportSupported() {
  return typeof window !== 'undefined' && 'VideoEncoder' in window && 'VideoFrame' in window
}

async function pickCodec(width: number, height: number, fps: number, bitrate: number) {
  for (const candidate of CANDIDATES) {
    const config: VideoEncoderConfig = { codec: candidate.codec, width, height, bitrate, framerate: fps }
    if (candidate.muxerCodec === 'avc') config.avc = { format: 'avc' }
    try {
      const support = await VideoEncoder.isConfigSupported(config)
      if (support.supported) return { candidate, config }
    } catch {
      // Try the next codec.
    }
  }
  throw new Error('This browser cannot encode video (no H.264, VP9 or VP8 encoder).')
}

/**
 * Renders every frame of a loop through the tool's own SVG, rasterises it, and encodes it
 * with WebCodecs: H.264 in MP4 where the browser has an encoder, otherwise VP9/VP8 in WebM.
 * Frames are encoded at exact timestamps, so the file plays back at the requested fps
 * however long each frame took to render.
 */
export async function encodeLoop(options: LoopEncodeOptions): Promise<EncodedVideo> {
  const { width, height, fps, frameCount } = options
  const bitrate = Math.round(width * height * fps * 0.22)
  const { candidate, config } = await pickCodec(width, height, fps, bitrate)

  const mp4 = candidate.container === 'mp4' ? new Mp4Muxer({ target: new Mp4Target(), video: { codec: 'avc', width, height, frameRate: fps }, fastStart: 'in-memory' }) : undefined
  const webm = candidate.container === 'webm' ? new WebmMuxer({ target: new WebmTarget(), video: { codec: candidate.muxerCodec as 'V_VP9' | 'V_VP8', width, height, frameRate: fps } }) : undefined

  let failure: unknown
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      if (mp4) mp4.addVideoChunk(chunk, meta)
      else webm?.addVideoChunk(chunk, meta)
    },
    error: (error) => {
      failure = error
    },
  })
  encoder.configure(config)

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) throw new Error('Canvas is unavailable')

  const frameDuration = 1_000_000 / fps
  try {
    for (let index = 0; index < frameCount; index += 1) {
      if (options.signal?.aborted) throw new DOMException('Export cancelled', 'AbortError')
      if (failure) throw failure
      await drawSvg(ctx, await options.frame(index), width, height)
      const effects = options.effects?.(index)
      if (effects) await applyEffects(canvas, effects, options.back)
      const frame = new VideoFrame(canvas, { timestamp: Math.round(index * frameDuration), duration: Math.round(frameDuration) })
      encoder.encode(frame, { keyFrame: index % (fps * 2) === 0 })
      frame.close()
      // Keep the encoder queue short so memory stays flat on long loops.
      while (encoder.encodeQueueSize > 4) await new Promise((resolve) => setTimeout(resolve, 4))
      options.onProgress?.(index + 1, frameCount)
      // Yield so the progress label can paint.
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    await encoder.flush()
    if (failure) throw failure
  } finally {
    if (encoder.state !== 'closed') encoder.close()
  }

  if (mp4) {
    mp4.finalize()
    return { blob: new Blob([mp4.target.buffer], { type: 'video/mp4' }), extension: 'mp4', codec: candidate.codec }
  }
  webm!.finalize()
  return { blob: new Blob([webm!.target.buffer], { type: 'video/webm' }), extension: 'webm', codec: candidate.codec }
}
