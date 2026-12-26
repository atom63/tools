import { workspaceEnabled } from './api'
import type { AgentEvent, AgentReady, AgentRequest } from './agentEvents'

const URL_OF = workspaceEnabled ? '/__axis/agent' : ''

/** The pages an agent asked here is working on, or has just written: a new version of one is no surprise. */
const working = new Map<string, number>()
const count = (path: string, by: number) => working.set(path, (working.get(path) ?? 0) + by)
export const agentWrote = (path: string) => (working.get(path) ?? 0) > 0
/** The folder's own news of a write comes a moment after the agent's last word. */
const NEWS_MS = 1500

/** Whether the Claude Code on this computer can be asked; `off` when the studio itself does not answer. */
export async function agentReady(): Promise<AgentReady | 'off'> {
  try {
    const response = await fetch(URL_OF)
    return response.ok ? ((await response.json()) as AgentReady) : {}
  } catch {
    return 'off'
  }
}

/** Asks the Claude Code on this computer to change the page at `path`; `hear` gets each event as it comes. Aborting stops it. */
export async function askAgent(path: string, request: AgentRequest, hear: (event: AgentEvent) => void, signal: AbortSignal): Promise<void> {
  count(path, 1)
  try {
    await follow(path, request, hear, signal)
  } finally {
    setTimeout(() => count(path, -1), NEWS_MS)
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
