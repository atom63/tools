import { useI18n } from '../i18n/context'
import type { LayoutEditor } from './useLayoutEditor'

/** What is wrong with an element as it stands on the page; nothing when all is well. */
export function Notices({ editor: { notices, errors, lost }, id }: { editor: LayoutEditor; id: string }) {
  const { t } = useI18n()
  const lines = [
    ...notices.flatMap((notice) => {
      if (notice.id !== id) return []
      if ('px' in notice) return [t(notice.kind === 'wider' ? 'page.notice.wider' : 'page.notice.taller', { px: notice.px })]
      return [t(notice.kind === 'missing' ? 'page.notice.missing' : 'page.notice.cut', { text: notice.text })]
    }),
    ...(id in errors ? [t('page.notice.failed', { error: errors[id] })] : []),
    ...(lost.includes(id) ? [t('page.notice.lost')] : []),
  ]
  if (!lines.length) return null
  return (
    <div className="layout-notices" role="status">
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  )
}
