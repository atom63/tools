import { Button } from '@atom63/ui-react'
import type { LucideIcon } from 'lucide-react'
import { Preferences } from './Preferences'

/** Of the rail, in every page that has one: the columns after it start at the same place. */
export const RAIL_WIDTH = '5rem'

interface StudioRailProps<Id extends string> {
  items: readonly { id: Id; label: string; icon: LucideIcon }[]
  /** The part of the page that is open or in view. */
  current?: Id
  /** The items open and close a panel, so they are pressed or not; else they say where the page is. */
  toggles?: boolean
  onPick: (id: Id) => void
}

/** The window's first column, the same on home and in the editor: the parts of the page, and the interface's settings at its foot. */
export function StudioRail<Id extends string>({ items, current, toggles, onPick }: StudioRailProps<Id>) {
  return (
    <div className="studio-rail" data-a63-ground="base">
      {items.map(({ id, label, icon: Icon }) => {
        const on = id === current
        return (
          <Button
            key={id}
            variant={on ? 'secondary' : 'ghost'}
            tone={on ? undefined : 'muted'}
            size="tile"
            className="studio-rail__item"
            aria-pressed={toggles ? on : undefined}
            aria-current={!toggles && on ? 'location' : undefined}
            onClick={() => onPick(id)}
          >
            <Icon aria-hidden />
            {label}
          </Button>
        )
      })}
      <div className="studio-rail__foot">
        <Preferences />
      </div>
    </div>
  )
}
