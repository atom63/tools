#!/usr/bin/env node
// Runs the TypeScript CLI through tsx from this repository, wherever `axis` is called from.
import { register } from 'tsx/esm/api'

register()
const { run } = await import('../cli/main.ts')
// The reader of a pipe may stop early (`axis formulas | head`).
process.stdout.on('error', (error) => {
  if (error.code !== 'EPIPE') throw error
  process.exit(0)
})
process.exitCode = await run(process.argv.slice(2), {
  cwd: process.cwd(),
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
})
