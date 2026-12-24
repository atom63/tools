/** The DOM id of a parameter's control, so the editor outline can find it. */
export function controlId(id: string) {
  return `param-${id.replace(/[^a-z0-9]+/gi, '-')}`
}
