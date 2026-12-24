import { ScrollArea } from '@atom63/ui-react'
import { useI18n } from '../../i18n/context'
import type { ReactNode } from 'react'

/** The editor's first stage: what goes in (`ToolInputs`: the photo, with its crop and mask, and the text inputs). */
export function InputColumn({ children }: { children: ReactNode }) {
  const { t: tr } = useI18n()
  return (
    <section className="editor-column input-column" aria-label={tr('editor.input')}>
      <ScrollArea className="editor-scroll">
        <div className="inspector-bar">
          <h2 className="inspector-bar__title">{tr('editor.input')}</h2>
        </div>
        <div className="control-rail">
          {children}
        </div>
      </ScrollArea>
    </section>
  )
}
