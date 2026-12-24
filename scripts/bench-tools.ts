/**
 * Render time per tool in Node, by what the person does: open the tool (prepare + first
 * picture), step the seed, move each parameter, move the mask tolerance. Each change goes to a
 * value not rendered before, so a cache only helps where it would in the studio (one setting
 * moves, the others stay).
 *   npm run bench:tools [toolId ...]
 */
import { tools } from '../src/tools'
import { buildToolRequest, maskToleranceKey } from '../src/tools/request'
import type { ToolDefinition, ToolInputValues, ToolParameterValues } from '../src/tools/types'
import { readToolAsset } from './toolAssets'

const only = process.argv.slice(2)

function time(tool: ToolDefinition, seed: number, inputs: ToolInputValues | undefined, parameters: ToolParameterValues) {
  const t0 = performance.now()
  tool.run(buildToolRequest(tool, { seed, inputs, parameters }))
  return performance.now() - t0
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0
const ms = (value: number) => `${value.toFixed(0)}ms`.padStart(7)

console.log(`${'tool'.padEnd(15)}${'open'.padStart(7)}${'seed'.padStart(7)}${'param'.padStart(7)}${'worst'.padStart(7)}  ${'(worst param)'.padEnd(18)}${'mask'.padStart(7)}`)
for (const tool of tools) {
  if (only.length && !only.includes(tool.id)) continue
  const t0 = performance.now()
  await tool.prepare?.(readToolAsset)
  const preset = tool.presets[0]
  const inputs = preset?.inputs
  const base: ToolParameterValues = { ...preset?.parameters }
  time(tool, 1, inputs, base)
  const open = performance.now() - t0

  const seeds = [2, 3, 4, 5, 6].map((seed) => time(tool, seed, inputs, base))
  const params: [string, number][] = []
  for (const parameter of tool.parameters) {
    const current = base[parameter.id] ?? parameter.defaultValue
    const value =
      parameter.kind === 'range'
        ? Number((parameter.min + (parameter.max - parameter.min) * 0.37).toFixed(4))
        : parameter.kind === 'select'
          ? parameter.options[(parameter.options.indexOf(String(current)) + 1) % parameter.options.length]
          : !current
    params.push([parameter.id, time(tool, 6, inputs, { ...base, [parameter.id]: value })])
  }
  const worst = params.reduce((a, b) => (b[1] > a[1] ? b : a), ['', 0] as [string, number])
  const image = tool.inputs.find((input) => input.kind === 'image')
  const mask = image ? ms(time(tool, 6, { ...inputs, [maskToleranceKey(image.id)]: '23' }, base)) : '     —'.padStart(7)
  console.log(`${tool.id.padEnd(15)}${ms(open)}${ms(median(seeds))}${ms(median(params.map(([, t]) => t)))}${ms(worst[1])}  ${worst[0].padEnd(18)}${mask}`)
}
