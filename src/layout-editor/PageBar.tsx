import { Button, Popover, PopoverContent, PopoverTrigger, Separator } from '@atom63/ui-react'
import { ChartNoAxesGantt, Hand, Pause, Play } from 'lucide-react'
import { useState, type ReactNode, type Ref } from 'react'
import { Hint } from '../components/Hint'
import { useI18n } from '../i18n/context'
import { GuidesToggle, RatioField } from './ContextBar'
import { LibraryPart, type LibraryProps } from './Library'
import { LIBRARY_ICONS } from './libraryIcons'
import { PAGE_PARTS, type LibraryTab } from './libraryTabs'
import { SideSwitch } from './SideSwitch'

interface PageBarProps {
  library: LibraryProps
  guides: boolean
  onGuides: (on: boolean) => void
  /** The parts that are there: a sheet on the page has no effects. */
  tabs: readonly LibraryTab[]
  /** Missing where nothing moves. */
  onPlay?: () => void
  playing: boolean
  /** Missing where there is no timeline. */
  onTimeline?: () => void
  timeline: boolean
  /** The agent is at work on this poster, and says at the place what it does. */
  working: boolean
  onStop: () => void
  /** Where the canvas puts its zoom. */
  zoom: Ref<HTMLSpanElement>
}

function Part({ tab, library }: { tab: (typeof PAGE_PARTS)[number]; library: LibraryProps }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const Icon = LIBRARY_ICONS[tab]
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button variant={open ? 'secondary' : 'ghost'} tone={open ? undefined : 'muted'} size="sm" aria-label={t(`page.library.${tab}`)} title={t(`page.library.${tab}`)} />}>
        <Icon aria-hidden />
        <span className="page-bar__word">{t(`page.library.${tab}`)}</span>
      </PopoverTrigger>
      <PopoverContent side="top" sideOffset={12} align="center" className="page-bar__panel" aria-label={t(`page.library.${tab}`)}>
        <LibraryPart {...library} tab={tab} paperFirst />
      </PopoverContent>
    </Popover>
  )
}

const Group = ({ children }: { children: ReactNode }) => <div className="page-bar__group">{children}</div>
const Rule = () => <Separator orientation="vertical" className="page-bar__rule" />

/** At the foot of the canvas: what is set on the whole poster. While the agent works on it, the way to stop it. */
export function PageBar({ library, guides, onGuides, tabs, onPlay, playing, onTimeline, timeline, working, onStop, zoom }: PageBarProps) {
  const { t } = useI18n()
  const { editor } = library
  return (
    <div className="page-bar" role="group" aria-label={t('page.wholeBar')}>
      {working ? (
        <Group>
          <Button variant="secondary" size="sm" onClick={onStop}>
            <Hand aria-hidden />
            {t('agent.takeOver')}
          </Button>
        </Group>
      ) : (
        <>
          <Group>
            <SideSwitch editor={editor} />
            <RatioField editor={editor} />
            <GuidesToggle guides={guides} onGuides={onGuides} />
          </Group>
          <Rule />
          <Group>
            {PAGE_PARTS.filter((tab) => tabs.includes(tab)).map((tab) => (
              <Part key={tab} tab={tab} library={library} />
            ))}
          </Group>
          {onTimeline ? (
            <>
              <Rule />
              <Group>
                {onPlay && !timeline ? (
                  <Hint label={t(playing ? 'timeline.pause' : 'timeline.play')}>
                    <Button variant="ghost" tone="muted" size="icon-sm" aria-label={t(playing ? 'timeline.pause' : 'timeline.play')} onClick={onPlay}>
                      {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
                    </Button>
                  </Hint>
                ) : null}
                <Hint label={t('timeline.label')}>
                  <Button variant={timeline ? 'secondary' : 'ghost'} tone={timeline ? undefined : 'muted'} size="icon-sm" aria-label={t('timeline.label')} aria-pressed={timeline} onClick={onTimeline}>
                    <ChartNoAxesGantt aria-hidden />
                  </Button>
                </Hint>
              </Group>
            </>
          ) : null}
        </>
      )}
      <Rule />
      <span className="layout-zoom" ref={zoom} />
    </div>
  )
}
