import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbSeparator, Button, Kbd } from '@atom63/ui-react'
import { Search } from 'lucide-react'
import type { ReactNode } from 'react'
import { AppLogoSymbol } from './AppLogo'
import { useI18n } from '../i18n/context'
import { modifierLabel } from '../lib/keys'
import { HOME_HREF, LAYOUT_HREF, TOOLS_INDEX_HREF } from '../lib/routes'
import { workspaceEnabled } from '../workspace/api'
import { Preferences } from './Preferences'

interface TopBarProps {
  /** The page's heading for assistive tech (the tool's name). Leave it out where the page shows its own. */
  heading?: string
  /** The page is home: the mark alone stands for its name, which assistive tech reads as the heading. */
  home?: boolean
  /** After the home mark: the tool switcher on a tool page. */
  crumb?: ReactNode
  /** Opens the command palette; without it the bar has no search. */
  onSearch?: () => void
  /** Which section link is current. Without it the bar has no sections: an editor's bar is about its document. */
  section?: 'tools' | 'work' | 'layout'
  /** The page has the studio's rail, which carries the language and the appearance. */
  railed?: boolean
  /** The document's own controls, before search. */
  controls?: ReactNode
  /** The page's main action, at the very end. */
  action?: ReactNode
}

/**
 * The studio's top bar on the desktop, the same on the index and every tool, in the shape of the
 * design system's site header: on the start side the logo (home), the breadcrumb and the sections;
 * on the end side the document's controls, search (⌘K) as a compact button, the interface's settings
 * where no rail has them, and the page's main action last. What belongs to one tool lives in the panels.
 */
export function TopBar({ heading, home, crumb, onSearch, section, railed, controls, action }: TopBarProps) {
  const { t } = useI18n()
  return (
    <div className="top-bar">
      {heading ? <h1 className="visually-hidden">{heading}</h1> : null}
      <Breadcrumb className="top-bar__crumbs" aria-label={t('nav.label')}>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink className="top-bar__home" href={HOME_HREF} aria-label={t('nav.home')}>
              <AppLogoSymbol className="top-bar__mark" size={24} />
            </BreadcrumbLink>
          </BreadcrumbItem>
          {crumb ? (
            <>
              <BreadcrumbSeparator />
              <BreadcrumbItem>{crumb}</BreadcrumbItem>
            </>
          ) : null}
        </BreadcrumbList>
      </Breadcrumb>
      {home ? <h1 className="visually-hidden">{t('nav.home')}</h1> : null}
      {section ? <nav className="top-bar__sections" aria-label={t('nav.sections')}>
        <Button variant={section === 'tools' ? 'secondary' : 'ghost'} tone={section === 'tools' ? undefined : 'muted'} size="sm" render={<a href={workspaceEnabled ? TOOLS_INDEX_HREF : HOME_HREF} />} aria-current={section === 'tools' ? 'page' : undefined}>
          {t('index.tools')}
        </Button>
        <Button variant={section === 'layout' ? 'secondary' : 'ghost'} tone={section === 'layout' ? undefined : 'muted'} size="sm" render={<a href={LAYOUT_HREF} />} aria-current={section === 'layout' ? 'page' : undefined}>
          {t('page.title')}
        </Button>
      </nav> : null}
      <div className="top-bar__end">
        {controls}
        {/* Opens the palette, so it is a button; compact, like the design system's own header. */}
        {onSearch ? (
          <Button variant="outline" size="sm" className="top-bar__search" aria-label={t('search.placeholder')} aria-keyshortcuts="Meta+K Control+K" onClick={onSearch}>
            <Search aria-hidden />
            <Kbd size="sm">{modifierLabel()}K</Kbd>
          </Button>
        ) : null}
        {railed ? null : <Preferences />}
        {action}
      </div>
    </div>
  )
}
