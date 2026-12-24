import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@atom63/ui-react'
import type { PersonalizationState } from '@atom63/ui-react/theme'
import { Palette } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n/context'
import { DEFAULT_APPEARANCE, usePersonalization } from '../hooks/usePersonalization'
import { Hint } from './Hint'

const MODES = ['dark', 'light', 'system'] as const
const TYPE_SCALES = ['compact', 'normal', 'comfortable', 'large'] as const

/**
 * Appearance: colour mode and type size, from one icon in the bar or with ⌘, / Ctrl+,.
 * Everything else on the personalization controller stays at the studio's defaults.
 */
export function AppearanceMenu({ className }: { className?: string }) {
  const controller = usePersonalization()
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const { mode, typeScale } = controller.state

  // Axes the studio no longer offers go back to their defaults; mode and type size are kept.
  useEffect(() => {
    const fixed = (Object.keys(DEFAULT_APPEARANCE) as (keyof PersonalizationState)[]).filter((key) => key !== 'mode' && key !== 'typeScale')
    if (fixed.some((key) => controller.state[key] !== DEFAULT_APPEARANCE[key])) {
      controller.update({ ...DEFAULT_APPEARANCE, mode: controller.state.mode, typeScale: controller.state.typeScale })
    }
    // Once, on mount: the choice was made in an earlier visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      // A page can show the menu twice (brand and bar): the first one on screen takes the shortcut.
      if (event.key === ',' && (event.metaKey || event.ctrlKey) && !event.defaultPrevented && trigger.current?.checkVisibility()) {
        event.preventDefault()
        setOpen((value) => !value)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <Hint label={t('appearance.label')}>
        <DropdownMenuTrigger
          render={<Button ref={trigger} className={className} variant="ghost" tone="muted" size="icon-sm" aria-label={t('appearance.label')} aria-keyshortcuts="Meta+, Control+," />}
        >
          <Palette aria-hidden />
        </DropdownMenuTrigger>
      </Hint>
      <DropdownMenuContent align="end">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t('appearance.mode')}</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={mode} onValueChange={(value) => controller.setMode(value as PersonalizationState['mode'])}>
            {MODES.map((id) => (
              <DropdownMenuRadioItem key={id} value={id}>{t(`appearance.mode.${id}`)}</DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t('appearance.typeScale')}</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={typeScale} onValueChange={(value) => controller.setTypeScale(value as PersonalizationState['typeScale'])}>
            {TYPE_SCALES.map((id) => (
              <DropdownMenuRadioItem key={id} value={id}>{t(`appearance.typeScale.${id}`)}</DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
