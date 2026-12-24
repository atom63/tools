import { Button, Popover, PopoverContent, PopoverTrigger, ToggleGroup, ToggleGroupItem } from '@atom63/ui-react'
import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { useI18n } from '../i18n/context'
import type { Way } from '../motion/letters'
import { EDGES, type Edge } from '../shape/warp'

interface EdgeChooserProps {
  way: Way
  /** The edge the shape opens from or closes onto now; none while it comes or goes another way. */
  value?: Edge
  onChoose: (edge: Edge) => void
  /** Plays a choice on the page while it is pointed at; with nothing it ends. */
  onLook: (edge?: Edge) => void
}

/** A shape that opens from one of its edges, like a shadow growing from the feet, or closes onto it. */
export function EdgeChooser({ way, value, onChoose, onLook }: EdgeChooserProps) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const label = t(`page.opens.${way}`)
  const name = value ? t(`page.opens.${value}.${way}`) : label
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) onLook()
      }}
    >
      <PopoverTrigger render={<Button variant="ghost" tone={value ? undefined : 'muted'} size="sm" className="letter-chooser" data-on={value ? '' : undefined} aria-label={value ? `${label}: ${name}` : label} />}>
        {name}
        <ChevronDown className="chooser__mark" aria-hidden />
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="letter-chooser__panel" data-narrow>
        <ToggleGroup variant="ghost" size="sm" className="letter-chooser__moves" aria-label={label} value={value ? [value] : []} onValueChange={([next]) => next && onChoose(next as Edge)} onPointerLeave={() => onLook()}>
          {EDGES.map((edge) => (
            <ToggleGroupItem key={edge} value={edge} onPointerEnter={() => onLook(edge)}>
              {t(`page.opens.${edge}.${way}`)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </PopoverContent>
    </Popover>
  )
}
