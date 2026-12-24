import { Button, Popover, PopoverContent, PopoverTrigger, ToggleGroup, ToggleGroupItem } from '@atom63/ui-react'
import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { useI18n } from '../i18n/context'
import { applyEase, curveOf, easeOf, SHAPES, STRENGTHS, type Ease, type Shape, type Strength } from '../motion/curves'

/** A curve drawn small; a spring has the room above to pass its end. */
export function CurveIcon({ ease }: { ease: Ease }) {
  const points = Array.from({ length: 41 }, (_, i) => `${(2 + i * 0.4).toFixed(1)} ${(14 - applyEase(ease, i / 40) * 10).toFixed(2)}`)
  return (
    <svg className="curve-icon" viewBox="0 0 20 16" aria-hidden>
      <path d={ease === 'step' ? 'M2 14H18V4' : `M${points.join('L')}`} />
    </svg>
  )
}

interface CurveChooserProps {
  value: Ease
  onChange: (ease: Ease) => void
  /** Shows a curve on the page while it is pointed at; `undefined` ends it. */
  onLook: (ease?: Ease) => void
}

/** The one curve everything on the page moves along: its shape, and under it how hard it brakes. */
export function CurveChooser({ value, onChange, onLook }: CurveChooserProps) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const { shape, strength } = curveOf(value)
  // A curve without a strength goes back to an easing at the strength it is read by.
  const kept: Strength = strength ?? 'cubic'
  const nameOf = (ease: Ease) => {
    const curve = curveOf(ease)
    return [t(`ease.${curve.shape}`), curve.strength && t(`ease.strength.${curve.strength}`)].filter(Boolean).join(' · ')
  }

  function group<T extends Shape | Strength>(label: string, options: readonly T[], current: T | undefined, easeFor: (option: T) => Ease, named: (option: T) => string) {
    return (
      <div className="curve-chooser__level">
        <span className="control-row__label">{label}</span>
        <ToggleGroup variant="ghost" size="sm" aria-label={label} value={current ? [current] : []} onValueChange={([next]) => next && onChange(easeFor(next as T))}>
          {options.map((option) => (
            <ToggleGroupItem key={option} value={option} className="curve-chooser__option" onPointerEnter={() => onLook(easeFor(option))}>
              <span className="curve-chooser__look">
                <CurveIcon ease={easeFor(option)} />
                {named(option)}
              </span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
    )
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) onLook(undefined)
      }}
    >
      <PopoverTrigger render={<Button variant="ghost" tone="muted" size="sm" className="curve-chooser" aria-label={`${t('page.motion.curve')}: ${nameOf(value)}`} />}>
        <CurveIcon ease={value} />
        {strength ? t(`ease.strength.${strength}`) : t(`ease.${shape}`)}
        <ChevronDown className="chooser__mark" aria-hidden />
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="curve-chooser__panel">
        <div className="curve-chooser__levels" onPointerLeave={() => onLook(undefined)}>
          {group(t('page.motion.curve'), SHAPES, shape, (option) => easeOf(option, kept), (option) => t(`ease.${option}`))}
          {strength ? group(t('ease.strength'), STRENGTHS, strength, (option) => easeOf(shape, option), (option) => t(`ease.strength.${option}`)) : null}
        </div>
      </PopoverContent>
    </Popover>
  )
}
