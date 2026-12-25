import { renderPost } from '../../engine/post'
import { loadSampleImages, SAMPLE_IMAGES } from '../image/store'
import { photoPalettes } from '../image/palettes'
import { resolveSubject } from '../mask'
import { createOccupancy, stampRect, stampSubject } from '../occupancy'
import { placeSubject } from '../image-stretch/engine'
import { GRAIN_PARAMETER, PALETTE_PARAMETER } from '../request'
import type { ToolDefinition, ToolOutput, ToolRunRequest } from '../types'

const VIEWS = ['cutout', 'silhouette', 'outline', 'check', 'photo'] as const
type View = (typeof VIEWS)[number]

const SOURCE_CODES = { alpha: 1, backdrop: 2, full: 3 } as const

function fmt(value: number, digits = 2) {
  return Number(value.toFixed(digits)).toString()
}

function render(request: ToolRunRequest): ToolOutput {
  const { canvas, palette, parameters, inputs, seed } = request
  const subject = resolveSubject(inputs, 'subject')
  if (!subject) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}"><rect width="100%" height="100%" fill="${palette.background}" /></svg>`
    return { svg, width: canvas.width, height: canvas.height, stats: { maskArea: 0, missingImage: 1, svgBytes: svg.length } }
  }
  const view = (VIEWS as readonly string[]).includes(String(parameters['mask.view'])) ? (parameters['mask.view'] as View) : 'cutout'
  const { image, mask } = subject
  // The check view and the photo itself are whole; the others frame the subject.
  const whole = view === 'check' || view === 'photo'
  const placement =
    whole
      ? (() => {
          const box = canvas.content
          const s = Math.min(box.w / image.width, box.h / image.height)
          return { s, x: box.x + (box.w - image.width * s) / 2, y: box.y + (box.h - image.height * s) / 2 }
        })()
      : placeSubject(subject, canvas.content, 0.06)
  const transform = `translate(${fmt(placement.x)} ${fmt(placement.y)}) scale(${fmt(placement.s, 5)})`
  const outlineWidth = fmt(Math.max(1.5, Math.min(canvas.width, canvas.height) / 600) / placement.s, 3)

  let body: string
  if (view === 'cutout') {
    body = `<g transform="${transform}"><use href="#sm-cut" /></g>`
  } else if (view === 'silhouette') {
    body = `<g transform="${transform}"><path d="${subject.path}" fill="${palette.ink}" fill-rule="evenodd" /></g>`
  } else if (view === 'outline') {
    body = `<g transform="${transform}"><g opacity="0.16"><use href="#sm-cut" /></g><path d="${subject.path}" fill="none" stroke="${palette.ink}" stroke-width="${outlineWidth}" stroke-linejoin="round" /></g>`
  } else if (view === 'photo') {
    body = `<g transform="${transform}"><use href="#sm-src" /></g>`
  } else {
    // Photo, with everything outside the mask washed in the accent colour.
    const frame = `M0 0H${image.width}V${image.height}H0Z`
    body = `<g transform="${transform}"><use href="#sm-src" /><path d="${frame}${subject.path}" fill="${palette.accent}" fill-opacity="0.55" fill-rule="evenodd" /><path d="${subject.path}" fill="none" stroke="${palette.accent}" stroke-width="${outlineWidth}" /></g>`
  }

  const post = renderPost(request.post, `grain-subject-mask-${seed}`, seed)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}" role="img" aria-label="Subject mask">
<defs>
<image id="sm-src" width="${image.width}" height="${image.height}" preserveAspectRatio="none" href="${subject.href}" />
<clipPath id="sm-subject" clipPathUnits="userSpaceOnUse"><path clip-rule="evenodd" d="${subject.path}" /></clipPath>
<g id="sm-cut" clip-path="url(#sm-subject)"><use href="#sm-src" /></g>
${post.defs}
</defs>
<rect width="100%" height="100%" fill="${palette.background}" />
${body}
${post.overlay}
</svg>`

  const occupancy = createOccupancy(canvas.width, canvas.height)
  if (whole) stampRect(occupancy, placement.x, placement.y, image.width * placement.s, image.height * placement.s)
  else stampSubject(occupancy, subject, placement)
  return {
    svg,
    occupancy,
    width: canvas.width,
    height: canvas.height,
    stats: {
      maskArea: Number(mask.area.toFixed(3)),
      tolerance: mask.tolerance,
      source: SOURCE_CODES[mask.source],
      missingImage: 0,
      svgBytes: svg.length,
    },
  }
}

export const subjectMaskTool: ToolDefinition = {
  id: 'subject-mask',
  name: '主体抠图 Subject Mask',
  description: '上传一张白底或纯色背景的照片，抠出主体轮廓。其他图像工具都用这一层。',
  engineVersion: 'subject-mask@1',
  canvas: { width: 1600, height: 2000, marginRatio: 0.07 },
  ratios: ['4:5', '3:4', '1:1', '16:9', '9:16'],
  async prepare(loadAsset) {
    await loadSampleImages(loadAsset)
  },
  inputs: [{ id: 'subject', kind: 'image', label: '主体图片 Subject', defaultValue: SAMPLE_IMAGES[0].key }],
  parameters: [
    {
      id: 'mask.view',
      hint: '看抠图结果的方式；检查模式用棋盘格暴露毛边；整张照片不抠图，保留原色。',
      kind: 'select',
      label: '显示 View',
      options: [...VIEWS],
      optionLabels: { cutout: '抠图 Cutout', silhouette: '剪影 Silhouette', outline: '轮廓 Outline', check: '检查 Check', photo: '整张照片 Photo' },
      defaultValue: 'cutout',
    },
    {
      id: PALETTE_PARAMETER,
      hint: '剪影和底的颜色。',
      kind: 'select',
      label: '配色 Palette',
      options: photoPalettes.map((preset) => preset.id),
      optionLabels: Object.fromEntries(photoPalettes.map((preset) => [preset.id, preset.label])),
      defaultValue: photoPalettes[0].id,
    },
    { id: GRAIN_PARAMETER, hint: '叠一层印刷颗粒，0 为关闭。', kind: 'range', label: '颗粒 Grain', min: 0, max: 1, step: 0.01, defaultValue: 0 },
  ],
  palettes: photoPalettes,
  presets: [
    { id: 'check', label: '检查 · 台灯', inputs: { subject: 'sample:table-lamp' }, parameters: { 'mask.view': 'check', 'palette.preset': 'studio-white' } },
    { id: 'cutout', label: '抠图 · 椅子', inputs: { subject: 'sample:chair' }, parameters: { 'mask.view': 'cutout', 'palette.preset': 'signal-blue' } },
    { id: 'silhouette', label: '剪影 · 吊灯', inputs: { subject: 'sample:pendant' }, parameters: { 'mask.view': 'silhouette', 'palette.preset': 'paper-moss' } },
    { id: 'outline', label: '轮廓 · 边几', inputs: { subject: 'sample:side-table' }, parameters: { 'mask.view': 'outline', 'palette.preset': 'night-brass' } },
  ],
  run: render,
  summarize: (stats) => [
    { label: 'subject', value: `${Math.round((stats.maskArea ?? 0) * 100)}%` },
    { label: 'source', value: ['—', 'alpha', 'backdrop', 'full frame'][stats.source ?? 0] ?? '—' },
    { label: 'tolerance', value: String(stats.tolerance ?? 0) },
    { label: 'svg', value: `${Math.round((stats.svgBytes ?? 0) / 1024)} KB` },
  ],
}
