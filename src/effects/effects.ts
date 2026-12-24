import { bulgeUniforms, stirredAt, type BulgeValues } from './bulge'

/*
 * The effects over a finished page, in the one order they are applied: the page swells, the ripple bends the picture, the lens
 * splits its colours, the screen prints it in dots and the grain lies on top. All lengths are canvas px, so a
 * preview, a still at any scale and a video look the same.
 */

export interface EffectParameter {
  id: string
  min: number
  max: number
  step: number
  /** What it starts at when the effect is switched on. */
  value: number
  unit?: 'px' | '°' | '%'
  /** It counts something. */
  whole?: true
}

export const EFFECTS = {
  bulge: [
    { id: 'amount', min: 0, max: 1, step: 0.01, value: 0.6, unit: '%' },
    { id: 'radius', min: 100, max: 2400, step: 10, value: 800, unit: 'px' },
    { id: 'x', min: 0, max: 1, step: 0.01, value: 0.5, unit: '%' },
    { id: 'y', min: 0, max: 1, step: 0.01, value: 0.5, unit: '%' },
    { id: 'shake', min: 0, max: 1, step: 0.01, value: 0.5, unit: '%' },
    { id: 'shakes', min: 1, max: 6, step: 1, value: 3, whole: true },
    { id: 'breath', min: 0, max: 1, step: 0.01, value: 0.5, unit: '%' },
  ],
  ripple: [
    { id: 'amount', min: 0, max: 200, step: 1, value: 24, unit: 'px' },
    { id: 'length', min: 40, max: 2000, step: 10, value: 480, unit: 'px' },
    { id: 'angle', min: -180, max: 180, step: 1, value: 90, unit: '°' },
    // Whole waves over one loop, so that the loop closes.
    { id: 'waves', min: 0, max: 6, step: 1, value: 1, whole: true },
  ],
  chromatic: [
    { id: 'amount', min: 0, max: 80, step: 1, value: 10, unit: 'px' },
    { id: 'angle', min: -180, max: 180, step: 1, value: 0, unit: '°' },
    // How much of the split is there only while the bulge moves.
    { id: 'follow', min: 0, max: 1, step: 0.01, value: 0, unit: '%' },
  ],
  halftone: [
    { id: 'amount', min: 0, max: 1, step: 0.01, value: 1, unit: '%' },
    { id: 'cell', min: 4, max: 80, step: 1, value: 10, unit: 'px' },
    { id: 'angle', min: -90, max: 90, step: 1, value: 45, unit: '°' },
  ],
  grain: [
    { id: 'amount', min: 0, max: 1, step: 0.01, value: 0.25, unit: '%' },
    { id: 'size', min: 1, max: 12, step: 0.5, value: 2.5, unit: 'px' },
  ],
} as const satisfies Record<string, readonly EffectParameter[]>

export type EffectId = keyof typeof EFFECTS
export const EFFECT_IDS = Object.keys(EFFECTS) as EffectId[]
/** The effects that are on, each with all its numbers. */
export type EffectValues = Partial<Record<EffectId, Record<string, number>>>

export const effectDefaults = (id: EffectId): Record<string, number> => Object.fromEntries(EFFECTS[id].map((parameter) => [parameter.id, parameter.value]))

/** Whether an effect that is on does anything. */
export const effectsShow = (effects: EffectValues) => EFFECT_IDS.some((id) => !!effects[id]?.amount)

/** Whether the effects change over a loop by themselves, without a track. */
export const effectsMove = (effects: EffectValues) => (!!effects.ripple?.amount && effects.ripple.waves > 0) || !!effects.grain?.amount || (!!effects.bulge?.amount && (effects.bulge.shake > 0 || effects.bulge.breath > 0))

/** What the shader is given: everything in canvas px and turns, an effect that is off as zeros. */
export function effectUniforms(effects: EffectValues, page: { width: number; height: number; background: string }, { t, frame, seconds }: { t: number; frame: number; seconds: number }): Record<string, number[]> {
  const { bulge, ripple, chromatic, halftone, grain } = effects
  const turn = (degrees = 0) => (degrees * Math.PI) / 180
  const swell = bulge as BulgeValues | undefined
  const stirred = stirredAt(swell, seconds, t)
  // Without a movement there is nothing to follow, and the split stays as it is.
  const share = stirred === undefined || !chromatic ? 1 : 1 - chromatic.follow * (1 - stirred)
  return {
    ...bulgeUniforms(swell, page, seconds, t),
    uPage: [page.width, page.height],
    uGround: [1, 3, 5].map((at) => parseInt(page.background.slice(at, at + 2), 16) / 255),
    uRipple: ripple ? [ripple.amount, ripple.length, turn(ripple.angle), Math.round(ripple.waves) * t] : [0, 1, 0, 0],
    uChromatic: chromatic ? [chromatic.amount * share, turn(chromatic.angle)] : [0, 0],
    uHalftone: halftone ? [halftone.amount, halftone.cell, turn(halftone.angle)] : [0, 1, 0],
    uGrain: grain ? [grain.amount, grain.size, frame] : [0, 1, 0],
  }
}
