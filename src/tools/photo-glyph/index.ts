import { renderPost } from '../../engine/post'
import { FACE_PARAMETER, FACE_PARAMETER_DEFINITION, getGlyphFont, loadGlyphFaces, loadGlyphFont, requestedFace } from '../glyph-fill/font'
import { renderGlyphUses } from '../glyph-fill/svg'
import { photoPalettes } from '../image/palettes'
import { loadSampleImages, SAMPLE_IMAGES } from '../image/store'
import { placeSubject } from '../image-stretch/engine'
import { resolveSubject } from '../mask'
import { createOccupancy, stampGlyphs } from '../occupancy'
import { PALETTE_PARAMETER } from '../request'
import type { ToolDefinition, ToolOutput, ToolRunRequest } from '../types'
import { computePhotoGlyph, type PhotoGlyphMode, type PhotoGlyphRegion } from './engine'

const MODES: PhotoGlyphMode[] = ['uniform', 'coverage', 'edge', 'tone']
const REGIONS: PhotoGlyphRegion[] = ['subject', 'ground']
const COLOURS = ['palette', 'photo'] as const
const FALLBACK_FILL = '●'

function num(value: unknown, fallback: number) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function pick<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return (options as readonly string[]).includes(String(value)) ? (value as T) : fallback
}

function faceFor(parameters: ToolRunRequest['parameters']) {
  return requestedFace(parameters[FACE_PARAMETER], photoPalettes.find((preset) => preset.id === parameters[PALETTE_PARAMETER])?.face)
}

function render(request: ToolRunRequest): ToolOutput {
  const font = getGlyphFont(faceFor(request.parameters), true)
  if (!font) throw new Error('Photo Glyph font is not loaded; call prepare() first')
  const { canvas, palette, parameters, inputs, seed } = request
  const empty = (reason: string, missingImage: number): ToolOutput => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}" role="img" aria-label="${reason}"><rect width="100%" height="100%" fill="${palette.background}" /></svg>`
    return { svg, width: canvas.width, height: canvas.height, stats: { glyphCount: 0, cols: 0, rows: 0, maskArea: 0, missingImage, svgBytes: svg.length } }
  }
  const subject = resolveSubject(inputs, 'subject')
  if (!subject) return empty('Photo glyph: no image', 1)

  const chars = Array.from(inputs.fill ?? '').filter((char) => char.trim() && font.outline(char))
  const fillChars = chars.length > 0 ? chars.slice(0, 24) : [FALLBACK_FILL]
  const region = pick(parameters['photo.region'], REGIONS, 'subject')
  const colourMode = pick(parameters['photo.colour'], COLOURS, 'palette')
  const placement = placeSubject(subject, canvas.content, region === 'ground' ? 0.14 : 0.04)
  const { placed, grid } = computePhotoGlyph(subject, placement, canvas.content, {
    chars: fillChars,
    detail: num(parameters['photo.detail'], 44),
    fillScale: num(parameters['photo.fillScale'], 0.95),
    mode: pick(parameters['photo.mode'], MODES, 'coverage'),
    region,
    seed,
    seedBlend: request.seedBlend,
  })

  const glyphs = renderGlyphUses(
    font,
    fillChars,
    placed.map((glyph) => ({
      ...glyph,
      fill: colourMode === 'photo' && glyph.photo && glyph.tone !== 'accent' ? glyph.photo : (palette[glyph.tone] ?? palette.ink),
    })),
    'pg',
  )

  const post = renderPost(request.post, `grain-photo-glyph-${seed}`, seed)
  const label = Array.from(inputs.fill ?? '').join('').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}" role="img" aria-label="Photo glyph: ${label}">
