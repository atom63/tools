import type { Page } from 'playwright'

/**
 * The studio's type scale: the design system's text roles it uses, each with its weights. A role sets size, line height
 * and weight together (`@apply text-subhead-strong`), so text of one job looks the same on every screen.
 * `verify:craft` holds the stylesheets to it, `typeOnRoles` what is drawn.
 */
export const TYPE_ROLES: Record<string, readonly number[]> = {
  /** The title of a page. */
  'title-3': [600],
  /** The title of a group on a page. */
  headline: [600],
  /** Text with no role of its own, and a row on a phone. */
  body: [400, 500, 600],
  /** The design system's form labels and fields, at their default size. */
  callout: [400, 500],
  /** Panels: titles 600, group titles and buttons 500, names and sentences 400. */
  subhead: [400, 500, 600],
  /** Rows, notes and captions. */
  footnote: [400, 500],
  'caption-1': [400, 500],
  /** Readings of a timeline and of a picture. */
  'caption-2': [400, 500],
}

/** Drawn, not written: the page itself, pictures of type, and what only a screen reader meets. */
const NOT_TEXT = 'svg, script, style, .visually-hidden, .layout-canvas__art, .home-tile__picture, .chooser__face'
/** Parts whose line height is the design system's own, most of them one line high: only size and weight are compared. */
const CONTROLS = 'button, [data-slot^="button"], input, textarea, select, kbd, label, [role="button"], [role="combobox"], [role="tab"], [role="option"], [role="menuitem"], [role="radio"], [data-slot="badge"], [data-slot^="breadcrumb"], [data-slot^="alert"], [data-slot^="item"], [data-slot^="command"], [data-sonner-toaster], [data-slot="tooltip-popup"], [data-slot^="property-row"]'

/** Fails when visible text is off the type scale. Sizes are read from the page's own tokens, so a phone is held to the phone's. */
export async function typeOnRoles(page: Page, where: string) {
  const odd = await page.evaluate(
    ({ roles, notText, controls }) => {
      const probe = document.createElement('span')
      ;(document.querySelector('.studio-theme') ?? document.body).append(probe)
      const steps = Object.entries(roles).map(([role, weights]) => {
        probe.style.cssText = `font-size: var(--a63-type-${role}-font-size); line-height: var(--a63-type-${role}-line-height)`
        const { fontSize, lineHeight } = getComputedStyle(probe)
        return { size: parseFloat(fontSize), line: parseFloat(lineHeight), weights }
      })
      probe.remove()
      const found = new Set<string>()
      for (const element of document.querySelectorAll<HTMLElement>('body *')) {
        if (element.closest(notText) || !element.checkVisibility() || element.getBoundingClientRect().width < 2) continue
        const words = [...element.childNodes].map((node) => (node.nodeType === Node.TEXT_NODE ? node.textContent?.trim() : '')).join('') || (element.matches('input:not([type="range"], [type="checkbox"], [type="radio"], [type="file"]), textarea') ? (element as HTMLInputElement).value || (element as HTMLInputElement).placeholder : '')
        if (!words) continue
        const style = getComputedStyle(element)
        const [size, line, weight] = [parseFloat(style.fontSize), parseFloat(style.lineHeight), Number(style.fontWeight)]
        const oneLine = !!element.closest(controls)
        if (steps.some((step) => Math.abs(step.size - size) < 0.1 && step.weights.includes(weight) && (oneLine || Math.abs(step.line - line) < 0.1))) continue
        found.add(`"${words.slice(0, 24)}" ${size}/${line} ${weight} (.${element.className || element.parentElement?.className})`)
      }
      return [...found]
    },
    { roles: TYPE_ROLES, notText: NOT_TEXT, controls: CONTROLS },
  )
  if (odd.length) throw new Error(`${where}: text off the type scale (scripts/typeRoles.ts):\n  ${odd.join('\n  ')}`)
}
