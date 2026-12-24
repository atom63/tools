import { Atom63Theme, type Atom63ThemeMode } from '@atom63/ui-react'
import { type ReactNode, useSyncExternalStore } from 'react'
import { PersonalizationProvider, usePersonalization } from './hooks/usePersonalization'

const darkQuery = () => window.matchMedia('(prefers-color-scheme: dark)')

/** The mode on screen: the chosen one, or the system's when the choice is `system`. */
function useResolvedMode(): Atom63ThemeMode {
  const { state } = usePersonalization()
  const systemDark = useSyncExternalStore(
    (onChange) => {
      const query = darkQuery()
      query.addEventListener('change', onChange)
      return () => query.removeEventListener('change', onChange)
    },
    () => darkQuery().matches,
    () => true,
  )
  if (state.mode === 'system') return systemDark ? 'dark' : 'light'
  return state.mode
}

/** Atom63Theme gives the app its text colour and face for the resolved mode and theme. */
function StudioTheme({ children }: { children: ReactNode }) {
  const { state } = usePersonalization()
  const mode = useResolvedMode()
  return (
    <Atom63Theme className="studio-theme" mode={mode} theme={state.theme}>
      {children}
    </Atom63Theme>
  )
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  return (
    <PersonalizationProvider>
      <StudioTheme>{children}</StudioTheme>
    </PersonalizationProvider>
  )
}
