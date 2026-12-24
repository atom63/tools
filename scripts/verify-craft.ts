/**
 * Holds the studio's stylesheets to the Atom63 craft rules, with the same scanner the design system
 * runs on its own CSS (`check:craft`) and `@atom63/eslint-plugin` runs on source: no literal
 * colours, logical properties only, focus on `:focus-visible` drawn as an outline, no `--a63-*`
 * name the token manifest lacks, text tokens as text and fill tokens as fills, and no internal
 * tokens. ESLint covers the TypeScript; this covers every `.css` file under `src/`.
 *
 * Unlike the lint rules, the CSS has no baseline: it is clean and must stay clean.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative } from 'node:path'
import { scanCss } from '@atom63/eslint-plugin/core/craft'

interface RuleData {
  knownTokens: string[]
  tiers: Record<string, { tier: string; readOnly?: boolean }>
}

const require = createRequire(import.meta.url)
const pluginEntry = require.resolve('@atom63/eslint-plugin')
const data = JSON.parse(readFileSync(join(dirname(pluginEntry), '../generated/rule-data.json'), 'utf8')) as RuleData
const knownTokens = new Set(data.knownTokens)
const tiers = new Map(Object.entries(data.tiers))

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return cssFiles(path)
    return path.endsWith('.css') ? [path] : []
  })
}

const files = cssFiles('src')
const failures: string[] = []
for (const file of files) {
  const violations = scanCss(readFileSync(file, 'utf8'), { knownTokens, tiers }) as { rule: string; match: string; line: number }[]
  for (const violation of violations) failures.push(`${relative('.', file)}:${violation.line}  ${violation.rule}  ${violation.match}`)
}

if (failures.length > 0) {
  console.error(`verify:craft: ${failures.length} violation(s) of the Atom63 craft rules`)
  for (const failure of failures) console.error(`  ${failure}`)
  process.exit(1)
}
console.log(`verify:craft: ${files.length} stylesheets pass the Atom63 craft rules`)
