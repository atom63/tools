import { workspaceEnabled } from './api'
import type { AgentEvent, AgentRequest } from './agentEvents'

const URL_OF = workspaceEnabled ? '/__axis/agent' : ''

/** The pages an agent asked here is working on, or has just written: a new version of one is no surprise. */
const working = new Set<string>()
export const agentWrote = (path: string) => working.has(path)
/** The folder's own news of a write comes a moment after the agent's last word. */
const NEWS_MS = 1500

/** Asks the Claude Code on this computer to change the page at `path`; `hear` gets each event as it comes. Aborting stops it. */
export async function askAgent(path: string, request: AgentRequest, hear: (event: AgentEvent) => void, signal: AbortSignal): Promise<void> {
  working.add(path)
  try {
    await follow(path, request, hear, signal)
  } finally {
    setTimeout(() => working.delete(path), NEWS_MS)
  }
}

async function follow(path: string, request: AgentRequest, hear: (event: AgentEvent) => void, signal: AbortSignal) {
  const response = await fetch(`${URL_OF}?path=${encodeURIComponent(path)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request), signal })
  if (!response.ok || !response.body) throw new Error((await response.text()) || response.statusText)
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let rest = ''
  for (;;) {
    const { done, value } = await reader.read()
    const lines = (rest + (value ?? '')).split('\n')
    rest = lines.pop() ?? ''
    for (const line of lines) if (line) hear(JSON.parse(line) as AgentEvent)
    if (done) return
  }
}
