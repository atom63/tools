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
  /** Locked elements the person lets it change this once; they are unlocked in what it writes. */
  unlock?: string[]
  /** Three versions at once, as new files beside the page, instead of a change to it. */
  versions?: true
  /** One of such three once more, by its place among them, as the file it was to be. */
  remake?: { path: string; place: number }
}

/** What an edit is about: elements by id, and the page's own fields (`paper`, `palette`); neither when it adds something. */
export interface AgentPlace {
  elements: string[]
  fields: string[]
}

/** With `versions`, the first line names the new files and every later one the file it is about. */
export type AgentLine = { kind: 'versions'; paths: string[] } | (AgentEvent & { version?: string })

export type AgentEvent =
  /** It began to read or to change the page, or the studio to measure the drawn result. An edit says what it is `on` as soon as that is known. */
  | { kind: 'step'; step: 'read' | 'edit' | 'check'; on?: AgentPlace }
  /** The page file as it stands after an edit, before it is checked: to be shown, not kept. */
  | { kind: 'draft'; text: string }
  /** Something it said, whole. */
  | { kind: 'say'; text: string }
  | {
      kind: 'done'
      session?: string
      /** The page was written. */
      changed: boolean
      /** Locked elements the request is about: it left them alone, or had changed them and they were put back. */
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
  | { kind: 'error'; reason: AgentFailure; message: string; /** When a limit ends, as Claude Code says it. */ resets?: string }

/**
 * `missing`: there is no `claude` on this computer. `signedOut`: it has no sign-in. `moved`: the page changed while the
 * agent worked, so its version was not written. `invalid`: what it wrote is no page. `limit`: the person's Claude usage
 * is used up. `failed`: anything else.
 */
export type AgentFailure = 'missing' | 'signedOut' | 'moved' | 'invalid' | 'limit' | 'failed'

/** What `GET /__axis/agent` says: why Claude Code cannot be asked here, where it cannot. */
export interface AgentReady {
  not?: Extract<AgentFailure, 'missing' | 'signedOut'>
}
