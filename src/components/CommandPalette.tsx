import {
  Command,
  CommandCollection,
  CommandDialog,
  CommandDialogPopup,
  CommandEmpty,
  CommandFooter,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
  CommandPanel,
  CommandSeparator,
  CommandShortcut,
  Kbd,
} from '@atom63/ui-react'
import { Fragment, useEffect, useLayoutEffect, useRef } from 'react'
import { useI18n } from '../i18n/context'

export type PaletteGroupId = 'tools' | 'steps' | 'parameters' | 'presets' | 'actions' | 'posters'

export interface PaletteItem {
  id: string
  group: PaletteGroupId
  label: string
  /** Where it lives, as a breadcrumb under the label: "GLYPH FILL / ADJUST". */
  path?: string
  /** Extra words it answers to (another language's name, the parameter id). */
  keywords?: string
  shortcut?: string
  run: () => void
}

interface PaletteGroup {
  id: PaletteGroupId
  label: string
  items: PaletteItem[]
}

const ORDER: PaletteGroupId[] = ['actions', 'tools', 'steps', 'parameters', 'presets', 'posters']

interface CommandPaletteProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  items: PaletteItem[]
}

/**
 * Search across the studio (⌘K or Ctrl+K anywhere, or / when no field has focus): tools, the
 * steps and parameters of every tool, this tool's presets and the studio's actions. Each result
 * shows where it lives; choosing one goes there (a parameter opens its tool and step and takes
 * focus) or does it.
 */
export function CommandPalette({ open, onOpenChange, items }: CommandPaletteProps) {
  const { t } = useI18n()
  const groups: PaletteGroup[] = ORDER.map((id) => ({ id, label: t(`search.group.${id}`), items: items.filter((item) => item.group === id) })).filter((group) => group.items.length > 0)

  const openRef = useRef(open)
  const changeRef = useRef(onOpenChange)
  useLayoutEffect(() => {
    openRef.current = open
    changeRef.current = onOpenChange
  })
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const typing = event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')
      const commandK = (event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k'
      const slash = event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey && !typing
      if (!commandK && !slash) return
      event.preventDefault()
      changeRef.current(commandK ? !openRef.current : true)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  function choose(item: PaletteItem) {
    onOpenChange(false)
    // After the dialog has let go of focus, so a parameter's control can take it.
    window.setTimeout(item.run, 0)
  }

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandDialogPopup className="command-palette" aria-label={t('search.label')}>
        <Command items={groups} itemToStringValue={(item) => { const entry = item as PaletteItem; return `${entry.label} ${entry.path ?? ''} ${entry.keywords ?? ''}` }}>
          <CommandInput placeholder={t('search.placeholder')} aria-label={t('search.label')} />
          <CommandPanel>
            <CommandEmpty>{t('search.empty')}</CommandEmpty>
            <CommandList>
              {(group: PaletteGroup) => (
                <Fragment key={group.id}>
                  <CommandGroup items={group.items}>
                    <CommandGroupLabel>{group.label}</CommandGroupLabel>
                    <CommandCollection>
                      {(item: PaletteItem) => (
                        <CommandItem key={item.id} value={item} className="command-palette__item" data-group={item.group} onClick={() => choose(item)}>
                          <span className="command-palette__text">
                            <span className="command-palette__label">{item.label}</span>
                            {item.path ? <span className="command-palette__path">{item.path}</span> : null}
                          </span>
                          {item.shortcut ? <CommandShortcut>{item.shortcut}</CommandShortcut> : null}
                        </CommandItem>
                      )}
                    </CommandCollection>
                  </CommandGroup>
                  {group.id !== groups.at(-1)?.id ? <CommandSeparator /> : null}
                </Fragment>
              )}
            </CommandList>
          </CommandPanel>
          <CommandFooter>
            <span className="command-palette__hint">
              <Kbd size="sm">↑↓</Kbd>
              {t('search.move')}
            </span>
            <span className="command-palette__hint">
              <Kbd size="sm">↵</Kbd>
              {t('search.choose')}
            </span>
          </CommandFooter>
        </Command>
      </CommandDialogPopup>
    </CommandDialog>
  )
}
