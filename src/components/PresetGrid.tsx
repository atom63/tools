import { Skeleton } from '@atom63/ui-react'
import { useEffect, useRef, useState, type DragEvent } from 'react'
import { useI18n } from '../i18n/context'
import { picturePresets } from '../layout-editor/libraryTabs'
import { presetPicture, shownPresetPicture } from '../render/presetPictures'
import type { ToolDefinition, ToolPreset } from '../tools/types'

export type PresetStatus = 'current' | 'edited' | undefined

interface PresetGridProps {
  tool: ToolDefinition
  status: (preset: ToolPreset) => PresetStatus
  onPick: (preset: ToolPreset) => void
}

/** The presets of a tool's picture, each shown as the picture it makes. */
export function PresetGrid({ tool, status, onPick }: PresetGridProps) {
  // One name at a time under the pictures: the one pointed at, else the one in use.
  const [pointed, setPointed] = useState<ToolPreset>()
  const presets = picturePresets(tool)
  const named = pointed ?? presets.find((preset) => status(preset))
  return (
    <div className="preset-grid">
      <div className="preset-list__cards" onPointerLeave={() => setPointed(undefined)} onBlur={() => setPointed(undefined)}>
        {presets.map((preset) => {
          const state = status(preset)
          return (
            <PresetCard key={`${tool.id}/${preset.id}`} tool={tool} preset={preset} status={state} onPoint={() => setPointed(preset)} onPick={() => onPick(preset)} />
          )
        })}
      </div>
      <p className="preset-grid__name" aria-hidden>
        {named?.label}
      </p>
    </div>
  )
}

interface PresetCardProps {
  tool: ToolDefinition
  preset: ToolPreset
  status: PresetStatus
  onPick: () => void
  onPoint?: () => void
  /** Makes the card draggable; called when a drag starts. */
  onDragStart?: (event: DragEvent) => void
}

/** One preset as the picture it makes. */
export function PresetCard({ tool, preset, status, onPick, onPoint, onDragStart, ...rest }: PresetCardProps) {
  const { t } = useI18n()
  return (
    // eslint-disable-next-line atom63/no-raw-control -- a pressable picture that says when it is edited; MediaTile's pressed state has no third value
    <button {...rest} type="button" className="preset-card" data-status={status} aria-pressed={status === 'current'} draggable={!!onDragStart} onDragStart={onDragStart} onPointerEnter={onPoint} onFocus={onPoint} onClick={onPick}>
      <span className="preset-card__picture">
        <PresetPicture tool={tool} preset={preset} />
        {status === 'edited' ? <span className="preset-card__edited">{t('presets.edited')}</span> : null}
      </span>
      <span className="visually-hidden">{preset.label}</span>
    </button>
  )
}

/** Drawn once it is on screen, so a long library costs what is looked at. */
function PresetPicture({ tool, preset }: { tool: ToolDefinition; preset: ToolPreset }) {
  const [href, setHref] = useState(() => shownPresetPicture(tool, preset))
  const waiting = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const node = waiting.current
    if (href || !node) return
    const controller = new AbortController()
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some(({ isIntersecting }) => isIntersecting)) return
      observer.disconnect()
      // Without its picture a preset still has its name; the stage reports a tool that fails.
      presetPicture(tool, preset, controller.signal).then(
        (next) => {
          if (!controller.signal.aborted) setHref(next)
        },
        () => undefined,
      )
    })
    observer.observe(node)
    return () => {
      observer.disconnect()
      controller.abort()
    }
  }, [href, tool, preset])
  return href ? <img src={href} alt="" draggable={false} /> : <span ref={waiting} className="preset-card__waiting"><Skeleton className="preset-card__waiting" /></span>
}
