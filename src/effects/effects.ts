/*
 * The effects over a finished page, in the one order they are applied: the ripple bends the picture, the lens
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
}

export const EFFECTS = {
  ripple: [
    { id: 'amount', min: 0, max: 200, step: 1, value: 24, unit: 'px' },
    { id: 'length', min: 40, max: 2000, step: 10, value: 480, unit: 'px' },
    { id: 'angle', min: -180, max: 180, step: 1, value: 90, unit: '°' },
    // Whole waves over one loop, so that the loop closes.
    { id: 'waves', min: 0, max: 6, step: 1, value: 1 },
  ],
  chromatic: [
    { id: 'amount', min: 0, max: 80, step: 1, value: 10, unit: 'px' },
    { id: 'angle', min: -180, max: 180, step: 1, value: 0, unit: '°' },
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
export const effectsMove = (effects: EffectValues) => (!!effects.ripple?.amount && effects.ripple.waves > 0) || !!effects.grain?.amount

/** What the shader is given: everything in canvas px and turns, an effect that is off as zeros. */
export function effectUniforms(effects: EffectValues, page: { width: number; height: number; background: string }, t: number, frame: number): Record<string, number[]> {
  const { ripple, chromatic, halftone, grain } = effects
  const turn = (degrees = 0) => (degrees * Math.PI) / 180
  return {
    uPage: [page.width, page.height],
    uGround: [1, 3, 5].map((at) => parseInt(page.background.slice(at, at + 2), 16) / 255),
    uRipple: ripple ? [ripple.amount, ripple.length, turn(ripple.angle), Math.round(ripple.waves) * t] : [0, 1, 0, 0],
    uChromatic: chromatic ? [chromatic.amount, turn(chromatic.angle)] : [0, 0],
    uHalftone: halftone ? [halftone.amount, halftone.cell, turn(halftone.angle)] : [0, 1, 0],
    uGrain: grain ? [grain.amount, grain.size, frame] : [0, 1, 0],
  }
}
