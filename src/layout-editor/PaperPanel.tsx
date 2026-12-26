import { SliderField } from '../components/fields'
import { useI18n } from '../i18n/context'
import { PAPER_AMOUNT, PAPER_KINDS, PAPER_SEED, type PaperValues } from '../paper/paper'
import { without } from './document'
import { KindSettings } from './KindTiles'
import { Another, LookTiles, PixelNote } from './LookTiles'
import type { LayoutEditor } from './useLayoutEditor'
import type { Look } from './useSmallPages'

const CHOICES = ['none', ...PAPER_KINDS] as const
type Choice = (typeof CHOICES)[number]

/** The sheet the page is printed on: this page on each of them, then how strong the chosen one shows. */
export function PaperPanel({ editor }: { editor: LayoutEditor }) {
  const { t } = useI18n()
  const { resolved, edit } = editor
  if (!resolved) return null
  const { paper } = resolved
  const numbers = { amount: paper?.amount ?? PAPER_AMOUNT.value, seed: paper?.seed ?? PAPER_SEED.value }
  const set = (next: PaperValues | undefined, touched?: string) => edit((now) => without({ ...now, paper: next }), touched)
  const looks = Object.fromEntries(CHOICES.map((kind) => [kind, kind === 'none' ? {} : { paper: { ...numbers, kind } }])) as Record<Choice, Look>
  const amount = paper ? (
    <SliderField
      id="layout-paper-amount"
      label={t('page.paper.amount')}
      name={t('page.paper.amount')}
      value={paper.amount}
      min={PAPER_AMOUNT.min}
      max={PAPER_AMOUNT.max}
      step={PAPER_AMOUNT.step}
      home={PAPER_AMOUNT.value}
      format={(value) => `${Math.round(value * 100)}%`}
      onChange={(amount) => set({ ...paper, amount }, 'paper:amount')}
    />
  ) : null
  return (
    <section className="library-panel" aria-label={t('page.paper')}>
      <LookTiles
        editor={editor}
        looks={looks}
        chosen={paper?.kind ?? 'none'}
        settled={!!paper}
        name={(kind) => t(`page.paper.${kind}`)}
        onChoose={(kind) => set(kind === 'none' ? undefined : { ...numbers, kind })}
      />
      {paper ? (
        <KindSettings main={amount}>
          {amount}
          <Another label={t('page.paper.another')} seed={paper.seed} range={PAPER_SEED} onChange={(seed) => set({ ...paper, seed })} />
        </KindSettings>
      ) : null}
      <PixelNote on={!!paper} text="page.paper.svg" />
    </section>
  )
}
