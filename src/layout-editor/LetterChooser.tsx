import { Button, Popover, PopoverContent, PopoverTrigger, ToggleGroup, ToggleGroupItem } from '@atom63/ui-react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { ValueTrack } from '../components/ValueTrack'
import { useI18n } from '../i18n/context'
import { LETTER_MOVES, LETTER_ORDERS, LETTER_PRESET_IDS, LETTER_UNITS, presetOf, presetStyle, type LetterMove, type LetterPreset, type LetterStyle, type Way } from '../motion/letters'

interface LetterChooserProps {
  way: Way
  /** How the text comes or goes now; none while it moves as one block. */
  value?: LetterStyle
  onPreset: (style: LetterStyle) => void
  onMove: (move: LetterMove) => void
  onChange: (changes: Partial<LetterStyle>) => void
  /** Plays a choice on the page while it is pointed at; with nothing it ends. */
  onLook: (move?: LetterMove, changes?: Partial<LetterStyle>) => void
}

/** Text that comes or goes in pieces: the ways most used, ready to press, and under them what each piece does, and once that is chosen, what a piece is, their order and how closely they follow. */
export function LetterChooser({ way, value, onPreset, onMove, onChange, onLook }: LetterChooserProps) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const preset = value && presetOf(value, way)
  const name = preset ? t(`page.letters.preset.${preset}.${way}`) : value ? t(`page.letters.${value.move}.${way}`) : undefined
  const [own, setOwn] = useState(false)
  /** What a hand has set stays in sight. */
  const adjusting = own || (!!value && !preset)

  function choice<K extends 'by' | 'order'>(key: K, options: readonly LetterStyle[K][]) {
    return (
      <div className="curve-chooser__level">
        <span className="control-row__label">{t(`page.letters.${key}`)}</span>
        <ToggleGroup variant="ghost" size="sm" aria-label={t(`page.letters.${key}`)} value={value ? [value[key]] : []} onValueChange={([next]) => next && onChange({ [key]: next })} onPointerLeave={() => onLook()}>
          {options.map((option) => (
            <ToggleGroupItem key={option} value={option} onPointerEnter={() => onLook(undefined, { [key]: option })}>
              {t(`page.letters.${key}.${option}` as Parameters<typeof t>[0])}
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
        if (!next) onLook()
      }}
    >
      <PopoverTrigger render={<Button variant="ghost" tone={value ? undefined : 'muted'} size="sm" className="letter-chooser" data-on={value ? '' : undefined} aria-label={name ? `${t('page.letters')}: ${name}` : t('page.letters')} />}>
        {name ? `${t('page.letters')} · ${name}` : t('page.letters')}
        <ChevronDown className="chooser__mark" aria-hidden />
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="letter-chooser__panel">
        <div className="curve-chooser__levels">
          <ToggleGroup variant="ghost" size="sm" className="letter-chooser__moves" aria-label={t('page.letters.presets')} value={preset ? [preset] : []} onValueChange={([next]) => next && onPreset(presetStyle(next as LetterPreset, way))} onPointerLeave={() => onLook()}>
            {LETTER_PRESET_IDS.map((id) => (
              <ToggleGroupItem key={id} value={id} onPointerEnter={() => onLook(undefined, presetStyle(id, way))}>
                {t(`page.letters.preset.${id}.${way}`)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <Button variant="ghost" tone="muted" size="sm" className="letter-chooser__more" aria-expanded={adjusting} disabled={!!value && !preset} onClick={() => setOwn(!own)}>
            <ChevronRight aria-hidden />
            {t('page.letters.own')}
          </Button>
          {adjusting ? (
            <ToggleGroup variant="ghost" size="sm" className="letter-chooser__moves" aria-label={t('page.letters')} value={value ? [value.move] : []} onValueChange={([next]) => next && onMove(next as LetterMove)} onPointerLeave={() => onLook()}>
              {LETTER_MOVES.map((move) => (
                <ToggleGroupItem key={move} value={move} onPointerEnter={() => onLook(move)}>
                  {t(`page.letters.${move}.${way}`)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          ) : null}
          {adjusting && value ? choice('by', LETTER_UNITS) : null}
          {adjusting && value ? choice('order', LETTER_ORDERS) : null}
          {adjusting && value && value.move !== 'type' ? (
            <ValueTrack id="page-letters-stagger" name={t('page.letters.stagger')} description={t('page.letters.staggerHint')} label={t('page.letters.stagger')} value={value.stagger} min={0} max={1} step={0.05} format={(share) => `${Math.round(share * 100)}%`} onChange={(stagger) => onChange({ stagger })} />
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  )
}
