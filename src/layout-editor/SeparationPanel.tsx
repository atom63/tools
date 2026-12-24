import type { CSSProperties } from 'react'
import { ControlRow } from '../components/ControlRow'
import { SliderField, SwitchField } from '../components/fields'
import { useI18n } from '../i18n/context'
import type { MessageKey } from '../i18n/messages/zh'
import type { AxisPage } from '../page/types'
import { PAPERS, RISO_INKS } from '../separation/inks'
import { PLATE_ROLES } from '../separation/separate'
import { DEFAULT_CELL, DEFAULT_SEPARATION, SEPARATION_LIMITS, writeSeparation, type SeparationSettings } from '../separation/settings'
import { Chooser } from './Chooser'
import { without } from './document'
import { Section } from './rows'
import type { LayoutEditor } from './useLayoutEditor'

const KEPT = 'palette'

function Swatch({ hex, name }: { hex: string; name: string }) {
  return (
    <span className="separation-swatch">
      {/* eslint-disable-next-line atom63/no-inline-style -- an ink's own colour, as a custom property */}
      <span className="color-swatches__dot" style={{ '--swatch': hex } as CSSProperties} />
      {name}
    </span>
  )
}

/** The page as a spot-colour print: a plate for each colour of the palette, the ink it is printed in, the paper and how it prints. */
export function SeparationPanel({ editor: { held, pictures, edit, preview } }: { editor: LayoutEditor }) {
  const { t } = useI18n()
  const { resolved } = held
  if (!resolved) return null
  const { separation } = resolved.output
  const { roles } = resolved.palette
  const to = (next: SeparationSettings | undefined) => (now: AxisPage) => {
    const output = without({ ...now.output, separation: next && writeSeparation(next) })
    return without({ ...now, output: Object.keys(output).length ? output : undefined })
  }
  /** A photo needs dots to print its greys; flat drawings are cleaner without. */
  const photo = Object.values(pictures).some(({ svg }) => /<image\b/.test(svg))
  const change = (next: Partial<SeparationSettings>) => to({ ...separation!, ...next })
  const chooser = (key: string, label: string, value: string, options: { value: string; label: string; hex: string }[], next: (value: string) => Partial<SeparationSettings>) => {
    const chosen = options.find((option) => option.value === value) ?? { value, label: value.toUpperCase(), hex: value }
    return (
      <ControlRow key={key} label={label}>
        <Chooser
          id={`layout-separation-${key}`}
          label={label}
          value={value}
          named={chosen.label}
          as="list"
          options={options.map((option) => ({ value: option.value, label: option.label, look: <Swatch hex={option.hex} name={option.label} /> }))}
          onPreview={(pointed) => preview(pointed === undefined ? undefined : change(next(pointed)))}
          onChange={(picked) => edit(change(next(picked)))}
        >
          <Swatch hex={chosen.hex} name={chosen.label} />
        </Chooser>
      </ControlRow>
    )
  }
  const inks = RISO_INKS.map(({ id, hex }) => ({ value: id, label: t(`riso.${id}` as MessageKey), hex }))
  return (
    <Section title={t('separation.title')}>
      <SwitchField id="layout-separation" label={t('page.separation.on')} checked={!!separation} onChange={(on) => edit(to(on ? { ...DEFAULT_SEPARATION, halftone: photo && { cell: DEFAULT_CELL } } : undefined))} />
      {separation ? (
        <>
          {PLATE_ROLES.filter((role) => roles[role] !== undefined).map((role) =>
            chooser(role, t(`separation.plate.${role}`), separation.inks[role], [{ value: KEPT, label: t('separation.keep'), hex: roles[role]! }, ...inks], (ink) => ({ inks: { ...separation.inks, [role]: ink } })),
          )}
          {chooser(
            'paper',
            t('separation.paper'),
            separation.paper,
            [{ value: KEPT, label: t('separation.paper.palette'), hex: roles.background }, ...PAPERS.map(({ id, hex }) => ({ value: hex, label: t(`separation.paper.${id}`), hex }))],
            (paper) => ({ paper }),
          )}
          <SliderField
            id="layout-separation-misregistration"
            label={t('separation.misregistration')}
            name={t('separation.misregistration')}
            value={separation.misregistration}
            {...SEPARATION_LIMITS.misregistration}
            home={DEFAULT_SEPARATION.misregistration}
            onChange={(misregistration) => edit(change({ misregistration }), 'separation:misregistration')}
          />
          <SliderField id="layout-separation-grain" label={t('separation.grain')} name={t('separation.grain')} value={separation.grain} {...SEPARATION_LIMITS.grain} home={DEFAULT_SEPARATION.grain} onChange={(grain) => edit(change({ grain }), 'separation:grain')} />
          <SwitchField id="layout-separation-halftone" label={t('separation.halftone')} checked={!!separation.halftone} onChange={(on) => edit(change({ halftone: on && { cell: DEFAULT_CELL } }))} />
          {separation.halftone ? (
            <SliderField id="layout-separation-cell" label={t('separation.cell')} name={t('separation.cell')} value={separation.halftone.cell} {...SEPARATION_LIMITS.cell} home={DEFAULT_CELL} onChange={(cell) => edit(change({ halftone: { cell } }), 'separation:cell')} />
          ) : null}
          <p className="layout-generate__note">{t('page.separation.note')}</p>
        </>
      ) : null}
    </Section>
  )
}
