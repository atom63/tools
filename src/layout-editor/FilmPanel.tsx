import { SliderField } from '../components/fields'
import { useI18n } from '../i18n/context'
import { FILM, FILM_KINDS, filmDefaults, type FilmValues } from '../surface/surface'
import { without } from './document'
import { KindSettings } from './KindTiles'
import { Another, LookTiles, PixelNote } from './LookTiles'
import { Section } from './rows'
import type { LayoutEditor } from './useLayoutEditor'
import type { Look } from './useSmallPages'

const CHOICES = ['none', ...FILM_KINDS] as const
type Choice = (typeof CHOICES)[number]

/** A clear plastic over the page: this page under each film, then how creased and how bright the chosen one is. */
export function FilmPanel({ editor }: { editor: LayoutEditor }) {
  const { t } = useI18n()
  const { resolved, edit } = editor
  if (!resolved) return null
  const { paper, finish, wear, film } = resolved
  const set = (next: FilmValues | undefined, touched?: string) => edit((now) => without({ ...now, film: next }), touched && `film:${touched}`)
  const under = (kind: Choice) => (kind === 'none' ? undefined : { ...filmDefaults(kind), ...film, kind })
  const looks = Object.fromEntries(CHOICES.map((kind) => [kind, { paper, finish, wear, film: under(kind) }])) as Record<Choice, Look>
  const row = (part: 'amount' | 'shine') => {
    if (!film) return null
    const { value: home, ...range } = FILM[part]
    return (
      <SliderField
        key={part}
        id={`layout-film-${part}`}
        label={t(`page.film.${part}`)}
        name={t(`page.film.${part}`)}
        {...range}
        value={film[part]}
        home={home}
        format={(value) => `${Math.round(value * 100)}%`}
        onChange={(value) => set({ ...film, [part]: value }, part)}
      />
    )
  }
  return (
    <Section title={t('page.film')}>
      <LookTiles editor={editor} looks={looks} chosen={film?.kind ?? 'none'} settled={!!film} name={(kind) => t(`page.film.${kind}`)} onChoose={(kind) => set(under(kind))} />
      {film ? (
        <KindSettings main={row('amount')}>
          {row('amount')}
          {row('shine')}
          <Another label={t('page.film.another')} seed={film.seed} range={FILM.seed} onChange={(seed) => set({ ...film, seed })} />
        </KindSettings>
      ) : null}
      <PixelNote on={!!film} text="page.film.svg" />
    </Section>
  )
}
