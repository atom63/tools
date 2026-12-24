import { Button, Popover, PopoverContent, PopoverTrigger } from '@atom63/ui-react'
import { ChevronDown } from 'lucide-react'
import { ImageInput, type UploadChoice } from '../components/ImageInput'
import { useI18n } from '../i18n/context'
import { cropKey } from '../tools/image/crop'
import { getToolImageInfo, SAMPLE_IMAGES } from '../tools/image/store'
import { DEFAULT_MASK_CHOKE, DEFAULT_MASK_DEFRINGE, maskChokeKey, maskDefringeKey, maskToleranceKey } from '../tools/request'
import type { ToolImageInputDefinition } from '../tools/types'
import type { Graphic, useGraphic } from './useGraphic'

export interface Uploads {
  list: UploadChoice[]
  busy: boolean
  error?: string
  /** Decodes and keeps a photo; resolves to its key, or undefined when it could not be read. */
  add: (file: File) => Promise<string | undefined>
}

interface PhotoPickerProps {
  input: ToolImageInputDefinition
  config: Graphic['config']
  graphic: ReturnType<typeof useGraphic>
  uploads: Uploads
  side: 'left' | 'bottom'
}

/** The photo a picture is made from, as one button; the library, the upload, the crop and the mask open from it. */
export function PhotoPicker({ input, config: { texts }, graphic: { photo, setPhoto, setInput }, uploads, side }: PhotoPickerProps) {
  const { sample: sampleName } = useI18n()
  const key = photo(input.id)
  const sample = SAMPLE_IMAGES.find((item) => item.key === key)
  const thumb = sample ? `${import.meta.env.BASE_URL}${sample.thumb}` : uploads.list.find((item) => item.key === key)?.href
  const name = sample ? sampleName(sample.key, sample.label) : (getToolImageInfo(key)?.label ?? '')
  return (
    <Popover>
      <PopoverTrigger render={<Button variant={side === 'left' ? 'ghost' : 'outline'} size="sm" className={side === 'left' ? 'layout-photo chooser' : 'layout-photo'} aria-label={`${input.label}: ${name}`} />}>
        {thumb ? <img className="layout-photo__thumb" src={thumb} alt="" /> : null}
        <span className="layout-photo__name">{name}</span>
        <ChevronDown aria-hidden />
      </PopoverTrigger>
      <PopoverContent side={side} align="start" className="layout-photo__panel">
        <ImageInput
          input={input}
          value={key}
          tolerance={Number(texts[maskToleranceKey(input.id)]) || 0}
          choke={Number(texts[maskChokeKey(input.id)] ?? DEFAULT_MASK_CHOKE)}
          defringe={Number(texts[maskDefringeKey(input.id)] ?? DEFAULT_MASK_DEFRINGE)}
          crop={texts[cropKey(input.id)] ?? ''}
          uploads={uploads.list}
          busy={uploads.busy}
          error={uploads.error}
          onUpload={(file) => void uploads.add(file).then((added) => added && setPhoto(input.id, added))}
          onChange={(chosen) => setPhoto(input.id, chosen)}
          onToleranceChange={(value) => setInput(maskToleranceKey(input.id), String(value))}
          onChokeChange={(value) => setInput(maskChokeKey(input.id), String(value))}
          onDefringeChange={(value) => setInput(maskDefringeKey(input.id), String(value))}
          onCropChange={(value) => setInput(cropKey(input.id), value)}
        />
      </PopoverContent>
    </Popover>
  )
}
