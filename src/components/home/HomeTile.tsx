import { Button, Card, DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@atom63/ui-react'
import { Ellipsis } from 'lucide-react'
import { useState, type MouseEvent, type ReactNode } from 'react'
import { useI18n } from '../../i18n/context'

interface HomeTileProps {
  href: string
  name: string
  /** A quiet second line. */
  note?: string
  /** The picture, in a 4:5 frame. `active` is true while the tile is pointed at or has the focus. */
  picture: (active: boolean) => ReactNode
  /** The menu's items; without them the tile has no menu. */
  menu?: ReactNode
  /** No picture yet: the frame is drawn as an empty place. */
  blank?: boolean
  onFollow?: (event: MouseEvent<HTMLElement>) => void
}

/** Something to open, as its picture with its name under it. */
export function HomeTile({ href, name, note, picture, menu, blank, onFollow }: HomeTileProps) {
  const { t } = useI18n()
  const [active, setActive] = useState(false)
  return (
    <li className="home-tile">
      <Card
        variant="ghost"
        padding="none"
        className="home-tile__link"
        render={<a href={href} onClick={onFollow} onPointerEnter={({ pointerType }) => setActive(pointerType === 'mouse')} onPointerLeave={() => setActive(false)} onFocus={() => setActive(true)} onBlur={() => setActive(false)} />}
      >
        <span className="home-tile__picture" data-blank={blank || undefined}>
          {picture(active)}
        </span>
        <span className="home-tile__text" data-menu={!!menu || undefined}>
          <span className="home-tile__name">{name}</span>
          {note ? <span className="home-tile__note">{note}</span> : null}
        </span>
      </Card>
      {menu ? (
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button className="home-tile__menu" variant="ghost" tone="muted" size="icon-xs" aria-label={t('page.more', { name })} />}>
            <Ellipsis aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">{menu}</DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </li>
  )
}
