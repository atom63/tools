import './styles.css'
import './lib/legacyHash'
import './lib/phoneForm'

import { TooltipProvider } from '@atom63/ui-react'
import { RouterProvider } from '@tanstack/react-router'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { StudioToaster } from './components/StudioToaster'
import { I18nProvider } from './i18n/I18nProvider'
import { motionCssVariables } from './motion/tokens'
import { router } from './router'
import { ThemeProvider } from './theme'

// The UI motion tokens reach CSS through custom properties, so CSS and TypeScript read one source.
// A stylesheet rather than inline styles, so the reduced-motion rule in App.css can still win.
const motionStyle = document.createElement('style')
motionStyle.textContent = `:root { ${Object.entries(motionCssVariables()).map(([name, value]) => `${name}: ${value};`).join(' ')} }`
document.head.prepend(motionStyle)

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root element')

createRoot(root).render(
  <StrictMode>
    <ThemeProvider>
      <TooltipProvider delay={400}>
        <I18nProvider>
          <RouterProvider router={router} />
          <StudioToaster />
        </I18nProvider>
      </TooltipProvider>
    </ThemeProvider>
  </StrictMode>,
)
