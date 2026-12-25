/**
 * UI demo videos (`npm run demo:record`), recorded with evertake. The SOP is the package's
 * SOP.md; this project's scenes and helpers are in scripts/demo/scenes.ts, its notes in docs/DEMO_VIDEOS.md.
 */
import { defineConfig } from 'evertake'
import { createServer } from 'vite'
import { scenes } from './scripts/demo/scenes'
import { MOTION } from './src/motion/tokens'

/** Scenes recorded in the `x` style: one per tool (not the camera, index or reel-intro scenes). */
const X_SCENES = new Set(['glyph-fill', 'subject-mask', 'image-stretch', 'photo-glyph', 'slice-shift', 'contour', 'sign-wall', 'region-pattern', 'fold', 'make-radio', 'make-lines', 'make-index', 'tool-foil', 'tool-card', 'tool-photo', 'zero-landing', 'zero-answer', 'zero-metres', 'zero-mouth', 'zero-stairs'])

export default defineConfig({
  // The `x` style replays each tool scene's default script on a 16:9 page.
  scenes: scenes.map((scene) => (X_SCENES.has(scene.id) ? { ...scene, styles: { ...scene.styles, x: scene.styles?.x ?? scene.run } } : scene)),
  async server() {
    const vite = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' })
    await vite.listen()
    const url = vite.resolvedUrls?.local[0]
    if (!url) throw new Error('could not start the dev server')
    return { url, close: () => vite.close() }
  },
  // The studio's own motion token: the videos' camera and cursor move on the studio's curve and length.
  motion: MOTION.camera,
  // Scenes wait on the page in real time (a worker's render, the paper's frames), which the default stepped clock holds still.
  clock: 'slowmo',
  // The Atom63 look: the page edge to edge, the brand-blue cursor and the name tag (evertake frames the page and
  // draws a neutral cursor by default).
  frame: 'none',
  cursorColor: '#2C7FFF',
  cursorLabel: 'YZ',
  // English UI; open the page with `?lang=zh` in a scene to record the Chinese one.
  context: { colorScheme: 'dark', locale: 'en-US' },
  styles: {
    // For posting on X: 16:9, 1920 x 1080 H.264 (yuv420p, no audio), the shape X plays full width in the feed.
    x: { viewport: { width: 1600, height: 900 }, width: 1920, file: (id) => `${id}.x.mp4` },
  },
  sceneFiles: ['scripts/demo/scenes.ts'],
})
