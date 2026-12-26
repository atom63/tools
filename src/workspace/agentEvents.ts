/*
 * What `POST /__axis/agent` answers with while the local Claude Code works on a page: one JSON object a line.
 */

/** What is asked of the agent about one page. */
export interface AgentRequest {
  text: string
  /** The element chosen in the editor: what "this" means. */
  selected?: string
  /** The conversation this goes on with, as the last `done` named it. */
  session?: string
}

export type AgentEvent =
  /** It began to read or to change the page, or the studio to measure the drawn result. */
  | { kind: 'step'; step: 'read' | 'edit' | 'check' }
  /** Something it said, whole. */
  | { kind: 'say'; text: string }
  | {
      kind: 'done'
      session?: string
      /** The page was written. */
      changed: boolean
      /** Locked elements it had changed, which were put back. */
      kept: string[]
      /** What the change left wrong by the measures of `axis inspect`; missing where the page could not be measured. */
      left?: string[]
      /** The agent was sent back once and put something right. */
      repaired: boolean
      /** From the request to here. */
      ms: number
      /** What the conversation so far would have cost by the API's prices, as Claude Code reports it. */
      usd?: number
      turns?: number
    }
  | { kind: 'error'; reason: AgentFailure; message: string }

/**
 * `missing`: there is no `claude` on this computer. `signedOut`: it has no sign-in. `moved`: the page changed while the
 * agent worked, so its version was not written. `invalid`: what it wrote is no page. `failed`: anything else.
 */
export type AgentFailure = 'missing' | 'signedOut' | 'moved' | 'invalid' | 'failed'
