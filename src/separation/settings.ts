import { RISO_INKS } from './inks'
import type { PlateRole, SeparationPalette } from './separate'
import type { ConfigIssue } from '../config/types'

/** `'palette'` keeps the role's palette colour; otherwise a `RISO_INKS` id. */
export type InkChoice = 'palette' | string

export interface SeparationSettings {
  inks: Record<PlateRole, InkChoice>
  /** `'palette'` = the palette's background; otherwise `#RRGGBB`. */
  paper: 'palette' | string
  /** Canvas px. */
  misregistration: number
  grain: number
  /** Dot cell in canvas px. */
  halftone: false | { cell: number }
}

export const DEFAULT_SEPARATION: SeparationSettings = {
  inks: { ink: 'palette', accent: 'palette', secondary: 'palette' },
  paper: 'palette',
  misregistration: 2,
  grain: 0.2,
  halftone: false,
}

export const DEFAULT_CELL = 8

export const SEPARATION_LIMITS = {
  misregistration: { min: 0, max: 12, step: 1 },
  grain: { min: 0, max: 1, step: 0.05 },
  cell: { min: 4, max: 24, step: 1 },
} as const

export function inkColour(choice: InkChoice, role: PlateRole, palette: SeparationPalette): string {
  const ink = RISO_INKS.find((i) => i.id === choice)
  if (ink) return ink.hex
  return palette[role] ?? palette.ink
}

export function paperColour(paper: SeparationSettings['paper'], palette: SeparationPalette): string {
  return paper === 'palette' ? palette.background : paper
}

/** `output.separation` as written in axis/1: sparse, every field optional. */
export type SeparationConfig = {
  inks?: Partial<Record<PlateRole, InkChoice>>
  paper?: string
  misregistration?: number
  grain?: number
  halftone?: boolean | { cell?: number }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const inRange = (value: unknown, limits: { min: number; max: number }): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= limits.min && value <= limits.max
const ROLES: readonly PlateRole[] = ['ink', 'accent', 'secondary']

/** `output.separation` from a file: absent or null is off; a bad field warns and falls back to its default. */
export function readSeparation(raw: unknown, issues: ConfigIssue[]): SeparationSettings | null {
  if (raw === undefined || raw === null) return null
  const path = 'output.separation'
  const warn = (at: string) => issues.push({ level: 'warning', path: at, message: 'not understood; default used' })
  if (!isRecord(raw)) {
    issues.push({ level: 'warning', path, message: 'not an object; separation off' })
    return null
  }
  const settings: SeparationSettings = { ...DEFAULT_SEPARATION, inks: { ...DEFAULT_SEPARATION.inks } }
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'inks') {
      if (!isRecord(value)) {
        warn(`${path}.inks`)
        continue
      }
      for (const [role, choice] of Object.entries(value)) {
        if (ROLES.includes(role as PlateRole) && (choice === 'palette' || RISO_INKS.some((ink) => ink.id === choice))) settings.inks[role as PlateRole] = choice as InkChoice
        else warn(`${path}.inks.${role}`)
      }
    } else if (key === 'paper') {
      if (value === 'palette' || (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value))) settings.paper = value
      else warn(`${path}.paper`)
    } else if (key === 'misregistration' || key === 'grain') {
      if (inRange(value, SEPARATION_LIMITS[key])) settings[key] = value
      else warn(`${path}.${key}`)
    } else if (key === 'halftone') {
      if (typeof value === 'boolean') settings.halftone = value && { cell: DEFAULT_CELL }
      else if (isRecord(value) && (value.cell === undefined || inRange(value.cell, SEPARATION_LIMITS.cell)) && Object.keys(value).every((k) => k === 'cell')) {
        settings.halftone = { cell: (value.cell as number | undefined) ?? DEFAULT_CELL }
      } else {
        warn(`${path}.halftone`)
        if (isRecord(value)) settings.halftone = { cell: DEFAULT_CELL }
      }
    } else warn(`${path}.${key}`)
  }
  return settings
}

/** Settings as written to a file: only what differs from the defaults. */
export function writeSeparation(settings: SeparationSettings): SeparationConfig {
  const out: SeparationConfig = {}
  const inks: Partial<Record<PlateRole, InkChoice>> = {}
  for (const role of ROLES) if (settings.inks[role] !== DEFAULT_SEPARATION.inks[role]) inks[role] = settings.inks[role]
  if (Object.keys(inks).length) out.inks = inks
  if (settings.paper !== DEFAULT_SEPARATION.paper) out.paper = settings.paper
  if (settings.misregistration !== DEFAULT_SEPARATION.misregistration) out.misregistration = settings.misregistration
  if (settings.grain !== DEFAULT_SEPARATION.grain) out.grain = settings.grain
  if (settings.halftone) out.halftone = settings.halftone.cell === DEFAULT_CELL ? true : { cell: settings.halftone.cell }
  return out
}