<defs>${glyphs.defs}${post.defs}</defs>
<rect width="100%" height="100%" fill="${palette.background}" />
${glyphs.body}
${post.overlay}
</svg>`

  const colours = new Set(placed.map((glyph) => glyph.photo)).size
  const occupancy = createOccupancy(canvas.width, canvas.height)
  stampGlyphs(occupancy, placed)
  return {
    svg,
    occupancy,
    width: canvas.width,
    height: canvas.height,
    // Thousands of <use> glyphs take the browser ~60 ms to paint as an SVG image; the stage draws
    // this list on a canvas instead. Grain is an SVG filter, so a grained picture stays SVG-only.
    scene: post.overlay ? undefined : { width: canvas.width, height: canvas.height, background: palette.background, paths: glyphs.paths, fills: glyphs.fills, glyphs: glyphs.glyphs },
    stats: {
      glyphCount: placed.length,
      cols: grid.cols,
      rows: grid.rows,
      maskArea: Number(subject.mask.area.toFixed(3)),
      photoColours: colourMode === 'photo' ? colours : 0,
      missingImage: 0,
      svgBytes: svg.length,
    },
  }
}

export const photoGlyphTool: ToolDefinition = {
  id: 'photo-glyph',
  name: '照片字形 Photo Glyph',
  description: '先从照片里抠出主体，再用汉字或一句话把剪影（或剪影外的底）填满，可以直接取照片的颜色。',
  engineVersion: 'photo-glyph@1',
  canvas: { width: 1600, height: 2000, marginRatio: 0.07 },
  ratios: ['4:5', '3:4', '1:1', '16:9', '9:16'],
  async prepare(loadAsset) {
    await Promise.all([loadGlyphFont(loadAsset), loadSampleImages(loadAsset)])
  },
  prepareFor: (parameters, loadAsset) => loadGlyphFaces([faceFor(parameters)], loadAsset),
  inputs: [
    { id: 'subject', kind: 'image', label: '主体图片 Subject', defaultValue: SAMPLE_IMAGES[0].key },
    { id: 'fill', kind: 'text', label: '填充字 / 句子 Fill', defaultValue: '梨', minLength: 1, maxLength: 24 },
  ],
  parameters: [
    { id: 'photo.detail', hint: '网格细分。数值越高，字越小越多，剪影越清楚。', kind: 'range', label: '细节 Detail', min: 12, max: 110, step: 1, defaultValue: 44 },
    { id: 'photo.fillScale', hint: '每个字相对格子的大小。>1 会互相叠压。', kind: 'range', label: '缩放 Scale', min: 0.3, max: 1.6, step: 0.01, defaultValue: 0.95 },
    {
      id: 'photo.mode',
      hint: '字号怎么变；明暗模式按照片亮度定字号，能看出体积。',
      kind: 'select',
      label: '模式 Mode',
      options: MODES,
      optionLabels: { uniform: '均匀 Uniform', coverage: '覆盖率 Coverage', edge: '描边 Edge', tone: '明暗 Tone' },
      defaultValue: 'coverage',
    },
    {
      id: 'photo.region',
      hint: '字填在主体里，还是填在主体外的负形里。',
      kind: 'select',
      label: '填哪里 Region',
      options: REGIONS,
      optionLabels: { subject: '主体 Subject', ground: '底 / 负形 Ground' },
      defaultValue: 'subject',
    },
    {
      id: 'photo.colour',
      hint: '字用配色，还是取照片在那个位置的颜色。',
      kind: 'select',
      label: '颜色 Colour',
      options: [...COLOURS],
      optionLabels: { palette: '配色 Palette', photo: '照片色 Photo' },
      defaultValue: 'palette',
    },
    {
      id: PALETTE_PARAMETER,
      hint: '整套配色；Atom63 预设会同时换成 DS 字体。',
      kind: 'select',
      label: '配色 Palette',
      options: photoPalettes.map((preset) => preset.id),
      optionLabels: Object.fromEntries(photoPalettes.map((preset) => [preset.id, preset.label])),
      defaultValue: photoPalettes[0].id,
    },
    FACE_PARAMETER_DEFINITION,
  ],
  palettes: photoPalettes,
  presets: [
    {
      id: 'lamp-tone',
      label: '台灯 · 照片色明暗',
      inputs: { subject: 'sample:table-lamp', fill: '光' },
      parameters: { 'photo.detail': 34, 'photo.fillScale': 1.1, 'photo.mode': 'tone', 'photo.region': 'subject', 'photo.colour': 'photo', 'palette.preset': 'studio-white' },
    },
    {
      id: 'chair-sentence',
      label: '椅子 · 一句话',
      inputs: { subject: 'sample:chair', fill: '一把椅子在等人坐下' },
      parameters: { 'photo.detail': 22, 'photo.fillScale': 0.92, 'photo.mode': 'coverage', 'photo.region': 'subject', 'photo.colour': 'palette', 'palette.preset': 'paper-moss' },
    },
    {
      id: 'pendant-ground',
      label: '吊灯 · 负形',
      inputs: { subject: 'sample:pendant', fill: '亮' },
      parameters: { 'photo.detail': 16, 'photo.fillScale': 0.9, 'photo.mode': 'coverage', 'photo.region': 'ground', 'photo.colour': 'palette', 'palette.preset': 'signal-blue' },
    },
    {
      id: 'lantern-tone',
      label: '灯笼 · 照片色',
      inputs: { subject: 'sample:lantern', fill: '灯' },
      parameters: { 'photo.detail': 30, 'photo.fillScale': 1, 'photo.mode': 'uniform', 'photo.region': 'subject', 'photo.colour': 'photo', 'palette.preset': 'paper-moss' },
    },
  ],
  loopDefault: { parameterId: 'photo.fillScale', to: 1.35 },
  run: render,
  summarize: (stats) => [
    { label: 'glyphs', value: String(stats.glyphCount ?? 0) },
    { label: 'grid', value: `${stats.cols ?? 0} x ${stats.rows ?? 0}` },
    { label: 'subject', value: `${Math.round((stats.maskArea ?? 0) * 100)}%` },
    { label: 'svg', value: `${Math.round((stats.svgBytes ?? 0) / 1024)} KB` },
  ],
}
