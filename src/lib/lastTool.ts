import { retiredTool } from '../tools/retired'

const LAST_TOOL_KEY = 'axis-studio:last-tool'

/** The tool opened last, so the index can offer to continue it and `#/tools` can reopen it. */
export function readLastTool() {
  try {
    const toolId = window.localStorage.getItem(LAST_TOOL_KEY) ?? undefined
    // A procedure that was folded into another one continues as that one.
    return retiredTool(toolId)?.tool ?? toolId
  } catch {
    return undefined
  }
}

export function rememberTool(toolId: string) {
  try {
    window.localStorage.setItem(LAST_TOOL_KEY, toolId)
  } catch {
    // Private windows may refuse storage; the index then has no tool to continue.
  }
}
