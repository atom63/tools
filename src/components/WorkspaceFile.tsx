import { AppView } from '@atom63/ui-react/layout'
import { useI18n } from '../i18n/context'
import { configName } from '../workspace/api'
import { TopBar } from './TopBar'

/** The crumb while editing a workspace file: its name, then its tool (fixed: another tool would be another file). */
export function WorkspaceCrumb({ path, toolName }: { path: string; toolName?: string }) {
  return (
    <span className="workspace-crumb">
      <span className="workspace-crumb__name">{configName(path)}</span>
      {toolName && <span className="workspace-crumb__tool">{toolName}</span>}
    </span>
  )
}

/** A workspace file that cannot open says why, instead of an editor whose changes would go nowhere. */
export function WorkspaceOpenError({ path, error }: { path: string; error: string }) {
  const { t } = useI18n()
  return (
    <AppView chrome="flush" className="studio-shell workspace" topBar={<TopBar section="work" crumb={<WorkspaceCrumb path={path} />} />}>
      <div className="workspace__content">
        <div className="workspace-open-error" role="alert">
          <p>{t('workspace.openFailed', { name: configName(path), error })}</p>
        </div>
      </div>
    </AppView>
  )
}
