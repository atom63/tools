import { Button, Popover, PopoverContent, PopoverTrigger, ToggleGroup, ToggleGroupItem } from '@atom63/ui-react'
import { ChevronDown } from 'lucide-react'
import { useRef, useState, type FocusEvent, type ReactNode } from 'react'

interface ChooserProps {
  id: string
  label: string
  value: string
  /** The choice in words, for assistive tech. */
  named: string
  /** The choice as the button shows it. */
  children: ReactNode
  options: { value: string; label: string; look: ReactNode; disabled?: boolean }[]
  /** Tiles to pick by looking, or a list of names. */
  as: 'tiles' | 'list'
  /** Shows a choice on the page while it is pointed at; `undefined` ends it. */
  onPreview: (value?: string) => void
  onChange: (value: string) => void
  /** Drawn as a button of the parameter bar; in a row it is only its value. */
  boxed?: boolean
}

/** A choice made by looking: what is pointed at shows on the page, a press keeps it. */
export function Chooser({ id, label, value, named, children, options, as, onPreview, onChange, boxed }: ChooserProps) {
  const [open, setOpen] = useState(false)
  const current = useRef<HTMLDivElement>(null)
  const show = (next?: string) => onPreview(next === value ? undefined : next)
  function toggle(next: boolean) {
    setOpen(next)
    if (!next) onPreview(undefined)
  }
  /** Moving through the choices by key shows them too; only arriving at them does not. */
  function onFocus({ currentTarget, relatedTarget, target }: FocusEvent<HTMLElement>) {
    if (relatedTarget instanceof Node && currentTarget.contains(relatedTarget)) show(target.closest('[data-value]')?.getAttribute('data-value') ?? undefined)
  }
  return (
    <Popover open={open} onOpenChange={toggle}>
      <PopoverTrigger render={<Button id={id} variant={boxed ? 'outline' : 'ghost'} size="sm" className="chooser" aria-label={`${label}: ${named}`} />}>
        {children}
        <ChevronDown className="chooser__mark" aria-hidden />
      </PopoverTrigger>
      <PopoverContent side={boxed ? 'bottom' : 'left'} align="start" className="chooser__panel" data-as={as} initialFocus={() => current.current?.querySelector<HTMLElement>('[aria-pressed="true"]') ?? true}>
        <div ref={current} onPointerLeave={() => show()}>
          <ToggleGroup
            variant="ghost"
            size="sm"
            orientation={as === 'list' ? 'vertical' : 'horizontal'}
            className="chooser__options"
            aria-label={label}
            value={[value]}
            onFocus={onFocus}
            onValueChange={([next]) => {
              if (next) onChange(String(next))
              toggle(false)
            }}
          >
            {options.map((option) => (
              <ToggleGroupItem key={option.value} value={option.value} data-value={option.value} disabled={option.disabled} className="chooser__option" aria-label={option.label} onPointerEnter={() => show(option.disabled ? undefined : option.value)}>
                {option.look}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      </PopoverContent>
    </Popover>
  )
}
