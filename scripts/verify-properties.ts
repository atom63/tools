import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Property } from './properties/harness'

/*
 * Property-based regression tests: every past bug fix that a generator can reach, as a property
 * over generated inputs (fast-check) rather than the one case that showed the bug. Each property
 * names the fix it guards and fails on the code before it (docs/PROPERTY_TESTS.md lists them).
 *
 *   npm run verify:properties                 all properties
 *   npm run verify:properties -- photo-slice  only the properties whose name holds the words
 *   FC_RUNS=10 npm run verify:properties      ten times the runs
 *   FC_SEED=123 npm run verify:properties     replay a failure with the seed it printed
 */

const dir = fileURLToPath(new URL('./properties/', import.meta.url))
const filter = process.argv.slice(2).join(' ').toLowerCase()
const files = readdirSync(dir)
  .filter((file) => file.endsWith('.ts') && !file.startsWith('harness') && !file.startsWith('_'))
  .sort()

const failures: string[] = []
let count = 0
// A module that exports `first` runs before the others (it needs a process where nothing is loaded yet).
const modules: { file: string; properties: Property[]; first?: boolean }[] = []
for (const file of files)
  modules.push({
    file,
    ...((await import(new URL(`./properties/${file}`, import.meta.url).href)) as { properties: Property[]; first?: boolean }),
  })
modules.sort((a, b) => Number(Boolean(b.first)) - Number(Boolean(a.first)))
for (const { file, properties } of modules) {
  for (const property of properties) {
    if (filter && !`${file} ${property.name}`.toLowerCase().includes(filter)) continue
    count += 1
    const start = performance.now()
    try {
      await property.check()
      console.log(`ok   ${property.name} (${Math.round(performance.now() - start)} ms)`)
    } catch (error) {
      const cause = error instanceof Error && error.cause instanceof Error ? `\n${error.cause.message}` : ''
      const message = (error instanceof Error ? error.message : String(error)) + cause
      console.log(`FAIL ${property.name}\n     guards ${property.fix}\n${message.replace(/^/gm, '     ')}`)
      failures.push(property.name)
    }
  }
}

if (count === 0) throw new Error(`no property matches "${filter}"`)
if (failures.length) {
  console.error(`\n${failures.length} of ${count} properties failed`)
  process.exit(1)
}
console.log(`\n${count} properties hold`)
