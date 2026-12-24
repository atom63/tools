import {
  Button,
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
  Separator,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetPanel,
  SheetTitle,
  SheetTrigger,
} from '@atom63/ui-react'
import { Download } from 'lucide-react'
import type { ReactNode } from 'react'
import { useI18n } from '../i18n/context'
import { EXPORT_SCALES, exportScaleOptions, type ExportScale } from '../lib/exportScales'
import { SelectField } from './fields'


interface ToolExportMenuProps {
  canvas: { width: number; height: number }
  scale: ExportScale
  onScaleChange: (scale: ExportScale) => void
  onExport: () => void
  exporting: boolean
  disabled: boolean
  /** The loop video section (`LoopExport`). */
  loop?: ReactNode
  /** Loop render progress, shown on the trigger so it stays visible with the popover closed. */
  loopProgress?: { done: number; total: number }
  /** The phone's top bar: an icon-only trigger that opens a bottom sheet instead of a popover. */
  iconOnly?: boolean
  /** Editing a workspace file: the still is saved to `out/` beside it rather than downloaded. */
  toFolder?: boolean
}

/**
 * Export sits with the picture it exports, in the stage header: one trigger that opens the still
 * (PNG + SVG + its axis/1 configuration at a chosen size) and the loop video. On the phone it opens
 * as a bottom sheet above the dock.
 */
export function ToolExportMenu({ canvas, scale, onScaleChange, onExport, exporting, disabled, loop, loopProgress, iconOnly, toFolder }: ToolExportMenuProps) {
  const { t } = useI18n()
  const label = loopProgress ? t('export.progress', { percent: Math.round((loopProgress.done / Math.max(1, loopProgress.total)) * 100) }) : t('export.trigger')
  const body = (
    <>
      <SelectField
        id="tool-export-scale"
        label={t('export.size')}
        value={String(scale)}
        options={exportScaleOptions(t, canvas, EXPORT_SCALES)}
        onChange={(value) => onScaleChange(Number(value) as ExportScale)}
        description={scale === 4 ? t('export.printHint') : undefined}
      />
      <Button variant="secondary" onClick={onExport} disabled={disabled || exporting}><Download size={15} aria-hidden />
        {exporting ? t('common.exporting') : toFolder ? t('workspace.exportStill') : t('export.still', { scale })}
      </Button>
      {loop ? (
        <>
          <Separator />
          {loop}
        </>
      ) : null}
    </>
  )
  if (iconOnly)
    return (
      <Sheet>
        <SheetTrigger render={<Button variant="ghost" tone="muted" size="icon" aria-label={label} className="tool-export__trigger" />}>
          <Download aria-hidden />
        </SheetTrigger>
        <SheetContent side="bottom" className="tool-export-sheet" closeProps={{ 'aria-label': t('export.close') }}>
          <SheetHeader>
            <SheetTitle>{t('export.stillTitle')}</SheetTitle>
            <SheetDescription>{t('export.stillDescription')}</SheetDescription>
          </SheetHeader>
          <SheetPanel className="tool-export tool-export--sheet">{body}</SheetPanel>
        </SheetContent>
      </Sheet>
    )
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="primary" size="sm" className="tool-export__trigger" />}>
        <Download aria-hidden />
        {label}
      </PopoverTrigger>
      <PopoverContent align="end" className="tool-export">
        <PopoverHeader>
          <PopoverTitle>{t('export.stillTitle')}</PopoverTitle>
          <PopoverDescription>{t('export.stillDescription')}</PopoverDescription>
        </PopoverHeader>
        {body}
      </PopoverContent>
    </Popover>
  )
}
