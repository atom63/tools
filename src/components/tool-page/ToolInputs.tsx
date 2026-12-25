import { useI18n } from '../../i18n/context'
import { cropKey } from '../../tools/image/crop'
import { DEFAULT_MASK_CHOKE, DEFAULT_MASK_DEFRINGE, maskChokeKey, maskDefringeKey, maskToleranceKey } from '../../tools/request'
import { numberOr, type ToolSession } from '../../hooks/useToolSession'
import { TextareaField, TextField } from '../fields'
import { ImageInput } from '../ImageInput'
import type { WorkspaceFile } from '../../workspace/useWorkspaceFile'

/** The Source step: the tool's photo pickers and text inputs, and what is missing from them. */
export function ToolInputs({ session, workspace }: { session: ToolSession; workspace?: WorkspaceFile }) {
  const { t: tr } = useI18n()
  return (
    <>
      {session.toolInputs.map((input) =>
        input.kind === 'image' ? (
          <ImageInput
            key={input.id}
            input={input}
            value={session.state.inputs[input.id] ?? ''}
            tolerance={Number(session.state.inputs[maskToleranceKey(input.id)] ?? 0) || 0}
            crop={session.state.inputs[cropKey(input.id)] ?? ''}
            uploads={session.uploads}
            busy={session.upload.busy}
            error={session.upload.error}
            onUpload={(file) => void session.handleUpload(file)}
            onCropChange={(value) => session.setInput(cropKey(input.id), value)}
            configChoices={workspace?.configChoices}
            configValue={workspace?.configValue(input.id)}
            onConfigChoose={workspace ? (choice) => workspace.chooseConfig(input.id, choice) : undefined}
            onChange={(key) => session.chooseImage(input.id, key)}
            choke={numberOr(session.state.inputs[maskChokeKey(input.id)], DEFAULT_MASK_CHOKE)}
            defringe={numberOr(session.state.inputs[maskDefringeKey(input.id)], DEFAULT_MASK_DEFRINGE)}
            onToleranceChange={(value) => session.setInput(maskToleranceKey(input.id), String(value))}
            onChokeChange={(value) => session.setInput(maskChokeKey(input.id), String(value))}
            onDefringeChange={(value) => session.setInput(maskDefringeKey(input.id), String(value))}
          />
        ) : input.multiline ? (
          <TextareaField
            key={input.id}
            id={`tool-input-${input.id}`}
            label={input.label}
            maxRows={14}
            value={session.state.inputs[input.id] ?? ''}
            onChange={(value) => session.setInput(input.id, Array.from(value).slice(0, input.maxLength).join(''))}
          />
        ) : (
          <TextField
            key={input.id}
            id={`tool-input-${input.id}`}
            className="tool-text-input"
            label={input.label}
            value={session.state.inputs[input.id] ?? ''}
            onChange={(value) => session.setInput(input.id, Array.from(value).slice(-input.maxLength).join(''))}
          />
        ),
      )}
      {session.missing ? <p className="tool-warning">{tr('tool.missingGlyph')}</p> : null}
      {session.missingImage ? <p className="tool-warning">{tr('tool.missingImage')}</p> : null}
    </>
  )
}
