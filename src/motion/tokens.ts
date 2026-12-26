/**
 * Motion tokens. Everything that moves at the same time (a camera's zoom and pan, the cursor travelling with
 * it, a camera track in the timeline) reads its curve and its length from here, so they can never drift apart.
 * Change a value here and every consumer follows: the studio's timeline, the loop export and the demo videos.
 *
 * A curve token carries the same curve in each form its consumers need: a function for TypeScript, an ffmpeg
 * expression for the demo encoder and a CSS timing function. `verify:demo-camera` checks the forms agree.
 */

export interface CurveToken {
  /** Token name. */
  id: string
  /** The curve: progress 0..1 to eased progress 0..1, flat at both ends. */
  at: (t: number) => number
  /** The same curve as an ffmpeg expression of `x` (0..1). */
  expr: (x: string) => string
  /** The closest CSS timing function, for UI that animates with CSS. */
  css: string
}

const clamp01 = (t: number) => Math.min(1, Math.max(0, t))

/** Ease in and out along half a cosine: the studio's "smooth" ease and the camera's curve. */
export const EASE_IN_OUT: CurveToken = {
  id: 'ease-in-out',
  at: (t) => (1 - Math.cos(Math.PI * clamp01(t))) / 2,
  expr: (x) => `(1-cos(PI*${x}))/2`,
  css: 'cubic-bezier(0.37, 0, 0.63, 1)',
}

/** Ease out along a cubic: starts at speed and settles. For UI answering a press or a hover. */
export const EASE_OUT: CurveToken = {
  id: 'ease-out',
  at: (t) => 1 - (1 - clamp01(t)) ** 3,
  expr: (x) => `(1-pow(1-${x},3))`,
  css: 'cubic-bezier(0.33, 1, 0.68, 1)',
}

export const MOTION = {
  /** The curve for anything that eases from one state to another and back. */
  ease: EASE_IN_OUT,
  /** One camera move (zoom and pan together) in the demo videos, and the cursor's moves with it. */
  camera: { ease: EASE_IN_OUT, seconds: 0.8 },
  /** One element's entrance on a page, and how long after the one before it the next starts. */
  enter: { ease: EASE_IN_OUT, seconds: 0.8, stagger: 0.12 },
  /**
   * The studio's own interface: one curve and two lengths for everything that answers the user.
   * `fast` for colour and small marks (hover, a tick growing), `panel` for things that move or
   * open (the tree, the drawer, the current-item marker). What moves together shares one length.
   */
  ui: { ease: EASE_OUT, fast: 0.12, panel: 0.24 },
  /**
   * The agent at work. `sweep` is the one thing that repeats, the light over the line that says what it does,
   * at the conversation and in the list of posters;
   * `board` is that light over the pictures of versions in the making, in place of it;
   * `light` runs once about what it turns to,
   * `words` is how long an answer takes to come in, however long it is, and `stagger` what lies between things of one kind.
   */
  agent: { sweep: 1.8, board: 3.2, light: 0.8, words: 0.6, stagger: 0.06 },
} as const

/** The UI motion tokens as CSS custom properties, set once on the document root. */
export function motionCssVariables(): Record<string, string> {
  return {
    '--motion-ui-ease': MOTION.ui.ease.css,
    '--motion-ui-fast': `${MOTION.ui.fast * 1000}ms`,
    '--motion-ui-panel': `${MOTION.ui.panel * 1000}ms`,
    '--motion-agent-sweep': `${MOTION.agent.sweep * 1000}ms`,
    '--motion-agent-board': `${MOTION.agent.board * 1000}ms`,
    '--motion-agent-light': `${MOTION.agent.light * 1000}ms`,
    '--motion-agent-words': `${MOTION.agent.words * 1000}ms`,
    '--motion-agent-stagger': `${MOTION.agent.stagger * 1000}ms`,
  }
}
