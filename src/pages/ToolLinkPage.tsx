import { toast } from '@atom63/ui-react'
import { AppView } from '@atom63/ui-react/layout'
import { useEffect } from 'react'
import { TopBar } from '../components/TopBar'
import { useI18n } from '../i18n/context'
import { arrangeTyped } from '../layout-editor/openTyped'
import { addPage, startWithTool } from '../layout-editor/storage'
import { laysType, presetVersion } from '../layout-editor/typedConfig'
import { HOME_HREF, pageHref, toolPictureHref, type ToolSearch } from '../lib/routes'
import { tools } from '../tools'

interface ToolLinkPageProps extends ToolSearch {
  toolId: string
}

/**
 * A link to a tool from when each had a page of its own: it opens as a page of the layout editor, in place of
 * the link in the history. A picture is a new page, kept from its first change; a preset with type has to be
 * arranged first, so it is kept at once. A tool that does not exist leads home.
 */
export function ToolLinkPage({ toolId, seed, v, preset: presetId }: ToolLinkPageProps) {
  const { t } = useI18n()
  useEffect(() => {
    let cancelled = false
    const tool = tools.find(({ id }) => id === toolId)
    const preset = tool?.presets.find(({ id }) => id === presetId)
    if (v) toast.info(t('share.retired'), { id: 'share-retired' })
    if (!tool || !startWithTool(tool.id)) {
      toast.warning(t('tool.unknown', { id: toolId }), { id: 'tool-unknown' })
      window.location.replace(HOME_HREF)
    } else if (!preset || !laysType(preset.parameters)) {
      window.location.replace(toolPictureHref(tool.id, { seed, preset: (preset ?? tool.presets[0])?.id }))
    } else
      void arrangeTyped(presetVersion(tool, preset, seed)).then((page) => {
        if (cancelled) return
        const added = addPage(page)
        if (added) toast.info(t('page.typed.opened'), { id: 'page-typed' })
        else toast.error(t('page.notKept'), { id: 'page-typed' })
        window.location.replace(added ? pageHref(added) : HOME_HREF)
      })
    return () => {
      cancelled = true
    }
    // The link is opened once; the language only changes the message.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toolId, seed, v, presetId])
  return (
    <AppView chrome="flush" className="studio-shell" topBar={<TopBar section="layout" />}>
      <p className="typed-link" role="status">
        {t('page.typed.opening')}
      </p>
    </AppView>
  )
}
