import type { ToolPalettePreset } from '../types'
import { ATOM63_TOKENS } from './atom63Tokens.generated'

const light = ATOM63_TOKENS.light
const dark = ATOM63_TOKENS.dark

/**
 * Atom63 design-system palettes, offered to every tool as optional presets after its own.
 * They take the DS surface, text and brand roles (and one category hue for contrast) from
 * the token snapshot, and glyph tools draw them with Geist, the DS typeface. The algorithms
 * do not depend on them.
 */
export const atom63Palettes: ToolPalettePreset[] = [
  {
    id: 'atom63-light',
    label: 'Atom63 · 浅色 Light（Geist）',
    face: 'atom63',
    roles: { background: light['surface-page'], ink: light['text-primary'], accent: light['action-primary'], secondary: light['text-secondary'] },
  },
  {
    id: 'atom63-dark',
    label: 'Atom63 · 深色 Dark（Geist）',
    face: 'atom63',
    roles: { background: dark['surface-page'], ink: dark['text-primary'], accent: dark['text-accent'], secondary: dark['text-secondary'] },
  },
  {
    id: 'atom63-brand',
    label: 'Atom63 · 品牌蓝 Brand（Geist）',
    face: 'atom63',
    roles: { background: light['action-primary'], ink: light['action-primary-foreground'], accent: light['category-amber'], secondary: dark['text-accent'] },
  },
  {
    id: 'atom63-chart',
    label: 'Atom63 · 图表色 Chart（Geist）',
    face: 'atom63',
    roles: { background: light['surface-panel'], ink: light['chart-1'], accent: light['chart-2'], secondary: light['chart-3'] },
  },
]
