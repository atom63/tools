import type { ImageRef } from '../config/types'
import type { ParameterValue } from '../engine/parameterSchema'
import { useToolPrepare } from '../hooks/useToolRender'
import { useI18n } from '../i18n/context'
import { innerAt, innerParameters, innerTarget, innerTracks, takeKey } from '../page/motion'
import type { AxisPage, ResolvedElement } from '../page/types'
import { normalizeSeed } from '../tools/seed'
import { findTrack, frameCount, keyAt, snapTime, type KeyState } from '../tools/timeline'
import { GRAIN_PARAMETER, PALETTE_PARAMETER } from '../tools/request'
import type { ToolPalettePreset } from '../tools/types'
import { isGraphic, patchElement, type ElementPatch } from './document'
import { photoKey, photoRef } from './photo'
import { keyInner } from './moves'
import { useFrameWhile, type Playhead } from './playhead'
import type { LayoutEditor } from './useLayoutEditor'

export type Graphic = Extract<ResolvedElement, { kind: 'graphic' }>

/** The palette choice that means the page's. */
const PAGE_PALETTE = '__page'

/**
 * What can be set on a picture: the parameter bar and the full settings change it the same way. Where the timeline
 * has a number, it is shown as it is at the playhead, and a hand on it sets a key there.
 */
export function useGraphic({ page, resolved, edit, preview }: LayoutEditor, element: Graphic, playhead: Playhead) {
  const { id, config, ownPalette } = element
  const { t, tool: localize } = useI18n()
  // Tells this thread about the samples, for the photo picker's thumbnail and crop.
  useToolPrepare(config.tool.id)
  const tool = localize(config.tool)
  const own = page.elements.find((item) => item.id === id)
  const parameters = (own && isGraphic(own) && own.parameters) || {}
  const preset = tool.presets.find((item) => item.id === config.preset)
  const patch = (fields: ElementPatch, touched?: string) => edit((now) => patchElement(now, id, fields), touched && `${id}:${touched}`)
  /** Sets one field of the element's inputs or parameters, keeping the others as they are now. */
  const setIn = (part: 'inputs' | 'parameters', key: string, value: string | ImageRef | ParameterValue) =>
    edit((now) => {
      const element = now.elements.find((item) => item.id === id)
      return element && isGraphic(element) ? patchElement(now, id, { [part]: { ...element[part], [key]: value } }) : now
    }, `${id}:${key}`)
  const { timeline } = resolved!
  const frame = useFrameWhile(playhead, innerTracks(timeline, id).length > 0)
  const now = frame === undefined ? undefined : innerAt(timeline, { id, tool: config.tool }, frame / frameCount(timeline))
  const trackOf = (parameter?: string) => findTrack(timeline, innerTarget({ id, parameter }))
  const moves = (parameter?: string) => {
    const track = trackOf(parameter)
    return !!track && !track.muted
  }
  const seed = now?.seed ?? config.seed
  const valueOf = (key: string) => now?.parameters[key] ?? config.parameters[key]
  const key = (parameter: string | undefined, value: number) => {
    const t = snapTime(timeline, playhead.get() / frameCount(timeline))
    edit((saved) => keyInner(saved, timeline, element, parameter, value, t), `${id}:${parameter ?? 'seed'}:${t}`)
  }
  const setSeed = (next: number) => (moves() ? key(undefined, normalizeSeed(next)) : patch({ seed: normalizeSeed(next) }, 'seed'))
  const inPalette = (value: string) => {
    const kept = Object.entries(parameters).filter(([key]) => key !== PALETTE_PARAMETER)
    if (value !== PAGE_PALETTE) kept.push([PALETTE_PARAMETER, value])
    return (now: AxisPage) => patchElement(now, id, { parameters: kept.length ? Object.fromEntries(kept) : undefined })
  }
  return {
    tool,
    patch,
    setInput: (key: string, value: string) => setIn('inputs', key, value),
    /** The seed and the parameters as they are at the playhead. */
    seed,
    valueOf,
    setSeed,
    setParameter: (parameter: string, value: ParameterValue) => (moves(parameter) ? key(parameter, Number(value)) : setIn('parameters', parameter, value)),
    /** The keyframe buttons, for the seed (no parameter named) and the numbers. */
    keyframes: {
      has: (parameter: string) => innerParameters(config.tool).some((item) => item.id === parameter),
      state: (parameter?: string): KeyState => (!trackOf(parameter) ? 'none' : frame !== undefined && keyAt(timeline, innerTarget({ id, parameter }), frame / frameCount(timeline)) ? 'keyed' : 'animated'),
      onKey: (parameter?: string) => {
        const target = innerTarget({ id, parameter })
        const t = snapTime(timeline, playhead.get() / frameCount(timeline))
        const value = parameter === undefined ? seed : Number(valueOf(parameter) ?? tool.parameters.find((item) => item.id === parameter)?.defaultValue)
        if (!keyAt(timeline, target, t)) return key(parameter, value)
        // Without its last key the number stays where it was seen.
        edit((saved) => takeKey(saved, timeline, target, t, (rest) => patchElement(rest, id, parameter === undefined ? { seed: normalizeSeed(value) } : { parameters: { ...parameters, [parameter]: value } })))
      },
    },
    photo: (input: string) => photoKey(config.images[input]),
    setPhoto: (input: string, key: string) => setIn('inputs', input, photoRef(key)),
    /** The tool's parameters that say something about a picture on a page. */
    parameters: tool.parameters.filter((parameter) => !parameter.id.startsWith('layout.') && parameter.id !== GRAIN_PARAMETER && parameter.id !== PALETTE_PARAMETER && parameter.id !== tool.piece?.cut),
    /** What a parameter is before a hand is on it: the preset's value, else the tool's. */
    home: (key: string): ParameterValue | undefined => preset?.parameters[key],
    /** A parameter has been set by hand. */
    changed: Object.keys(parameters).some((key) => key !== PALETTE_PARAMETER),
    /** Puts the parameters back; a palette of its own stays. */
    reset: () => patch({ parameters: PALETTE_PARAMETER in parameters ? { [PALETTE_PARAMETER]: parameters[PALETTE_PARAMETER] } : undefined }),
    reshuffle: () => setSeed(seed + 1),
    palette: {
      value: ownPalette ? String(config.parameters[PALETTE_PARAMETER]) : PAGE_PALETTE,
      options: [{ ...resolved!.palette, id: PAGE_PALETTE, label: t('page.pagePalette') }, ...tool.palettes] satisfies ToolPalettePreset[],
      set: (value: string) => edit(inPalette(value)),
      /** Shows the picture in a palette without keeping it. */
      preview: (value?: string) => preview(value === undefined ? undefined : inPalette(value)),
    },
  }
}
