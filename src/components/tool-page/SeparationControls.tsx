import type { ToolSession } from '../../hooks/useToolSession'
import { useI18n } from '../../i18n/context'
import type { MessageKey } from '../../i18n/messages/zh'
import { PAPERS, RISO_INKS } from '../../separation/inks'
import { PLATE_ROLES, type PlateRole } from '../../separation/separate'
import { DEFAULT_CELL, DEFAULT_SEPARATION, SEPARATION_LIMITS, type SeparationSettings } from '../../separation/settings'
import { SelectField, SliderField, SwitchField } from '../fields'

/** The Output row's switch: spot separation on (halftone on when the picture places a photo) or off. */
export function SeparationSwitch({ session }: { session: ToolSession }) {
  const { t: tr } = useI18n()
  return (
    <SwitchField
      id="separation-on"
      label={tr('separation.title')}
      checked={session.separation !== null}
      onChange={(on) => session.setSeparation(on ? { ...DEFAULT_SEPARATION, halftone: session.hasPhoto ? { cell: DEFAULT_CELL } : false } : null)}
    />
  )
}

/** While separation is on, a row under the Output row: an ink per plate, the paper and the print texture. */
export function SeparationControls({ session }: { session: ToolSession }) {
  const { t: tr } = useI18n()
  const settings = session.separation
  if (!settings) return null
  const { palette } = session.request
  const set = (next: Partial<SeparationSettings>) => session.setSeparation({ ...settings, ...next })
  const inkOptions = [{ value: 'palette', label: tr('separation.keep') }, ...RISO_INKS.map((ink) => ({ value: ink.id, label: tr(`riso.${ink.id}` as MessageKey) }))]
  const paperValue = settings.paper === 'palette' ? 'palette' : (PAPERS.find((paper) => paper.hex.toLowerCase() === settings.paper.toLowerCase())?.id ?? settings.paper)
  // A paper colour from the file that is neither the ground nor a listed paper is shown as its hex.
  const customPaper = paperValue === settings.paper ? [{ value: settings.paper, label: settings.paper.toUpperCase() }] : []
  const roles = PLATE_ROLES.filter((role) => palette[role] !== undefined)
  return (
    <div className="output-bar__separation">
      {roles.map((role: PlateRole) => (
        <SelectField
          key={role}
          id={`separation-ink-${role}`}
          label={tr(`separation.plate.${role}`)}
          value={settings.inks[role]}
          options={inkOptions}
          alignItemWithTrigger={false}
          onChange={(value) => set({ inks: { ...settings.inks, [role]: value } })}
        />
      ))}
      <SelectField
        id="separation-paper"
        label={tr('separation.paper')}
        value={paperValue}
        alignItemWithTrigger={false}
        options={[{ value: 'palette', label: tr('separation.paper.palette') }, ...PAPERS.map((paper) => ({ value: paper.id, label: tr(`separation.paper.${paper.id}`) })), ...customPaper]}
        onChange={(value) => set({ paper: value === 'palette' ? 'palette' : (PAPERS.find((paper) => paper.id === value)?.hex ?? value) })}
      />
      <SliderField
        id="separation-misregistration"
        label={tr('separation.misregistration')}
        name={tr('separation.misregistration')}
        value={settings.misregistration}
        {...SEPARATION_LIMITS.misregistration}
        onChange={(misregistration) => set({ misregistration })}
      />
      <SliderField id="separation-grain" label={tr('separation.grain')} name={tr('separation.grain')} value={settings.grain} {...SEPARATION_LIMITS.grain} onChange={(grain) => set({ grain })} />
      <SwitchField id="separation-halftone" label={tr('separation.halftone')} checked={settings.halftone !== false} onChange={(on) => set({ halftone: on ? { cell: DEFAULT_CELL } : false })} />
      {settings.halftone ? (
        <SliderField id="separation-cell" label={tr('separation.cell')} name={tr('separation.cell')} value={settings.halftone.cell} {...SEPARATION_LIMITS.cell} onChange={(cell) => set({ halftone: { cell } })} />
      ) : null}
    </div>
  )
}
