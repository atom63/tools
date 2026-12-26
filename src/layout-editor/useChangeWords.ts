import { useI18n } from '../i18n/context'
import type { MessageKey } from '../i18n/messages/zh'
import type { AxisPage } from '../page/types'
import type { PageChange } from './pageChanges'
import { useElementName } from './useElementName'

/** Puts what is different between two pages into words; `bare` leaves out which element it is, where that was just said. */
export function useChangeWords() {
  const { t, text } = useI18n()
  const elementName = useElementName()
  return (change: PageChange, { before, after }: { before: AxisPage; after: AxisPage }, bare = false) => {
    const list = (words: string[]) => words.join(t('agent.list'))
    if (change.kind === 'field') {
      const name = t(`agent.field.${change.field}` as MessageKey)
      const kind = (value: unknown) => {
        if (value === undefined) return undefined
        if (typeof value === 'string') return change.field === 'canvas' ? value : undefined
        const of = (value as { kind?: unknown }).kind
        return typeof of === 'string' ? text(`page.${change.field}.${of}`, '') || undefined : undefined
      }
      const [from, to] = [kind(change.from), kind(change.to)]
      if (change.to === undefined) return t('agent.change.off', { name })
      if (to && to !== from) return t('agent.change.to', { name, to })
      return t('agent.change.field', { name })
    }
    const name = elementName(change.element, (change.kind === 'removed' ? before : after).sheets)
    if (change.kind !== 'element') return t(`agent.change.${change.kind}`, { name })
    const words = change.what.map((what) => (what === 'size' && change.sizes ? t('agent.change.sizes', { from: change.sizes[0], to: change.sizes[1] }) : t(`agent.change.${what}`)))
    if (bare) return list(words)
    return t('agent.change.element', { name, what: list(words) })
  }
}
