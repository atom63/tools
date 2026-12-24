import type { I18n } from '../i18n/context'

export const EXPORT_SCALES = [1, 2, 4] as const
export type ExportScale = (typeof EXPORT_SCALES)[number]

/** The export size choices, with the pixel size and what each is for: 1x preview, 2x screen, 4x print. */
export function exportScaleOptions(t: I18n['t'], canvas: { width: number; height: number }, scales: readonly ExportScale[]) {
  return scales.map((scale) => ({
    value: String(scale),
    label: t('export.scaleOption', {
      scale,
      width: canvas.width * scale,
      height: canvas.height * scale,
      use: t(scale === 1 ? 'export.usePreview' : scale === 2 ? 'export.useScreen' : 'export.usePrint'),
    }),
  }))
}
