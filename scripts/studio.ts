import { stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createServer } from 'vite'

/*
 * `npm run studio -- <folder>`: the studio on a folder of configurations. The dev server serves the
 * folder through the workspace plugin (`cli/workspace.ts`); home lists its configurations.
 */

const given = process.argv[2]
const folder = given ? resolve(process.env.INIT_CWD ?? process.cwd(), given) : undefined
if (!folder || !(await stat(folder).then((info) => info.isDirectory(), () => false))) {
  console.error(`usage: npm run studio -- <folder>${given ? `\n${given} is not a folder` : ''}`)
  process.exit(1)
}
process.env.AXIS_WORKSPACE = folder
const server = await createServer({ server: { open: '/' } })
await server.listen()
console.log(`ATOM63 Tools on ${folder}`)
server.printUrls()
