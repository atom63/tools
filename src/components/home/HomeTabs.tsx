import { TabBar } from '@atom63/ui-react'
import { Files, Images, Shapes } from 'lucide-react'
import { useI18n } from '../../i18n/context'
import { GRAPHICS_HREF, HOME_HREF, LIBRARY_HREF } from '../../lib/routes'

/** The places the phone's bar goes to: the pages kept here, the finished posters, and the graphics a page can start from. */
export type HomePlace = 'mine' | 'library' | 'graphics'

/** The bar at the foot of the phone's first screens. */
export function HomeTabs({ current }: { current: HomePlace }) {
  const { t } = useI18n()
  return (
    <TabBar
      label={t('nav.places')}
      items={[
        { href: HOME_HREF, icon: <Files />, label: t('index.mine'), current: current === 'mine' },
        { href: LIBRARY_HREF, icon: <Images />, label: t('library.title'), current: current === 'library' },
        { href: GRAPHICS_HREF, icon: <Shapes />, label: t('nav.graphics'), current: current === 'graphics' },
      ]}
    />
  )
}
