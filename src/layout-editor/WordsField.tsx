import { useState } from 'react'
import { TextareaField } from '../components/fields'
import { useI18n } from '../i18n/context'
import { patchElement } from './document'
import type { LayoutEditor } from './useLayoutEditor'

/** The words of a text element. A page has no empty text, so the field holds an emptied one until something is typed. */
export function WordsField({ id, editor: { edit }, element, text }: { id: string; editor: LayoutEditor; element: string; text: string }) {
  const { t } = useI18n()
  const [typed, setTyped] = useState<string>()
  return (
    <TextareaField
      id={id}
      label={t('page.words')}
      value={typed ?? text}
      onChange={(value) => {
        setTyped(value.trim() ? undefined : value)
        if (value.trim()) edit((now) => patchElement(now, element, { text: value }), `${element}:text`)
      }}
    />
  )
}
