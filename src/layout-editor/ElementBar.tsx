import { Button, ChatComposer, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@atom63/ui-react'
import { Ellipsis, Lock, LockOpen, MessageSquare, SlidersHorizontal } from 'lucide-react'
import { useState } from 'react'
import { Hint } from '../components/Hint'
import { useI18n } from '../i18n/context'
import type { ResolvedElement } from '../page/types'
import { ElementControls, type ElementControlsProps } from './ContextBar'
import { patchOverride } from './document'

interface ElementBarProps extends ElementControlsProps {
  element: ResolvedElement
  name: string
  /** The full settings are open: what they have is not said twice. */
  details: boolean
  onDetails: (open: boolean) => void
  onAsk: (text: string) => void
  onDuplicate: () => void
  onRemove: () => void
}

/** At the chosen element: what is most often changed on it, a word to the agent about it, its lock and the way to all its settings. */
export function ElementBar({ name, details, onDetails, onAsk, onDuplicate, onRemove, ...controls }: ElementBarProps) {
  const { t } = useI18n()
  const [asking, setAsking] = useState(false)
  const { editor, element } = controls
  const locked = !!editor.page.overrides?.[element.id]?.locked
  const lockLabel = t(locked ? 'page.unlock' : 'page.lock')

  if (asking)
    return (
      <div
        className="element-bar element-bar--asking"
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
          event.stopPropagation()
          setAsking(false)
        }}
      >
        <ChatComposer
          autoFocus
          label={t('agent.askAbout', { name })}
          placeholder={t('agent.askAbout', { name })}
          sendLabel={t('agent.send')}
          onSubmit={(text) => {
            setAsking(false)
            onAsk(text)
          }}
        />
      </div>
    )

  return (
    <div className="element-bar" role="group" aria-label={t('page.elementBar', { name })}>
      {locked || details ? <span className="element-bar__name">{name}</span> : <ElementControls {...controls} />}
      {locked ? null : (
        <Button variant="ghost" tone="muted" size="sm" onClick={() => setAsking(true)}>
          <MessageSquare aria-hidden />
          {t('agent.askHere')}
        </Button>
      )}
      <Hint label={lockLabel}>
        <Button variant={locked ? 'secondary' : 'ghost'} tone={locked ? undefined : 'muted'} size="icon-sm" aria-label={lockLabel} onClick={() => editor.edit((now) => patchOverride(now, element.id, { locked: locked ? undefined : true }))}>
          {locked ? <Lock aria-hidden /> : <LockOpen aria-hidden />}
        </Button>
      </Hint>
      <Hint label={t('page.details')}>
        <Button variant={details ? 'secondary' : 'ghost'} tone={details ? undefined : 'muted'} size="icon-sm" aria-label={t('page.details')} aria-pressed={details} onClick={() => onDetails(!details)}>
          <SlidersHorizontal aria-hidden />
        </Button>
      </Hint>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" tone="muted" size="icon-sm" aria-label={t('page.more', { name })} />}>
          <Ellipsis aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={onDuplicate}>{t('page.duplicate')}</DropdownMenuItem>
          <DropdownMenuItem onClick={onRemove}>{t('page.delete')}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
