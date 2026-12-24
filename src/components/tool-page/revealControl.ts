/** Brings a control (by DOM id) into view and focuses it. */
export function revealControl(domId: string) {
  const control = document.getElementById(domId)
  const field = control?.closest('[data-slot="field"], .studio-field, .image-input') ?? control
  field?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  control?.focus({ preventScroll: true })
  // A slider's id is on its root: focus the thumb inside it.
  control?.querySelector<HTMLElement>('[role="slider"], input, [aria-pressed="true"]')?.focus({ preventScroll: true })
}
