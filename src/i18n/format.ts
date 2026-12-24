/** Fills `{name}` placeholders. A placeholder with no value stays as it is, so a gap is visible. */
export function format(template: string, vars?: Record<string, string | number>) {
  if (!vars) return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match))
}

/** Placeholder names in a template, for the dictionary check. */
export function placeholders(template: string) {
  return [...template.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort()
}
