import { Blend, Files, Image, Layers, LayoutTemplate, Palette, Scroll, Shapes, Type, type LucideIcon } from 'lucide-react'
import type { LibraryTab } from './libraryTabs'

export const LIBRARY_ICONS: Record<LibraryTab, LucideIcon> = { pages: Files, graphics: Shapes, text: Type, photos: Image, arrange: LayoutTemplate, palettes: Palette, effects: Blend, paper: Scroll, layers: Layers }
