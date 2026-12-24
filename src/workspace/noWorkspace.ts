import { NO_CONFIG } from '../components/ImageInput'
import type { WorkspaceFile } from './useWorkspaceFile'

/** The workspace hook's stand-in on the public build: no file, no chains. Keeps the workspace code out of the bundle. */
export function noWorkspaceFile(): WorkspaceFile {
  return { status: 'ready', configChoices: [], configValue: () => NO_CONFIG, chooseConfig: () => undefined }
}
