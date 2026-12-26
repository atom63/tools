/**
 * Holds the studio's stylesheets to the Atom63 craft rules, with the same scanner the design system
 * runs on its own CSS (`check:craft`) and `@atom63/eslint-plugin` runs on source: no literal
 * colours, logical properties only, focus on `:focus-visible` drawn as an outline, no `--a63-*`
 * name the token manifest lacks, text tokens as text and fill tokens as fills, and no internal
 * tokens. ESLint covers the TypeScript; this covers every `.css` file under `src/`.
 *
 * On top of those rules, text takes its size, line height and weight from one of the design system's text roles
 * (`TYPE_ROLES`): the shared rules only ask that each value comes from a token, not that they belong together.
 *
 * Unlike the lint rules, the CSS has no baseline: it is clean and must stay clean.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative } from 'node:path'
import { scanCss } from '@atom63/eslint-plugin/core/craft'
import { TYPE_ROLES } from './typeRoles'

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

const ROLES = Object.keys(TYPE_ROLES).join('|')
const ROLE_UTILITIES = new Set(
  Object.entries(TYPE_ROLES).flatMap(([role, weights]) => [
    // A role's own weight is regular, but a headline's, which is strong.
    ...(weights.includes(role === 'headline' ? 600 : 400) ? [`text-${role}`] : []),
    ...(weights.includes(500) ? [`text-${role}-medium`] : []),
    ...(weights.includes(600) ? [`text-${role}-strong`] : []),
  ]),
)
const NOT_TYPE = /^text-(start|end|center|left|right|justify|wrap|nowrap|balance|pretty|ellipsis|clip)$/
const ROLE_SIZE = new RegExp(`^--theme\\(--text-(${ROLES})\\)$`)

/** Type utilities that are not one role, or one weight alone. */
function offRoleUtilities(utilities: string) {
  const type = utilities.split(/\s+/).filter((utility) => /(^|:)(text|font|leading|tracking)-/.test(utility) && !NOT_TYPE.test(utility))
  return type.length > 1 || type.some((utility) => !ROLE_UTILITIES.has(utility) && !/^font-(normal|medium|semibold|mono)$/.test(utility))
}

/**
 * Text set outside the roles. `@apply text-subhead` is the way; a size that changes with the form factor is a pair of
 * properties, `--studio-*-text` and `--studio-*-line`, set from one role and read together. A comment
 * `type-role: <why>` in a block lets its type stand: a sample of a face is not a line of the interface.
 */
function offRole(css: string) {
  const found: { rule: string; match: string; line: number }[] = []
  // Same length, so the lines keep their numbers; a `type-role:` comment stays to be read.
  const code = css.replace(/\/\*[\s\S]*?\*\//g, (comment) => (comment.includes('type-role:') ? comment : comment.replace(/[^\n]/g, ' ')))
  for (const block of code.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    const [, selector, body] = block
    if (selector.includes('@font-face') || body.includes('type-role:')) continue
    const start = block.index + selector.length + 1
    const values = new Map<string, string>()
    const declarations = [...body.matchAll(/(?:^|;)\s*(?:(--?[\w-]+|[a-z][\w-]*)\s*:\s*([^;]+)|@apply\s+([^;]+))/g)]
    for (const [, name, value] of declarations) if (name) values.set(name, value.trim())
    for (const declaration of declarations) {
      const [text, name, raw, applied] = declaration
      const value = raw?.trim() ?? ''
      const report = (rule: string) => found.push({ rule, match: text.replace(/^;?\s*/, ''), line: code.slice(0, start + declaration.index + text.search(/[^;\s]/)).split('\n').length })
      if (applied) {
        if (offRoleUtilities(applied)) report('type-role')
      } else if (name === 'font-size' && value !== 'inherit') {
        const pair = value.match(/^var\(--studio-([\w-]+)-text\)$/)
        if (!pair || values.get('line-height') !== `var(--studio-${pair[1]}-line)`) report('type-role')
      } else if (name === 'line-height') {
        if (value !== 'inherit' && !/^var\(--studio-[\w-]+-line\)$/.test(value)) report('type-role')
      } else if (name === 'font-weight' || name === 'letter-spacing' || name === 'font') {
        if (value !== 'inherit') report('type-role')
      } else if (/^--studio-[\w-]+-text$/.test(name)) {
        const role = value.match(ROLE_SIZE)?.[1]
        if (!role || values.get(name.replace(/-text$/, '-line')) !== `--theme(--text-${role}--line-height)`) report('type-role')
      }
      if ((name === 'color' || name?.startsWith('--')) && /color-mix\(.*--a63-text-/s.test(value)) report('own-text-colour')
    }
  }
  return found
}

const files = cssFiles('src')
const failures: string[] = []
for (const file of files) {
  const css = readFileSync(file, 'utf8')
  const violations = [...(scanCss(css, { knownTokens, tiers }) as { rule: string; match: string; line: number }[]), ...offRole(css)]
  for (const violation of violations) failures.push(`${relative('.', file)}:${violation.line}  ${violation.rule}  ${violation.match}`)
}

// The same for utilities in markup.
const markup = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? markup(join(dir, entry.name)) : entry.name.endsWith('.tsx') ? [join(dir, entry.name)] : []))
for (const file of markup('src')) {
  readFileSync(file, 'utf8').split('\n').forEach((text, at) => {
    for (const [, names] of text.matchAll(/className=\{?["'`]([^"'`]*)["'`]/g)) if (offRoleUtilities(names)) failures.push(`${relative('.', file)}:${at + 1}  type-role  ${names}`)
  })
}

if (failures.length > 0) {
  console.error(`verify:craft: ${failures.length} violation(s) of the Atom63 craft rules`)
  for (const failure of failures) console.error(`  ${failure}`)
  process.exit(1)
}
console.log(`verify:craft: ${files.length} stylesheets pass the Atom63 craft rules`)
