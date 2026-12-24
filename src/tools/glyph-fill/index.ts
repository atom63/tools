import { renderPost } from '../../engine/post'
import { atom63Palettes } from '../ds/palettes'
import { createOccupancy, stampGlyphs } from '../occupancy'
import { GRAIN_PARAMETER, PALETTE_PARAMETER } from '../request'
import type { ToolDefinition, ToolPalettePreset, ToolRunRequest } from '../types'
import { computeGlyphFill, type GlyphFillMode } from './engine'
import { FACE_PARAMETER, FACE_PARAMETER_DEFINITION, getGlyphFont, loadGlyphFaces, loadGlyphFont, requestedFace } from './font'
import { renderGlyphUses } from './svg'

const palettes: ToolPalettePreset[] = [
  {
    id: 'paper-moss',
    label: '纸本 · 苔绿 Paper Moss',
    roles: { background: '#EEE6D6', ink: '#1F3326', accent: '#C8892B', secondary: '#7C8F6A' },
  },
  {
    id: 'night-brass',
    label: '夜墨 · 黄铜 Night Brass',
    roles: { background: '#15181C', ink: '#E9E1CF', accent: '#D6A63E', secondary: '#5F6B73' },
  },
  {
    id: 'clay-ink',
    label: '陶土 · 靛墨 Clay Ink',
    roles: { background: '#E7D3BD', ink: '#22304A', accent: '#C2502E', secondary: '#9A7B5F' },
  },
  {
    id: 'tide-signal',
    label: '潮汐 · 信号橙 Tide Signal',
    roles: { background: '#1E3440', ink: '#F0E9DA', accent: '#F06A2F', secondary: '#7FA3A8' },
  },
  ...atom63Palettes,
]

