import type { AgentPlace } from '../src/workspace/agentEvents'

/*
 * What the agent is changing while it still writes: Claude Code streams an Edit call letter by letter, so the text it
 * replaces, and with it the element, is known before the edit is made.
 */

/** The parts of Claude Code's `stream_event` that are read here. */
export interface StreamEvent {
  type: string
  index?: number
  content_block?: { type: string; name?: string }
  delta?: { type: string; partial_json?: string }
}

export type Heard =
  | { kind: 'read' }
  | { kind: 'on'; on: AgentPlace }
  /** The page with the edit in it. */
  | { kind: 'page'; page: Record<string, unknown> }

/** Fields whose members belong to elements, or say nothing of what is seen. */
const NOT_FIELDS = new Set(['format', 'elements', 'overrides', 'layout', 'output', 'photos'])

/** From `at`, where a JSON value begins in `text`: where it ends. `text` is known to be valid. */
function valueEnd(text: string, at: number): number {
  if (text[at] === '"') {
    let end = at + 1
    while (text[end] !== '"') end += text[end] === '\\' ? 2 : 1
    return end + 1
  }
  if (text[at] !== '{' && text[at] !== '[') return at + /^[^\s,\]}]+/.exec(text.slice(at, at + 64))![0].length
  let depth = 0
  for (let end = at; ; end += 1) {
    if (text[end] === '"') end = valueEnd(text, end) - 1
    else if (text[end] === '{' || text[end] === '[') depth += 1
    else if (text[end] === '}' || text[end] === ']') {
      depth -= 1
      if (!depth) return end + 1
    }
  }
}

/** The members of the object or the items of the list that begins at `at`: the key, where the member begins, its value's range. */
function members(text: string, at: number): { key?: string; from: number; value: number; to: number }[] {
  const keyed = text[at] === '{'
  const found: { key?: string; from: number; value: number; to: number }[] = []
  const skip = (from: number) => from + /^[\s,:]*/.exec(text.slice(from))![0].length
  for (let from = skip(at + 1); text[from] !== '}' && text[from] !== ']'; ) {
    const end = keyed ? valueEnd(text, from) : from
    const value = keyed ? skip(end) : from
    const to = valueEnd(text, value)
    found.push({ key: keyed ? (JSON.parse(text.slice(from, end)) as string) : undefined, from, value, to })
    from = skip(to)
  }
  return found
}

/** What the characters `from` to `to` of a page file belong to. */
export function placeOf(text: string, from: number, to: number): AgentPlace {
  const elements = new Set<string>()
  const fields = new Set<string>()
  const touched = (range: { from: number; to: number }) => range.from < to && range.to > from
  for (const field of members(text, text.indexOf('{')).filter(touched)) {
    if (field.key === 'elements' && text[field.value] === '[') {
      for (const item of members(text, field.value).filter(touched)) {
        const { id } = JSON.parse(text.slice(item.value, item.to)) as { id?: unknown }
        if (typeof id === 'string') elements.add(id)
      }
    } else if (field.key === 'overrides' && text[field.value] === '{') for (const item of members(text, field.value).filter(touched)) elements.add(item.key!)
    else if (!NOT_FIELDS.has(field.key!)) fields.add(field.key!)
  }
  return { elements: [...elements], fields: [...fields] }
}

/** Where the page `after` is not as `before`: what was changed, added or taken away. */
export function changedOn(before: Record<string, unknown>, after: Record<string, unknown>): AgentPlace {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  const byId = ({ elements }: Record<string, unknown>) => new Map(Array.isArray(elements) ? (elements as { id?: unknown }[]).map((element) => [String(element?.id), element]) : [])
  const set = ({ overrides }: Record<string, unknown>) => (overrides ?? {}) as Record<string, unknown>
  const [was, now] = [byId(before), byId(after)]
  const ids = new Set([...was.keys(), ...now.keys(), ...Object.keys(set(before)), ...Object.keys(set(after))])
  const keys = new Set([...Object.keys(before), ...Object.keys(after)])
  return {
    elements: [...ids].filter((id) => !same(was.get(id), now.get(id)) || !same(set(before)[id], set(after)[id])),
    fields: [...keys].filter((key) => !NOT_FIELDS.has(key) && !same(before[key], after[key])),
  }
}

/** The string at `key` of a JSON object that is still being written, once it is whole. */
function writtenString(partial: string, key: string): string | undefined {
  const found = new RegExp(`"${key}"\\s*:\\s*("(?:[^"\\\\]|\\\\.)*")`, 's').exec(partial)
  return found ? (JSON.parse(found[1]) as string) : undefined
}

const parsed = (text: string) => {
  try {
    return JSON.parse(text) as Record<string, unknown>
  } catch {
    return undefined
  }
}

/** Follows the calls of one request. `text` is the page file as it stands with the edits heard so far. */
export class EditStream {
  text: string
  private readonly open = new Map<number, { written: string; told: boolean }>()

  constructor(text: string) {
    this.text = text
  }

  hear({ type, index = 0, content_block: block, delta }: StreamEvent): Heard[] {
    if (type === 'content_block_start' && block?.type === 'tool_use') {
      if (block.name !== 'Edit') return [{ kind: 'read' }]
      this.open.set(index, { written: '', told: false })
      return []
    }
    const call = this.open.get(index)
    if (!call) return []
    if (type === 'content_block_delta' && delta?.type === 'input_json_delta') {
      call.written += delta.partial_json ?? ''
      if (call.told) return []
      const old = writtenString(call.written, 'old_string')
      if (old === undefined) return []
      call.told = true
      return this.guess(old)
    }
    if (type !== 'content_block_stop') return []
    this.open.delete(index)
    const input = parsed(call.written) as { old_string?: string; new_string?: string; replace_all?: boolean } | undefined
    if (!input?.old_string || typeof input.new_string !== 'string') return []
    const { old_string: before, new_string: after } = input
    const parts = this.text.split(before)
    // Claude Code refuses the same: a text that is not there, or there more than once.
    if (parts.length < 2 || (parts.length > 2 && !input.replace_all)) return []
    const was = parsed(this.text)
    this.text = parts.join(after)
    const page = parsed(this.text)
    if (!page) return []
    return was ? [{ kind: 'on', on: changedOn(was, page) }, { kind: 'page', page }] : [{ kind: 'page', page }]
  }

  /** What replacing `old` may be about. The text around a change is part of it: what is locked is only that, never the change. */
  private guess(old: string): Heard[] {
    const at = this.text.indexOf(old)
    const page = parsed(this.text)
    if (at < 0 || !page) return []
    const { elements, fields } = placeOf(this.text, at, at + old.length)
    const overrides = (page.overrides ?? {}) as Record<string, { locked?: boolean } | undefined>
    const on = { elements: elements.filter((id) => !overrides[id]?.locked), fields }
    return on.elements.length || on.fields.length ? [{ kind: 'on', on }] : []
  }
}
