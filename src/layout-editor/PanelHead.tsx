import type { ReactElement, ReactNode } from 'react'
import { Action } from './rows'

/** The bar a side panel opens with, in line with the bar over the page: what the panel shows, and its close. */
export function PanelHead({ title, close, onClose, action, children }: { title: string; close: string; onClose: () => void; /** Before the close. */ action?: ReactNode; children: ReactElement }) {
  return (
    <div className="inspector-bar">
      <h2 className="inspector-bar__title">{title}</h2>
      <div className="inspector-bar__end">
        {action}
        <Action label={close} onClick={onClose}>
          {children}
        </Action>
      </div>
    </div>
  )
}
