import { Button } from '@atom63/ui-react'
import { ChevronLeft, ChevronRight, LayoutTemplate } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { SelectField, TextareaField, TextField } from '../components/fields'
import { useI18n } from '../i18n/context'
import { LAYOUT_LOOKS, LAYOUT_STYLES, type LayoutLook, type LayoutStyle, type LayoutText, type PageLayout } from '../page/types'
import { tools } from '../tools'
import { fetchToolAsset } from '../tools/assets'
import { loadFaces } from '../tools/layout/face'
import { loadPhrases } from '../tools/layout/phrases'
import { isGraphic } from './document'
import { generateFaces, generateLayout, readLayoutFrom, type Pixels } from './generate'
import type { LayoutEditor } from './useLayoutEditor'
import { picturePixels } from './usePagePictures'

const NO_PICTURE = '__none'
const NO_LOOK = 'none'
/** How many arrangements each generated layout is one of: known for this visit only, and right after an undo. */
const counts = new WeakMap<PageLayout, number>()

/** The page's words and picture, and the buttons that have the layout engine arrange them. */
export function GeneratePanel({ editor }: { editor: LayoutEditor }) {
  const { t, tool: localize } = useI18n()
  const { page, resolved, layers, pictures, errors, edit } = editor
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  const latest = useRef(editor)
  useEffect(() => {
    latest.current = editor
  })
  const pixels = useRef<{ key: string; pixels?: Pixels }>(undefined)
  if (!resolved) return null

  const layout = resolved.layout ?? readLayoutFrom(resolved, layers)
  const set = (fields: Partial<PageLayout>, touched?: string) => {
    setProblem(undefined)
    edit((now) => ({ ...now, layout: { ...layout, ...fields } }), touched)
  }
  const field = (part: LayoutText) => ({ id: `layout-generate-${part}`, label: t(`page.generate.${part}`), value: layout[part] ?? '', onChange: (value: string) => set({ [part]: value }, `layout:${part}`) })
  const graphics = page.elements.flatMap((element) => {
    const tool = isGraphic(element) ? tools.find((item) => item.id === element.tool) : undefined
    return tool && tool.id !== 'data-chart' && layout.made?.[element.id] !== 'look' && resolved.elements.some(({ id, frame }) => id === element.id && (frame || page.overrides?.[id]?.frame)) ? [{ value: element.id, label: localize(tool).name }] : []
  })
  // Rows are written once: in the page's Data Chart where it has one, else with the words until there is one.
  const chart = page.elements.find((element) => isGraphic(element) && element.tool === 'data-chart')
  const style = layout.style ?? (chart ? 'dense' : 'plain')
  const shownChart = resolved.elements.find((element) => element.id === chart?.id)
  const rows = shownChart?.kind === 'graphic' ? (shownChart.config.texts.rows ?? '') : (layout.rows ?? '')
  const setRows = (value: string) => {
    if (!chart) return set({ rows: value }, 'layout:rows')
    setProblem(undefined)
    edit((now) => ({ ...now, elements: now.elements.map((element) => (element.id === chart.id && isGraphic(element) ? { ...element, inputs: { ...element.inputs, rows: value } } : element)) }), 'layout:rows')
  }
  const picture = graphics.some(({ value }) => value === layout.picture) ? layout.picture : undefined
  const waiting = !!picture && !pictures[picture] && !(picture in errors)

  /** Arranges the page: `step` arrangements on from the one it shows, or, with none given, with the words as they are now. */
  async function run(step?: number) {
    setBusy(true)
    setProblem(undefined)
    try {
      await loadFaces(generateFaces({ ...latest.current.page, layout }), fetchToolAsset, `${Object.values(layout).filter((value) => typeof value === 'string').join('')}${rows}`)
      // Chinese titles break between words.
      await loadPhrases()
      const shown = picture ? latest.current.pictures[picture] : undefined
      if (shown && pixels.current?.key !== shown.key) pixels.current = { key: shown.key, pixels: await picturePixels(shown) }
      const now = latest.current
      if (!now.resolved) return
      const source = { ...now.page, layout: now.resolved.layout ?? layout }
      const from = source.layout.pick ?? 1
      const at = (pick: number) => generateLayout(source, { ...now.resolved!, layout: source.layout }, now.layers, pick, shown && pixels.current?.pixels)
      let next = at(from + (step ?? 0))
      // Asked again with nothing changed: the next one.
      if (step === undefined && 'page' in next && JSON.stringify(next.page.elements) === JSON.stringify(now.page.elements)) next = at(from + 1)
      if ('refused' in next) {
        setProblem(t(`page.generate.refused.${next.refused}`, { text: next.missing ?? '' }))
        return
      }
      counts.set(next.page.layout!, next.count)
      now.open(next.page)
    } catch (error) {
      setProblem(t('page.generate.failed', { error: error instanceof Error ? error.message : String(error) }))
    } finally {
      setBusy(false)
    }
  }

  const count = page.layout && counts.get(page.layout)
  const off = busy || waiting
  return (
    <section className="parameter-panel" aria-label={t('page.generate')}>
      <div className="parameter-panel__header">
        <h2>{t('page.generate')}</h2>
      </div>
      <div className="parameter-list">
        <SelectField
          id="layout-generate-style"
          label={t('page.generate.style')}
          value={style}
          options={LAYOUT_STYLES.map((value) => ({ value, label: t(`page.generate.style.${value}`) }))}
          onChange={(value) => set({ style: value as LayoutStyle, pick: undefined })}
        />
        <SelectField
          id="layout-generate-look"
          label={t('page.generate.look')}
          value={layout.look ?? NO_LOOK}
          options={([NO_LOOK, ...LAYOUT_LOOKS] as const).map((value) => ({ value, label: t(`page.generate.look.${value}`) }))}
          onChange={(value) => set({ look: value === NO_LOOK ? undefined : (value as LayoutLook), pick: undefined })}
        />
        <TextareaField {...field('title')} maxRows={3} />
        <TextField {...field('subtitle')} />
        <TextField {...field('meta')} />
        <TextareaField {...field('body')} />
        {style === 'dense' ? <TextareaField id="layout-generate-rows" label={t('page.generate.rows')} value={rows} onChange={setRows} /> : null}
        {graphics.length ? (
          <SelectField
            id="layout-generate-picture"
            label={t('page.generate.picture')}
            value={picture ?? NO_PICTURE}
            options={[...graphics, { value: NO_PICTURE, label: t('page.generate.noPicture') }]}
            onChange={(value) => set({ picture: value === NO_PICTURE ? undefined : value })}
          />
        ) : null}
        <div className="layout-generate">
          <Button size="sm" className="layout-generate__run" disabled={off} onClick={() => void run()}>
            <LayoutTemplate aria-hidden />
            {t(busy ? 'page.generate.busy' : 'page.generate.run')}
          </Button>
          {layout.pick ? (
            <>
              <Button variant="ghost" tone="muted" size="icon-sm" aria-label={t('page.generate.previous')} disabled={off} onClick={() => void run(-1)}>
                <ChevronLeft aria-hidden />
              </Button>
              <span className="layout-generate__at" role="status">
                {count ? t('page.generate.of', { pick: layout.pick, count }) : t('page.generate.at', { pick: layout.pick })}
              </span>
              <Button variant="ghost" tone="muted" size="icon-sm" aria-label={t('page.generate.next')} disabled={off} onClick={() => void run(1)}>
                <ChevronRight aria-hidden />
              </Button>
            </>
          ) : null}
        </div>
        <p className="layout-generate__note" role={problem ? 'alert' : undefined} data-problem={problem ? '' : undefined}>
          {problem ?? t('page.generate.hint')}
        </p>
      </div>
    </section>
  )
}
