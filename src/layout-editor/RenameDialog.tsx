import { Button, Dialog, DialogClose, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle, Field, FieldLabel, Input } from '@atom63/ui-react'
import { useState } from 'react'
import { useI18n } from '../i18n/context'

interface RenameDialogProps {
  /** The page's name now; undefined closes the dialog. */
  name?: string
  onName: (name: string) => void
  onClose: () => void
}

/** Asks for a page's name. */
export function RenameDialog({ name, onName, onClose }: RenameDialogProps) {
  const { t } = useI18n()
  return (
    <Dialog open={name !== undefined} onOpenChange={(open) => !open && onClose()}>
      <DialogPopup size="sm" closeProps={{ 'aria-label': t('page.settings.close') }}>
        <RenameForm
          start={name ?? ''}
          onName={(next) => {
            onName(next)
            onClose()
          }}
        />
      </DialogPopup>
    </Dialog>
  )
}

/** Holds what is typed, also while the dialog closes. */
function RenameForm({ start, onName }: { start: string; onName: (name: string) => void }) {
  const { t } = useI18n()
  const [name, setName] = useState(start)
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        onName(name)
      }}
    >
      <DialogHeader>
        <DialogTitle>{t('page.rename')}</DialogTitle>
      </DialogHeader>
      <DialogPanel>
        <Field>
          <FieldLabel htmlFor="page-name">{t('page.name')}</FieldLabel>
          <Input id="page-name" value={name} onChange={(event) => setName(event.currentTarget.value)} autoComplete="off" onFocus={(event) => event.currentTarget.select()} />
        </Field>
      </DialogPanel>
      <DialogFooter>
        <DialogClose render={<Button variant="ghost" tone="muted" />}>{t('page.cancel')}</DialogClose>
        <Button type="submit">{t('page.save')}</Button>
      </DialogFooter>
    </form>
  )
}
