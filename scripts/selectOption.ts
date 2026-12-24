import type { Page } from 'playwright'

/** Picks `value` in the choice with `id`: a press where its options stand side by side, else its list is opened first. */
export async function selectOption(page: Page, id: string, value: string) {
  const choice = page.locator(`#${id}`)
  const shown = choice.locator(`button[data-value='${value}']`)
  await choice.waitFor({ state: 'visible' })
  if (await shown.count()) return shown.click()
  await choice.click()
  // Only the open popup's option: a closed Select can keep its items mounted (hidden) with the same values.
  const option = page.locator(`[role='option'][data-value='${value}']:visible`)
  await option.waitFor({ state: 'visible' })
  await option.click()
  await option.waitFor({ state: 'detached' }).catch(() => undefined)
}
