import { Kbd, Tooltip, TooltipPopup, TooltipTrigger } from '@atom63/ui-react'
import type { ReactElement, ReactNode } from 'react'

/**
 * A DS Tooltip on an icon-only control: the control keeps its own accessible name, and the tooltip
 * repeats it for sighted pointer and keyboard users, with the keyboard shortcut when it has one.
 */
export function Hint({ label, keys, children }: { label: ReactNode; keys?: string; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipPopup>
        <span className="hint">
          {label}
          {keys ? <Kbd>{keys}</Kbd> : null}
        </span>
      </TooltipPopup>
    </Tooltip>
  )
}
