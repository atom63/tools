import { createPersonalizationController, type PersonalizationState } from '@atom63/ui-react/theme'

/**
 * The studio's appearance, on the design system's personalization controller: the same state,
 * axes and `data-a63-*` attributes as the DS docs, so theme, mode, brand, surface, type scale
 * and radius all follow the system. Dark is the default mode (the studio is a dark editor first).
 * The state is remembered in this browser under the key the studio used before, so an older
 * `{ mode, theme }` choice carries over: the controller merges it over these defaults.
 * Components never branch on the theme or the mode.
 */
export const DEFAULT_APPEARANCE: PersonalizationState = {
  mode: 'dark',
  theme: 'modern',
  brand: 'blue',
  surface: 'gray',
  surfaceTint: 0,
  typeScale: 'normal',
  radius: 'default',
  font: 'theme',
  os: 'macos',
  iconTheme: 'color',
  wallpaper: null,
}

export const { PersonalizationProvider, usePersonalization } = createPersonalizationController({
  storageKey: 'axis-studio:appearance',
  defaultState: DEFAULT_APPEARANCE,
})
