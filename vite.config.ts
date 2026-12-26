import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { axisAgent } from './cli/agent'
import { axisWorkspace } from './cli/workspace'

// `npm run studio -- <folder>` sets AXIS_WORKSPACE; without it (dev, build, tests) there is no workspace.
const workspace = process.env.AXIS_WORKSPACE

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), ...(workspace ? [axisAgent(workspace), axisWorkspace(workspace)] : [])],
  ...(workspace ? {} : { define: { 'import.meta.env.AXIS_WORKSPACE': 'false' } }),
})
