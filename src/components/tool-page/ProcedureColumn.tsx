import { Button, Collapsible, CollapsibleContent, CollapsibleIndicator, CollapsibleTrigger, ScrollArea } from '@atom63/ui-react'
import type { ReactNode } from 'react'
import { useI18n } from '../../i18n/context'
import { useRememberedFlag } from '../../hooks/useRememberedFlag'
import type { ToolSession } from '../../hooks/useToolSession'
import { picturePresets } from '../../layout-editor/libraryTabs'
import { FieldRows } from '../fieldRows'
import { PresetCards } from './PresetCards'

interface ProcedureColumnProps {
  session: ToolSession
  parameters: ReactNode
}

/**
 * The editor's middle stage, named after the procedure: its presets (folded, remembered) and
 * its parameters. Parameter descriptions show on
 * hover or focus only.
 */
export function ProcedureColumn({ session, parameters }: ProcedureColumnProps) {
  const { t: tr } = useI18n()
  const { tool } = session
  const [presetsOpen, setPresetsOpen] = useRememberedFlag('axis-studio:presets-open', true)
  const title = tr('editor.procedure', { name: tool.name })
  return (
    <section className="editor-column procedure-column" aria-label={title}>
      <ScrollArea className="editor-scroll">
        <div className="inspector-bar">
          <h2 className="inspector-bar__title">{title}</h2>
        </div>
        <div className="step-pane">
          <Collapsible className="inspector-presets" open={presetsOpen} onOpenChange={setPresetsOpen}>
            <CollapsibleTrigger render={<Button variant="ghost" tone="muted" size="sm" edge="both" className="inspector-presets__trigger" />}>
              {tr('inspector.presets', { count: picturePresets(tool).length })}
              <CollapsibleIndicator className="inspector-presets__indicator" />
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="control-rail step-pane__presets">
                <PresetCards session={session} />
              </div>
            </CollapsibleContent>
          </Collapsible>
          <FieldRows value>{parameters}</FieldRows>
        </div>
      </ScrollArea>
    </section>
  )
}
