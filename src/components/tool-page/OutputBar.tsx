import type { ReactNode } from 'react'
import { useI18n } from '../../i18n/context'
import type { ToolSession } from '../../hooks/useToolSession'
import { SeparationControls, SeparationSwitch } from './SeparationControls'
import { RatioField } from './RatioField'

interface OutputBarProps {
  session: ToolSession
  seedBar: ReactNode
  timeline: ReactNode
}

/** The editor's last stage, along the bottom: what comes out (its size and seed), then how it moves. */
export function OutputBar({ session, seedBar, timeline }: OutputBarProps) {
  const { t: tr } = useI18n()
  return (
    <div className="output-bar">
      <div className="output-bar__row">
        <h2 className="output-bar__title">{tr('editor.output')}</h2>
        <RatioField session={session} bare />
        {seedBar}
        <SeparationSwitch session={session} />
      </div>
      <SeparationControls session={session} />
      <div className="editor-timeline">{timeline}</div>
    </div>
  )
}
