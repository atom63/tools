/**
 * Procedures that were folded into another one. Their links, last-tool memory and configuration
 * files open the procedure that does the same work now, with the preset that matches it.
 */
export interface RetiredTool {
  tool: string
  preset: string
  /** Old input ids → the ids that took their place. */
  inputs: Record<string, string>
  /** Old parameter ids → new ids, with an optional conversion of the value. */
  parameters: Record<string, { id: string; value?: (value: unknown) => unknown }>
  /** Preset ids of the old procedure → parameters on the new preset. */
  presets: Record<string, Record<string, string>>
}

export const RETIRED_TOOLS: Record<string, RetiredTool> = {
  // No.10 Layout Solver: one layout engine, on the Type Layout layer.
  'layout-solver': {
    tool: 'subject-mask',
    preset: 'layout-solve',
    inputs: { subject: 'subject', title: 'layout.title', subtitle: 'layout.subtitle', body: 'layout.body', meta: 'layout.meta' },
    parameters: {
      'solver.kind': { id: 'layout.solver' },
      'solver.columns': { id: 'layout.columns' },
      'solver.rows': { id: 'layout.rows' },
      'solver.margin': { id: 'layout.margin' },
      'solver.textSize': { id: 'layout.textSize' },
      // A share of the type area became a size: its square root, on the art size's steps.
      'solver.imageShare': { id: 'layout.artScale', value: (value) => Math.min(1, Math.max(0.4, Math.round(Math.sqrt(Number(value)) * 50) / 50)) },
      'palette.preset': { id: 'palette.preset' },
    },
    presets: { grid: { 'layout.solver': 'grid' }, split: { 'layout.solver': 'split' }, free: { 'layout.solver': 'free' } },
  },
}

export function retiredTool(toolId: string | undefined): RetiredTool | undefined {
  return toolId && Object.hasOwn(RETIRED_TOOLS, toolId) ? RETIRED_TOOLS[toolId] : undefined
}

/**
 * An axis/1 configuration of a retired procedure, rewritten for the procedure that took it over:
 * the tool, the preset and the renamed inputs and parameters. Other configurations come back as they are.
 */
export function migrateRetiredConfig(raw: Record<string, unknown>): { raw: Record<string, unknown>; from?: string } {
  const retired = retiredTool(typeof raw.tool === 'string' ? raw.tool : undefined)
  if (!retired) return { raw }
  const record = (value: unknown) => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined)
  const inputs: Record<string, unknown> = {}
  for (const [id, value] of Object.entries(record(raw.inputs) ?? {})) inputs[retired.inputs[id] ?? id] = value
  const parameters: Record<string, unknown> = { ...(typeof raw.preset === 'string' ? retired.presets[raw.preset] : undefined) }
  for (const [id, value] of Object.entries(record(raw.parameters) ?? {})) {
    const to = retired.parameters[id]
    parameters[to?.id ?? id] = to?.value ? to.value(value) : value
  }
  const next: Record<string, unknown> = { ...raw, tool: retired.tool, preset: retired.preset }
  if (raw.inputs !== undefined) next.inputs = inputs
  if (Object.keys(parameters).length) next.parameters = parameters
  return { raw: next, from: raw.tool as string }
}
