import { Button, SegmentedControl, TabBar } from '@atom63/ui-react'
import { AppView } from '@atom63/ui-react/layout'
import { ChevronLeft, Copy, Redo2, Trash2, Undo2 } from 'lucide-react'
import { useState, type ComponentProps, type ReactNode } from 'react'
import { FieldRows } from '../components/fieldRows'
import { useI18n } from '../i18n/context'
import { HOME_HREF } from '../lib/routes'
import type { ResolvedElement } from '../page/types'
import { LookPanel } from './Inspector'
import type { Playhead } from './playhead'
import { LibraryPart, type LibraryProps } from './Library'
import { LIBRARY_ICONS } from './libraryIcons'
import type { LibraryTab } from './libraryTabs'
import { Action } from './rows'
import { WordsField } from './WordsField'

/** What a phone changes; placing by hand, effects, paper and movement stay with the larger screen. */
const PHONE_TABS = ['graphics', 'text', 'photos', 'palettes', 'arrange'] as const satisfies LibraryTab[]
type PhoneTab = (typeof PHONE_TABS)[number]

interface PhoneEditorProps {
  playhead: Playhead
  /** The page's name, with its menu. */
  title: ReactNode
  exportMenu: ReactNode
  canvas: ReactNode
  /** What the library's parts take; its `tab` is the one on show. */
  library: LibraryProps
  /** The chosen element. */
  element?: ResolvedElement
  onTab: (tab: LibraryTab) => void
  onUndo?: () => void
  onRedo?: () => void
  onDuplicate: () => void
  onRemove: () => void
  /** Notices and dialogs. */
  children?: ReactNode
}

/**
 * The layout editor on a phone: the page over a sheet of what is chosen, and the parts of the library as tabs
 * under the thumb. A touch on the page opens the sheet on that element.
 */
export function PhoneEditor({ playhead, title, exportMenu, canvas, library, element, onTab, onUndo, onRedo, onDuplicate, onRemove, children }: PhoneEditorProps) {
  const { t } = useI18n()
  const tab: PhoneTab = PHONE_TABS.find((id) => id === library.tab) ?? 'graphics'
  const own = element && (element.kind === 'text' ? 'text' : 'graphics') === tab ? element : undefined
  return (
    <AppView
      layout="phone"
      className="layout-editor phone-editor"
      topBar={
        <div className="phone-bar phone-bar--page">
          <Button variant="ghost" tone="muted" size="icon" aria-label={t('phone.back')} render={<a href={HOME_HREF} />}>
            <ChevronLeft aria-hidden />
          </Button>
          <div className="phone-bar__title">{title}</div>
          <div className="phone-bar__actions">
            <Button variant="ghost" tone="muted" size="icon" aria-label={t('page.undo')} disabled={!onUndo} onClick={onUndo}>
              <Undo2 aria-hidden />
            </Button>
            <Button variant="ghost" tone="muted" size="icon" aria-label={t('page.redo')} disabled={!onRedo} onClick={onRedo}>
              <Redo2 aria-hidden />
            </Button>
            {exportMenu}
          </div>
        </div>
      }
      tabBar={
        <TabBar
          label={t('page.library')}
          items={PHONE_TABS.map((id) => {
            const Icon = LIBRARY_ICONS[id]
            return { href: `#${id}`, icon: <Icon />, label: t(`page.library.${id}`), current: id === tab }
          })}
          // The parts are not addresses of their own: a tab changes the sheet and the page stays where it is.
          renderLink={({ href, className, ...props }) => (
            // eslint-disable-next-line atom63/no-raw-control -- the design system's tab, which is a link unless it is rendered as something else
            <button {...(props as ComponentProps<'button'>)} type="button" className={`${className} phone-tab`} onClick={() => onTab(href.slice(1) as PhoneTab)} />
          )}
        />
      }
    >
      <div className="phone-editor__body">
        <div className="phone-editor__stage editor-canvas layout-view">
          {canvas}
          {children}
        </div>
        {/* Keyed, so another element or part starts at the top, on its settings. */}
        <PhoneSheet key={`${tab} ${own?.id}`} playhead={playhead} library={{ ...library, tab }} element={own} onDuplicate={onDuplicate} onRemove={onRemove} />
      </div>
    </AppView>
  )
}

function PhoneSheet({ playhead, library, element, onDuplicate, onRemove }: Pick<PhoneEditorProps, 'playhead' | 'library' | 'element' | 'onDuplicate' | 'onRemove'>) {
  const { t } = useI18n()
  const [part, setPart] = useState('adjust')
  const { editor, uploads, tab } = library
  return (
    <section className="phone-sheet" aria-label={t(`page.library.${tab}`)} data-a63-ground="base">
      {element ? (
        <div className="phone-sheet__head">
          <SegmentedControl
            aria-label={t('page.settings')}
            value={part}
            onValueChange={setPart}
            items={[
              { value: 'adjust', label: t('phone.adjust') },
              { value: 'library', label: t(element.kind === 'graphic' ? 'phone.swap' : 'page.library.add') },
            ]}
          />
          <div className="phone-sheet__actions">
            <Action label={t('page.duplicate')} onClick={onDuplicate}>
              <Copy aria-hidden />
            </Action>
            <Action label={t('page.delete')} onClick={onRemove}>
              <Trash2 aria-hidden />
            </Action>
          </div>
        </div>
      ) : null}
      <div className="phone-sheet__scroll editor-column library" key={part}>
        {element && part === 'adjust' ? (
          <FieldRows value>
            {element.kind === 'text' ? (
              <div className="phone-sheet__words">
                <WordsField id="phone-words" editor={editor} element={element.id} text={element.text.text} />
              </div>
            ) : null}
            <LookPanel editor={editor} element={element} uploads={uploads} playhead={playhead} />
          </FieldRows>
        ) : (
          <LibraryPart {...library} />
        )}
      </div>
    </section>
  )
}
