import { EASE_OUT, MOTION } from './tokens'

/*
 * The curves a timeline can move along. A curve has a shape, and the shapes that ease have a strength: how hard
 * they brake. Three of them had names before there were strengths, and files keep those: `smooth` is the sine in
 * and out, `in` and `out` are cubic.
 */

export const STRENGTHS = ['sine', 'quad', 'cubic', 'quint', 'expo'] as const
export type Strength = (typeof STRENGTHS)[number]
export const SHAPES = ['smooth', 'out', 'in', 'linear', 'bounce', 'spring', 'step'] as const
export type Shape = (typeof SHAPES)[number]

export type Ease = Shape | `${Exclude<Strength, 'sine'>}-in-out` | `${Exclude<Strength, 'cubic'>}-${'in' | 'out'}`

const SUFFIX = { smooth: 'in-out', in: 'in', out: 'out' } as const
type Eased = keyof typeof SUFFIX
const isEased = (shape: Shape): shape is Eased => shape in SUFFIX
/** The strength that goes by the shape's own name. */
const PLAIN: Record<Eased, Strength> = { smooth: 'sine', in: 'cubic', out: 'cubic' }

/** The curve of a shape at a strength; only the shapes that ease have one. */
export function easeOf(shape: Shape, strength: Strength): Ease {
  return isEased(shape) && strength !== PLAIN[shape] ? (`${strength}-${SUFFIX[shape]}` as Ease) : shape
}

/** What a curve is made of. */
export function curveOf(ease: Ease): { shape: Shape; strength?: Strength } {
  const shape = SHAPES.find((item) => item === ease)
  if (shape) return isEased(shape) ? { shape, strength: PLAIN[shape] } : { shape }
  const strength = STRENGTHS.find((item) => ease.startsWith(`${item}-`))!
  const suffix = ease.slice(strength.length + 1)
  return { shape: suffix === 'in-out' ? 'smooth' : (suffix as 'in' | 'out'), strength }
}

/** Every curve once. */
export const CURVES: Ease[] = SHAPES.flatMap((shape) => (isEased(shape) ? STRENGTHS.map((strength) => easeOf(shape, strength)) : [shape]))

/** Each strength speeding up from rest; easing out is the same curve turned round. */
const FROM_REST: Record<Strength, (x: number) => number> = {
  sine: (x) => 1 - Math.cos((Math.PI * x) / 2),
  quad: (x) => x ** 2,
  cubic: (x) => x ** 3,
  quint: (x) => x ** 5,
  // Brought to exactly 0 and 1 at its ends.
  expo: (x) => (2 ** (10 * x) - 1) / (2 ** 10 - 1),
}

/** Falls, and springs up a quarter, a sixteenth and a sixty-fourth of the way back. */
function bounce(x: number) {
  const [at, floor] = x < 1 / 2.75 ? [0, 0] : x < 2 / 2.75 ? [1.5, 0.75] : x < 2.5 / 2.75 ? [2.25, 0.9375] : [2.625, 0.984375]
  return 7.5625 * (x - at / 2.75) ** 2 + floor
}
const BOUNCE_LANDS = 1 / 2.75

/** Overshoots by a tenth and swings in to rest; its last crossing is its end. */
const spring = (x: number) => 1 - Math.exp(-5 * x) * Math.cos(2.5 * Math.PI * x)
const SPRING_LANDS = 0.2

/** Eased progress at x of the way, 0 to 1; a spring passes 1 on its way. */
export function applyEase(ease: Ease, u: number): number {
  const x = Math.min(1, Math.max(0, u))
  const { shape, strength } = curveOf(ease)
  switch (shape) {
    case 'linear':
      return x
    case 'step':
      return 0
    case 'bounce':
      return x === 1 ? 1 : bounce(x)
    case 'spring':
      return x === 1 ? 1 : spring(x)
    case 'in':
      return FROM_REST[strength!](x)
    case 'out':
      return strength === 'cubic' ? EASE_OUT.at(x) : 1 - FROM_REST[strength!](1 - x)
    case 'smooth':
      if (strength === 'sine') return MOTION.ease.at(x)
      return x < 0.5 ? FROM_REST[strength!](2 * x) / 2 : 1 - FROM_REST[strength!](2 - 2 * x) / 2
  }
}

/** The same curve for what must not swing back, an opacity: from where it first arrives, it stays. */
export function applyFade(ease: Ease, u: number): number {
  if ((ease === 'bounce' && u >= BOUNCE_LANDS) || (ease === 'spring' && u >= SPRING_LANDS)) return 1
  return applyEase(ease, u)
}
