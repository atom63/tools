import { configName, type WorkspaceEntry } from './api'

export interface Group {
  /** The page the versions are of; missing for those that stand alone. */
  name?: string
  items: { entry: WorkspaceEntry; /** What sets it apart in the group: `v3 › v1` was made from `v3`. */ label: string }[]
}

/** `dark-v3-v1` is a version of `dark-v3`, which is one of `dark`. */
const VERSION = /(-v\d+)+$/

/**
 * The files of a folder, given newest first: versions of one page together, in the order they came from each other,
 * and those without versions as one group. The group that changed last comes first.
 */
export function groupsOf(entries: WorkspaceEntry[]): Group[] {
  const families = new Map<string, WorkspaceEntry[]>()
  for (const entry of entries) {
    const stem = entry.path.replace(/\.axis\.json$/, '').replace(VERSION, '')
    families.set(stem, [...(families.get(stem) ?? []), entry])
  }
  const alone: Group = { items: [] }
  const groups: Group[] = []
  for (const [stem, family] of families) {
    if (family.length < 2) {
      if (!alone.items.length) groups.push(alone)
      alone.items.push({ entry: family[0], label: configName(family[0].path) })
      continue
    }
    const items = family
      .map((entry) => ({ entry, label: entry.path.slice(stem.length + 1).replace(/\.?axis\.json$/, '').replaceAll('-', ' › ') || configName(entry.path) }))
      .sort((a, b) => configName(a.entry.path).localeCompare(configName(b.entry.path), 'en', { numeric: true }))
    groups.push({ name: stem, items })
  }
  return groups
}
