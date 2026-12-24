import {
  Field,
  FieldDescription,
  FieldLabel,
  Input,
  PropertyRow,
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
  Slider,
  Switch,
  Textarea,
  ToggleGroup,
  ToggleGroupItem,
} from '@atom63/ui-react'
import { useState, type ChangeEvent, type CompositionEvent, type CSSProperties, type ReactNode } from 'react'
import { Hint } from './Hint'
import { ControlRow } from './ControlRow'
import { useFieldRows } from './fieldRows'
import { ValueTrack } from './ValueTrack'

/**
 * The studio's labelled controls, composed from Atom63 parts: a Field (disabled state and
 * description) holding a PropertyRow (label, value readout, keyframe action) and the DS Select,
 * Slider, Input or Switch. Sliders stay neutral; the accent is kept for the main action.
 * In a desktop inspector (`FieldRows`) each is one row of a block instead: a number is a track as wide as the
 * row, and a few options stand side by side.
 */

export interface SelectOption {
  value: string
  label: string
  /** Colours shown before the label, such as a palette's ground, ink and accent. */
  swatch?: string[]
}

function OptionLabel({ option }: { option?: SelectOption }) {
  if (!option?.swatch) return option?.label
  return (
    <span className="studio-swatched">
      <span className="studio-swatch" aria-hidden>
        {option.swatch.map((color, index) => (
          // eslint-disable-next-line atom63/no-inline-style -- an artwork colour, as a custom property
          <span key={index} style={{ '--swatch': color } as CSSProperties} />
        ))}
      </span>
      {option.label}
    </span>
  )
}

interface SelectFieldProps {
  id: string
  label: ReactNode
  value: string
  options: SelectOption[]
  onChange: (value: string) => void
  disabled?: boolean
  description?: ReactNode
  className?: string
  /** A small control beside the label, such as the keyframe button. */
  action?: ReactNode
  /** Only the select, named for assistive tech by its label: for compact bars like the timeline's. */
  bare?: boolean
  /** Off for a select low on the screen: the list then opens above or below the trigger, inside the viewport. */
  alignItemWithTrigger?: boolean
}

/** A description a control can carry itself: in a row it only shows as a tooltip. */
const said = (description: ReactNode) => (typeof description === 'string' ? description : undefined)

/** The most options that stand side by side, and the characters a row or a line of its own has room for beside them. */
const SHOWN = 4
const ROOM = { row: 40, line: 44 }
/** The characters an option's own margins are worth. */
const ITEM = 3
const lengthOf = (text: string) => Array.from(text).reduce((sum, char) => sum + (char > '\u2e7f' ? 2 : 1), 0)

/** How a choice is laid out in a row: every option beside the label or under it, or a list that opens. */
function choiceLayout(label: ReactNode, options: SelectOption[]): 'row' | 'line' | 'list' {
  if (options.length > SHOWN || options.some(({ swatch }) => swatch)) return 'list'
  const wide = options.reduce((sum, option) => sum + lengthOf(option.label) + ITEM, 0)
  if (wide + (typeof label === 'string' ? lengthOf(label) : ROOM.row) + ITEM <= ROOM.row) return 'row'
  return wide <= ROOM.line ? 'line' : 'list'
}

