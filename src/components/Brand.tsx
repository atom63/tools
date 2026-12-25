import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator, Button } from '@atom63/ui-react'
import type { ReactNode } from 'react'
import { AppLogoSymbol } from './AppLogo'
import { useI18n } from '../i18n/context'
import { HOME_HREF } from '../lib/routes'
import { AppearanceMenu } from './AppearanceMenu'
import { LOCALE_SWITCH_LABELS } from '../i18n/locale'
import { Languages } from 'lucide-react'

/**
 * The studio mark at the top of each page; its name is only for assistive tech. The buttons at the end switch the interface
 * language and open the appearance.
 *
 * With `crumb` the row is a breadcrumb: the mark links home to the index and the crumb (the
 * tool switcher, or the page name) follows it. That one row is how every page finds its place.
 */
export function Brand({ crumb, heading }: { crumb?: ReactNode; heading?: string }) {
  const { locale, setLocale, t } = useI18n()
  const other = locale === 'zh' ? 'en' : 'zh'
  return (
    <div className={crumb ? 'brand brand--crumbs' : 'brand'}>
      {crumb && heading ? <h1 className="visually-hidden">{heading}</h1> : null}
      {crumb ? (
        <Breadcrumb className="brand__crumbs" aria-label={t('nav.label')}>
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink className="brand__home" href={HOME_HREF} aria-label={t('nav.home')}>
                <AppLogoSymbol className="brand__mark" size={32} />
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>{crumb}</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
      ) : (
        <>
          <AppLogoSymbol className="brand__mark" size={32} />
          <h1 className="visually-hidden">{t('nav.home')}</h1>
        </>
      )}
      <AppearanceMenu className="brand__mode" />
      <Button className="brand__language" variant="ghost" tone="muted" size="icon-sm" lang={other === 'zh' ? 'zh-CN' : 'en'} aria-label={LOCALE_SWITCH_LABELS[other]} onClick={() => setLocale(other)}>
        <Languages aria-hidden />
      </Button>
    </div>
  )
}
