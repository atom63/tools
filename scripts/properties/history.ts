import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { tools } from '../../src/tools'
import type { ToolDefinition } from '../../src/tools/types'
import { assert, fc, holds, type Property } from './harness'
import { anyParameters, sampleKey, toolSeed } from './harness-tools'

const child = fileURLToPath(new URL('./_history-child.ts', import.meta.url))
const tsx = fileURLToPath(new URL('../../node_modules/.bin/tsx', import.meta.url))

/** The tools that load faces per request (prepareFor), the source of history in a worker. */
const lazy = tools.filter((tool) => tool.prepareFor)
/**
 * A request, then others to the same tool that differ in their selects (the controls that pick faces)
 * or are any request, so a later request often loads a face an earlier one did not ask for.
 */
function scenario(tool: ToolDefinition) {
  const request = fc.record({
    tool: fc.constant(tool.id),
    seed: toolSeed,
    subject: sampleKey,
    parameters: anyParameters(tool, { own: true }),
  })
  const selects = tool.parameters.filter((parameter) => parameter.kind === 'select').map((parameter) => parameter.id)
  return request.chain((r) => {
    const sibling = anyParameters(tool, { own: true }).map((other) => ({
      ...r,
      parameters: {
        ...r.parameters,
        ...Object.fromEntries(Object.entries(other).filter(([id]) => selects.includes(id))),
      },
    }))
    return fc
      .array(fc.oneof(sibling, sibling, request), {
        minLength: 3,
        maxLength: 5,
      })
      .map((others) => [r, ...others])
  })
}

export const properties: Property[] = [
  {
    name: 'every tool: a picture depends only on its request, not on the faces earlier requests loaded',
    fix: 'fix(micrographics): render only with the faces the sheet asked for',
    check: () => {
      // A fresh process per scenario (about 3 s), so one scenario per tool on every run; FC_RUNS
      // raises it (micrographics before the fix failed about one scenario in three).
      for (const tool of lazy) {
        // In a fresh process: each request in turn (loading its faces), then each again; every picture must repeat.
        holds(
          scenario(tool),
          1,
          (sequence) => {
            const changed = Number(
              execFileSync(tsx, [child, JSON.stringify(sequence)], {
                encoding: 'utf8',
              }).trim(),
            )
            assert(changed < 0, `${tool.id}: request ${changed} drew a different picture once the requests after it had loaded their faces`)
          },
          { shrink: false },
        )
      }
    },
  },
]
