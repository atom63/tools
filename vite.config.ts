import atom63Styles from '@atom63/styles/vite'
import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { axisAgent } from './cli/agent'
import { axisWorkspace } from './cli/workspace'

// `npm run studio -- <folder>` sets AXIS_WORKSPACE; without it (dev, build, tests) there is no workspace.
const workspace = process.env.AXIS_WORKSPACE

// https://vite.dev/config/
export default defineConfig({
  // The studio shows one theme (src/hooks/usePersonalization.ts), so the build leaves the other themes' CSS and
  // the components no page uses out.
  plugins: [react(), tailwindcss(), atom63Styles({ themes: ['modern'] }), ...(workspace ? [axisAgent(workspace), axisWorkspace(workspace)] : [])],
  ...(workspace ? {} : { define: { 'import.meta.env.AXIS_WORKSPACE': 'false' } }),
})