export function SelectField({ id, label, value, options, onChange, disabled, description, className, action, bare, alignItemWithTrigger }: SelectFieldProps) {
  const rows = useFieldRows()
  const list = (variant?: 'ghost') => (
    <Select items={options} value={value} disabled={disabled} onValueChange={(next) => next != null && onChange(String(next))}>
      <SelectTrigger id={id} aria-description={rows ? said(description) : undefined} size="sm" variant={variant} aria-label={bare && typeof label === 'string' ? label : undefined}>
        <SelectValue>{(chosen: string) => <OptionLabel option={options.find((option) => option.value === chosen)} />}</SelectValue>
      </SelectTrigger>
      <SelectPopup alignItemWithTrigger={alignItemWithTrigger}>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value} data-value={option.value}>
            <OptionLabel option={option} />
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  )
  if (bare)
    return (
      <Field className={['studio-field', className].filter(Boolean).join(' ')} disabled={disabled}>
        {list()}
      </Field>
    )
  if (rows) {
    const layout = choiceLayout(label, options)
    return (
      <ControlRow label={label} labelFor={layout === 'list' ? id : undefined} hint={description} action={action} stacked={layout === 'line'} className={className}>
        {layout === 'list' ? (
          list('ghost')
        ) : (
          <ToggleGroup id={id} variant="ghost" size="sm" className="control-row__options" aria-label={typeof label === 'string' ? label : undefined} aria-description={said(description)} disabled={disabled} value={[value]} onValueChange={([next]) => next && onChange(String(next))}>
            {options.map((option) => (
              <ToggleGroupItem key={option.value} className="control-row__option" value={option.value} data-value={option.value}>
                {option.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
      </ControlRow>
    )
  }
  return (
    <Field className={['studio-field', className].filter(Boolean).join(' ')} disabled={disabled}>
      <PropertyRow label={label} labelFor={id} actions={action} size="sm" disabled={disabled}>
        {list()}
      </PropertyRow>
      {description ? <FieldDescription>{description}</FieldDescription> : null}
    </Field>
  )
}

interface SliderFieldProps {
  id: string
  label: ReactNode
  /** The accessible name of the thumb, when `label` is not plain text. */
  name: string
  value: number
  min: number
  max: number
  step: number
  onChange: (value: number) => void
  format?: (value: number) => string
  disabled?: boolean
  icon?: ReactNode
  /** A small control beside the value, such as the keyframe button. */
  action?: ReactNode
  /** One line under the slider on what it does. */
  description?: ReactNode
  /** Where a double click on the row puts it back. */
  home?: number
}

export function SliderField({ id, label, name, value, min, max, step, onChange, format, disabled, icon, action, description, home }: SliderFieldProps) {
  const rows = useFieldRows()
  if (rows)
    return (
      <div className="control-row control-row--track">
        <ValueTrack id={id} name={name} description={said(description)} label={description ? <Hint label={description}><span>{label}</span></Hint> : label} value={value} min={min} max={max} step={step} home={home} format={format} disabled={disabled} action={action} onChange={onChange} />
      </div>
    )
  return (
    <Field className="studio-field studio-slider" disabled={disabled}>
      <PropertyRow label={label} icon={icon} value={format ? format(value) : String(value)} actions={action} size="sm" disabled={disabled}>
        <Slider
          id={id}
          tone="neutral"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          getThumbAriaLabel={() => name}
          onValueChange={(next) => onChange(next)}
        />
      </PropertyRow>
      {description ? <FieldDescription>{description}</FieldDescription> : null}
    </Field>
  )
}

/**
 * A text control's value and handlers. While an input method composes (pinyin on its way to a character), the
 * control keeps what is typed to itself: a caller that trims to a length would cut the letters under the hand.
 */
function useComposedText<T extends HTMLInputElement | HTMLTextAreaElement>(value: string | number, onChange: (value: string) => void) {
  const [composing, setComposing] = useState<string>()
  return {
    value: composing ?? value,
    onChange: (event: ChangeEvent<T>) => {
      const next = event.currentTarget.value
      if ((event.nativeEvent as InputEvent).isComposing) setComposing(next)
      else {
        setComposing(undefined)
        onChange(next)
      }
    },
    onCompositionEnd: (event: CompositionEvent<T>) => {
      setComposing(undefined)
      onChange(event.currentTarget.value)
    },
  }
}

interface TextFieldProps {
  id: string
  label: ReactNode
  value: string | number
  onChange: (value: string) => void
  type?: 'text' | 'number'
  min?: number
  className?: string
  action?: ReactNode
  description?: ReactNode
}

export function TextField({ id, label, value, onChange, type = 'text', min, className, action, description }: TextFieldProps) {
  const rows = useFieldRows()
  const text = useComposedText<HTMLInputElement>(value, onChange)
  if (rows)
    return (
      <ControlRow label={label} labelFor={id} hint={description} action={action}>
        <Input id={id} className={['control-row__text', className].filter(Boolean).join(' ')} aria-description={said(description)} variant="plain" size="sm" type={type} min={min} {...text} />
      </ControlRow>
    )
  return (
    <Field className="studio-field">
      <PropertyRow label={label} labelFor={id} actions={action} size="sm">
        <Input id={id} className={className} size="sm" type={type} min={min} {...text} />
      </PropertyRow>
      {description ? <FieldDescription>{description}</FieldDescription> : null}
    </Field>
  )
}

interface SwitchFieldProps {
  id: string
  label: ReactNode
  checked: boolean
  onChange: (checked: boolean) => void
  description?: ReactNode
}

export function SwitchField({ id, label, checked, onChange, description }: SwitchFieldProps) {
  const rows = useFieldRows()
  const control = <Switch id={id} aria-description={rows ? said(description) : undefined} size="sm" checked={checked} onCheckedChange={(next) => onChange(next)} />
  if (rows)
    return (
      <ControlRow label={label} labelFor={id} hint={description} className="control-row--switch">
        {control}
      </ControlRow>
    )
  return (
    <Field className="studio-field studio-switch" orientation="horizontal">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {control}
      {description ? <FieldDescription className="studio-switch__hint">{description}</FieldDescription> : null}
    </Field>
  )
}

interface TextareaFieldProps {
  id: string
  label: ReactNode
  value: string
  onChange: (value: string) => void
  maxRows?: number
}

export function TextareaField({ id, label, value, onChange, maxRows = 6 }: TextareaFieldProps) {
  const rows = useFieldRows()
  const text = useComposedText<HTMLTextAreaElement>(value, onChange)
  if (rows)
    return (
      <ControlRow label={label} labelFor={id} stacked>
        <Textarea id={id} className="control-row__lines" variant="plain" size="sm" rows={2} maxRows={maxRows} {...text} />
      </ControlRow>
    )
  return (
    <Field className="studio-field">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Textarea id={id} size="sm" rows={3} maxRows={maxRows} {...text} />
    </Field>
  )
}
