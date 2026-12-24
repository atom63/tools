import js from '@eslint/js'
import atom63 from '@atom63/eslint-plugin'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'
import baseline from './atom63-baseline.json' with { type: 'json' }

/**
 * The Atom63 design-system rules (`@atom63/eslint-plugin`, the same checks the design system runs on
 * itself) apply to the studio UI in `src/`. Findings that predate them sit in `atom63-baseline.json`
 * per rule and file: a file over its count fails, and a file under it asks for the count to come
 * down, so the numbers only shrink. Rewrite it with `npm run lint:baseline` after a fix.
 */
const atom63Configs = atom63.configs.recommended.map((config) => ({
  ...config,
  // The token snapshot is data keyed by token name, not class names.
  ignores: ['src/tools/ds/atom63Tokens.generated.ts'],
  files: config.files.map((pattern) => `src/${pattern}`),
  rules: Object.fromEntries(
    Object.entries(config.rules).map(([name, level]) => {
      const rule = name.replace(/^atom63\//, '')
      // `lint:baseline` sets ATOM63_NO_BASELINE so every finding is counted again.
      const counts = process.env.ATOM63_NO_BASELINE ? undefined : baseline[rule]
      return [name, counts ? [level, { baseline: counts }] : level]
    }),
  ),
}))

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
  },
  ...atom63Configs,
])