function num(value: unknown, fallback: number) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function escapeXml(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

function faceFor(parameters: ToolRunRequest['parameters']) {
  return requestedFace(parameters[FACE_PARAMETER], palettes.find((preset) => preset.id === parameters[PALETTE_PARAMETER])?.face)
}

function render(request: ToolRunRequest) {
  const font = getGlyphFont(faceFor(request.parameters), true)
  if (!font) throw new Error('Glyph Fill font is not loaded; call prepare() first')
  const { canvas, palette, parameters, inputs, seed } = request
  const result = computeGlyphFill(font, canvas, {
    container: inputs.container ?? '',
    fill: inputs.fill ?? '',
    detail: num(parameters['glyph.detail'], 48),
    fillScale: num(parameters['glyph.fillScale'], 0.9),
    mode: (['uniform', 'coverage', 'edge'].includes(String(parameters['glyph.mode']))
      ? parameters['glyph.mode']
      : 'coverage') as GlyphFillMode,
    threshold: num(parameters['glyph.threshold'], 0.5),
    seed,
    seedBlend: request.seedBlend,
  })

  const glyphs = renderGlyphUses(
    font,
    result.fillChars,
    result.placed.map((glyph) => ({ ...glyph, fill: palette[glyph.tone] ?? palette.ink })),
  )

  const post = renderPost(request.post, `grain-glyph-fill-${seed}`, seed)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}" role="img" aria-label="Glyph fill: ${escapeXml(inputs.container ?? '')}">
<defs>${glyphs.defs}${post.defs}</defs>
<rect width="100%" height="100%" fill="${palette.background}" />
${glyphs.body}
${post.overlay}
</svg>`

  const cells = result.grid ? result.grid.cols * result.grid.rows : 0
  const occupancy = createOccupancy(canvas.width, canvas.height)
  stampGlyphs(occupancy, result.placed)
  return {
    svg,
    occupancy,
    width: canvas.width,
    height: canvas.height,
    stats: {
      glyphCount: result.placed.length,
      cols: result.grid?.cols ?? 0,
      rows: result.grid?.rows ?? 0,
      fillRatio: cells ? Number((result.placed.length / cells).toFixed(3)) : 0,
      missingContainer: result.missingContainer ? 1 : 0,
      svgBytes: svg.length,
    },
  }
}

export const glyphFillTool: ToolDefinition = {
  id: 'glyph-fill',
  name: '字符变图案 Glyph Fill',
  description: '用一个字的轮廓当容器，用另一个字把它填满。',
  engineVersion: 'glyph-fill@1',
  ratios: ['4:5', '3:4', '1:1', '16:9', '9:16'],
  async prepare(loadAsset) {
    await loadGlyphFont(loadAsset)
  },
  prepareFor: (parameters, loadAsset) => loadGlyphFaces([faceFor(parameters)], loadAsset),
  inputs: [
    { id: 'container', kind: 'text', label: '容器字 Container', defaultValue: '森', minLength: 1, maxLength: 1 },
    { id: 'fill', kind: 'text', label: '填充字 Fill', defaultValue: '木', minLength: 1, maxLength: 8 },
  ],
  parameters: [
    { id: 'glyph.detail', hint: '网格细分。数值越高，填充字越小越多，轮廓越准。', kind: 'range', label: '细节 Detail', min: 12, max: 120, step: 1, defaultValue: 48 },
    { id: 'glyph.fillScale', hint: '每个填充字相对格子的大小。>1 会互相叠压。', kind: 'range', label: '缩放 Scale', min: 0.3, max: 1.6, step: 0.05, defaultValue: 0.9 },
    { id: 'glyph.mode', hint: '字号怎么变：全一样大、按覆盖率变化，或只沿边缘描一圈。', kind: 'select', label: '模式 Mode', options: ['uniform', 'coverage', 'edge'], optionLabels: { uniform: '均匀 Uniform', coverage: '覆盖率 Coverage', edge: '描边 Edge' }, defaultValue: 'coverage' },
    { id: 'glyph.threshold', hint: '格子被容器字盖住多少才放字。高 = 更瘦、边缘更干净。', kind: 'range', label: '阈值 Threshold', min: 0.1, max: 0.9, step: 0.05, defaultValue: 0.5 },
    {
      id: PALETTE_PARAMETER,
      hint: '整套配色；Atom63 预设会同时换成 DS 字体。',
      kind: 'select',
      label: '配色 Palette',
      options: palettes.map((preset) => preset.id),
      optionLabels: Object.fromEntries(palettes.map((preset) => [preset.id, preset.label])),
      defaultValue: palettes[0].id,
    },
    FACE_PARAMETER_DEFINITION,
    { id: GRAIN_PARAMETER, hint: '叠一层印刷颗粒，0 为关闭。', kind: 'range', label: '颗粒 Grain', min: 0, max: 1, step: 0.01, defaultValue: 0.08 },
  ],
  palettes,
  presets: [
    {
      id: 'forest',
      label: '森 / 木',
      inputs: { container: '森', fill: '木' },
      parameters: { 'glyph.detail': 44, 'glyph.fillScale': 0.95, 'glyph.mode': 'coverage', 'palette.preset': 'paper-moss' },
    },
    {
      id: 'light',
      label: '光 / 日月星',
      inputs: { container: '光', fill: '日月星' },
      parameters: { 'glyph.detail': 56, 'glyph.fillScale': 1.05, 'glyph.mode': 'edge', 'palette.preset': 'night-brass' },
    },
    {
      id: 'ampersand',
      label: '& / AND',
      inputs: { container: '&', fill: 'AND' },
      parameters: { 'glyph.detail': 36, 'glyph.fillScale': 0.85, 'glyph.mode': 'uniform', 'palette.preset': 'clay-ink' },
    },
    {
      id: 'rain',
      label: '雨 / 水',
      inputs: { container: '雨', fill: '水' },
      parameters: { 'glyph.detail': 72, 'glyph.fillScale': 1.3, 'glyph.mode': 'coverage', 'palette.preset': 'tide-signal' },
    },
  ],
  loopDefault: { parameterId: 'glyph.fillScale', to: 1.6 },
  run: render,
  summarize: (stats) => [
    { label: 'glyphs', value: String(stats.glyphCount ?? 0) },
    { label: 'grid', value: `${stats.cols ?? 0} x ${stats.rows ?? 0}` },
    { label: 'fill', value: `${Math.round((stats.fillRatio ?? 0) * 100)}%` },
    { label: 'svg', value: `${Math.round((stats.svgBytes ?? 0) / 1024)} KB` },
  ],
}
