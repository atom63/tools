import { useI18n } from '../i18n/context'
import { tools } from '../tools'
import type { AxisPage } from '../page/types'
import { isSheet, isShape, isText, type PageElement } from './document'
import { shapeStyleOf } from './shapeStyles'

/** What an element is called in the lists: its words, its tool, the shape it is, or a sheet with the words on it (from the page's `sheets`). */
export function useElementName() {
  const { t, tool: localize } = useI18n()
  return (element: PageElement, sheets?: AxisPage['sheets']): string => {
    if (isText(element)) return element.text.replace(/\s+/g, ' ')
    if (isShape(element)) {
      if (element.acrylic) return t('page.acrylic.named', { kind: t(`page.acrylic.${element.acrylic.kind}`) })
      const style = shapeStyleOf(element.id)
      return style ? t(`page.shape.${style}`) : t('page.shape')
    }
    if (isSheet(element)) {
      const words = sheets?.[element.sheet]?.elements.find(isText)?.text.replace(/\s+/g, ' ')
      return words ? t('page.sheet.named', { words }) : t('page.sheet')
    }
    const tool = tools.find((item) => item.id === element.tool)
    return tool ? localize(tool).name : element.id
  }
}
