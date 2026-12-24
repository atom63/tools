import { tools } from '../../src/tools'
import { loadSampleInputs } from '../../src/tools/image/store'
import { buildToolRequest } from '../../src/tools/request'
import { readToolAsset } from '../toolAssets'

/*
 * One history check in a fresh process (history.ts spawns it; the runner skips files starting with _): nothing is loaded but what the
 * requests ask for, in the order they ask, as in a worker that serves one request after another.
 * Prints the index of the first request whose picture changed once later ones had loaded their faces, or -1.
 */

interface Request {
  tool: string
  seed: number
  subject: string
  parameters: Record<string, string | number>
}
const sequence = JSON.parse(process.argv[2]) as Request[]
const render = async (q: Request) => {
  const tool = tools.find((candidate) => candidate.id === q.tool)!
  await loadSampleInputs({ subject: q.subject }, readToolAsset)
  await tool.prepare?.(readToolAsset)
  await tool.prepareFor?.(q.parameters, readToolAsset)
  return tool.run(
    buildToolRequest(tool, {
      seed: q.seed,
      inputs: { subject: q.subject },
      parameters: q.parameters,
    }),
  ).svg
}
// Each request when it comes, then every one again once all of them have loaded their faces.
const first: string[] = []
for (const q of sequence) first.push(await render(q))
let changed = -1
for (let i = 0; i < sequence.length && changed < 0; i += 1) if ((await render(sequence[i])) !== first[i]) changed = i
console.log(changed)
