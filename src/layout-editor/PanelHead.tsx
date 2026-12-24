import type { ReactElement } from 'react'
import { Action } from './rows'

/** The bar a side panel opens with, in line with the bar over the page: what the panel shows, and its close. */
export function PanelHead({ title, close, onClose, children }: { title: string; close: string; onClose: () => void; children: ReactElement }) {
  return (
    <div className="inspector-bar">
      <h2 className="inspector-bar__title">{title}</h2>
      <Action label={close} onClick={onClose}>
        {children}
      </Action>
    </div>
  )
}
