import { renderPost } from '../../engine/post'
import { CAPTION_INPUT, captionTitle, editionNumber } from '../annotation'
import { photoPalettes } from '../image/palettes'
import { getToolImage, loadSampleImages, SAMPLE_IMAGES } from '../image/store'
import { placeSubject } from '../image-stretch/engine'
import { resolveSubject } from '../mask'
import { createOccupancy, stampSubject } from '../occupancy'
import { PALETTE_PARAMETER } from '../request'
import { toolRng } from '../seed'
import { getFace, loadFaces, type FaceName } from '../layout/face'
import type { ToolDefinition, ToolInputValues, ToolOutput, ToolPalettePreset, ToolParameterValues, ToolRunRequest } from '../types'
import { measureSubject } from './facts'
import { arrange, bootProgress, sheetRepeats, polyline, polylineLength, type Layout } from './layout'
import type { Flavor, ModuleContext, Script } from './modules'
import { TextKit, type LabelFaces } from './text'
import { renderWidgets } from './widget'
import { FILTER_CELL, renderFilteredSubject, type ImageFilter } from './filter'
import { symbolDeck } from './symbols'

const FLAVORS = ['label', 'hud'] as const
const LAYOUTS = ['corners', 'strip', 'both', 'widget'] as const
const SCRIPTS = ['en', 'zh', 'mix'] as const
const FILTERS = ['photo', 'dither', 'pixel', 'halftone'] as const
const ENGINE = 'micrographics@1'

function num(value: unknown, fallback: number) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function pick<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return (options as readonly string[]).includes(String(value)) ? (value as T) : fallback
}

function fmt(value: number, digits = 2) {
  return Number(value.toFixed(digits)).toString()
}

/**
 * Palettes: the photo set, plus a phosphor HUD ground. The subject keeps its own colours;
 * the ink draws every micrographic and the accent marks one or two cues (the big number and
 * the measured points).
 */
const palettes: ToolPalettePreset[] = [
  ...photoPalettes.slice(0, 4),
  {
    id: 'hud-phosphor',
    label: '荧光屏 HUD Phosphor',
    roles: { background: '#0D1110', ink: '#D5E4D8', accent: '#9BFF5C', secondary: '#4E5F55' },
  },
  ...photoPalettes.slice(4),
]

/** The subject's name in Chinese and in English: the caption if there is one, else the sample's label or the file name. */
function subjectNames(inputs: ToolInputValues) {
  const caption = captionTitle(inputs, '')
  const image = getToolImage(inputs.subject)
  const label = image?.label ?? ''
  const [zh, ...rest] = image?.key.startsWith('sample:') ? label.split(' ') : [label.replace(/\.[a-z0-9]+$/i, '')]
  const en = (rest.join(' ') || zh).toUpperCase()
  const ascii = (text: string) => text.replace(/[^\x20-\x7E]/g, '').trim()
  if (caption) return { zh: caption, en: ascii(caption.toUpperCase()) || ascii(en) || 'SUBJECT', titled: true }
  return { zh: zh || '样本', en: ascii(en) || 'SUBJECT', titled: caption !== undefined }
}

/**
 * Type by script: Latin and digits always in the monospaced label face. Han at display size is
 * 黑体 on a label sheet and a heavy Song on a HUD sheet; Han at label
 * size is a sans of the label's own weight, loaded only for sheets that set Chinese labels.
 */
function facesFor(parameters: ToolParameterValues): FaceName[] {
  const names: FaceName[] = []
  if (pick(parameters['micro.flavor'], FLAVORS, 'label') === 'hud') names.push('hanSong')
  if (pick(parameters['micro.script'], SCRIPTS, 'en') !== 'en') names.push('hanText', 'hanTextBold', 'hanTextLight')
  return names
}

function labelFaces(parameters: ToolParameterValues, u: number): LabelFaces {
  const regular = getFace('mono')
  const bold = getFace('monoBold')
  const light = getFace('monoLight')
  const sans = getFace('hanSans')
  if (!regular || !bold || !light || !sans) throw new Error('Micrographics faces are not loaded; call prepare() first')
  // Only the faces this sheet asked for: a face another sheet loaded earlier in the same worker must not change it.
  const wanted = facesFor(parameters)
  const face = (name: FaceName) => (wanted.includes(name) ? getFace(name) : undefined)
  return { regular, bold, light, hanDisplay: face('hanSong') ?? sans, hanText: face('hanText'), hanTextBold: face('hanTextBold'), hanTextLight: face('hanTextLight'), displayFrom: 16 * u }
}

function render(request: ToolRunRequest): ToolOutput {
  const { canvas, parameters, inputs, seed } = request
  const palette = request.palette
  const flavor = pick(parameters['micro.flavor'], FLAVORS, 'label') as Flavor
  const layoutChoice = pick(parameters['micro.layout'], LAYOUTS, 'corners')
  const layout: Layout = layoutChoice === 'widget' ? 'corners' : layoutChoice
  const script = pick(parameters['micro.script'], SCRIPTS, 'en') as Script
  const density = Math.min(1, Math.max(0, num(parameters['micro.density'], 0.5)))
  const filter = pick(parameters['micro.image'], FILTERS, 'photo') as ImageFilter
  const boot = Math.min(1, Math.max(0, num(parameters['micro.boot'], 1)))
  // Callouts follow the density: one at the sparsest, four at the densest.
  const callouts = 1 + Math.round(density * 3)
  // One unit per thousandth of the short side, so every ratio draws modules at the same size.
  const u = Math.min(canvas.width, canvas.height) / 1000

  const subject = resolveSubject(inputs, 'subject')
  if (!subject) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}"><rect width="100%" height="100%" fill="${palette.background}" /></svg>`
    return { svg, width: canvas.width, height: canvas.height, stats: { modules: 0, callouts: 0, zones: 0, glyphs: 0, maskArea: 0, missingImage: 1, svgBytes: svg.length } }
  }

  const names = subjectNames(inputs)
  const text = new TextKit(labelFaces(parameters, u))
  const rng = toolRng(seed, request.seedBlend, (s) => s * 7919 + 63)
  const content = canvas.content
  // The subject is placed first (in what the strip leaves), then the micrographics fill around it.
  const stripArea = layout === 'corners' ? content : { ...content, h: content.h - 174 * u }
  const placement = placeSubject(subject, stripArea, layout === 'corners' ? 0.16 : 0.1)
  const facts = measureSubject(subject, placement)
  const occupancy = createOccupancy(canvas.width, canvas.height)

  const ctx: ModuleContext = {
    text,
    u,
    ink: palette.ink,
    accent: palette.accent,
    background: palette.background,
    rng,
    facts,
    flavor,
    script,
    symbols: symbolDeck(rng.next),
    info: { nameZh: names.zh, nameEn: names.en, seed, edition: editionNumber(seed), engine: ENGINE, canvas: { width: canvas.width, height: canvas.height } },
  }
  const image = subject.image
  const post = renderPost(request.post, `grain-micro-${seed}`, seed)
  const open = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}" role="img" aria-label="Micrographics">`
  const defs = (glyphs: string) => `<defs>
<image id="mg-img" width="${image.width}" height="${image.height}" preserveAspectRatio="none" href="${subject.href}" />
<clipPath id="mg-subject" clipPathUnits="userSpaceOnUse"><path clip-rule="evenodd" d="${subject.path}" /></clipPath>
${glyphs}
${post.defs}
</defs>`

  // Widget: the micrographics leave the photo and gather into cards; the subject shrinks to a thumbnail in some of them.
  if (layoutChoice === 'widget') {
    const widgets = renderWidgets(ctx, content, subject, occupancy, boot, palette, density, filter)
    const svg = `${open}
${defs(text.defs())}
<rect width="100%" height="100%" fill="${palette.background}" />
${widgets.svg}
${post.overlay}
</svg>`
    return {
      svg,
      width: canvas.width,
      height: canvas.height,
      occupancy,
      stats: { modules: widgets.modules, repeats: widgets.repeats, callouts: 0, zones: widgets.widgets, glyphs: text.glyphCount, maskArea: Number(subject.mask.area.toFixed(3)), missingImage: 0, svgBytes: svg.length },
    }
  }

  stampSubject(occupancy, subject, placement)
  const sheet = arrange(ctx, content, occupancy, { layout, density, callouts, titled: names.titled })

  // Boot order: reading order (top to bottom, then left to right), callouts last.
  const items = [...sheet.placed].sort((a, b) => (a.zone === 'callout' ? 1 : 0) - (b.zone === 'callout' ? 1 : 0) || a.y - b.y || a.x - b.x)
  const progressOf = new Map(items.map((item, i) => [item, bootProgress(boot, i, items.length)]))
  const hair = fmt(Math.max(1, u * (flavor === 'hud' ? 0.8 : 1)))

  const blocks = items
    .map((item) => {
      const p = progressOf.get(item) ?? 1
      const body = item.block.draw(p)
      if (!body) return ''
      return `<g transform="translate(${fmt(item.x)} ${fmt(item.y)})">${body}</g>`
    })
    .join('')

  // Rules grow from their start with the sheet.
  const rules = sheet.rules
    .map((rule) => {
      const t = Math.min(1, boot * 1.4)
      if (t <= 0) return ''
      return `M${fmt(rule.x1)} ${fmt(rule.y1)}L${fmt(rule.x1 + (rule.x2 - rule.x1) * t)} ${fmt(rule.y1 + (rule.y2 - rule.y1) * t)}`
    })
    .join('')

  // Leaders draw out from the measured point; the point is a ring with an accent dot.
  const leaders = sheet.leaders
    .map((leader) => {
      const p = progressOf.get(leader.label) ?? 1
      if (p <= 0) return ''
      const length = polylineLength(leader.points)
      const dash = p < 1 ? ` stroke-dasharray="${fmt(length * Math.min(1, p * 1.6))} ${fmt(length)}"` : ''
      return (
        `<path d="${polyline(leader.points)}" fill="none" stroke="${palette.ink}" stroke-width="${hair}"${dash} />` +
        `<circle cx="${fmt(leader.at.x)}" cy="${fmt(leader.at.y)}" r="${fmt(6 * u)}" fill="none" stroke="${palette.ink}" stroke-width="${hair}" />` +
        `<circle cx="${fmt(leader.at.x)}" cy="${fmt(leader.at.y)}" r="${fmt(2.6 * u)}" fill="${palette.accent}" />`
      )
    })
    .join('')

  // HUD: brackets around the subject's box and a crosshair on its centroid. Label: crop marks at the content corners.
  let frame = ''
  const frameT = Math.min(1, boot * 2)
  if (frameT > 0) {
    if (flavor === 'hud') {
      const { box, centroid } = facts
      const m = 14 * u
      const arm = Math.min(box.w, box.h) * 0.08 * frameT + 6 * u
      const x0 = box.x - m
      const y0 = box.y - m
      const x1 = box.x + box.w + m
      const y1 = box.y + box.h + m
      const c = 9 * u
      frame =
        `<path d="M${fmt(x0)} ${fmt(y0 + arm)}V${fmt(y0)}H${fmt(x0 + arm)}M${fmt(x1 - arm)} ${fmt(y0)}H${fmt(x1)}V${fmt(y0 + arm)}M${fmt(x1)} ${fmt(y1 - arm)}V${fmt(y1)}H${fmt(x1 - arm)}M${fmt(x0 + arm)} ${fmt(y1)}H${fmt(x0)}V${fmt(y1 - arm)}" fill="none" stroke="${palette.ink}" stroke-width="${fmt(Math.max(1.5, u * 1.6))}" />` +
        `<path d="M${fmt(centroid.x - c)} ${fmt(centroid.y)}H${fmt(centroid.x - c * 0.35)}M${fmt(centroid.x + c * 0.35)} ${fmt(centroid.y)}H${fmt(centroid.x + c)}M${fmt(centroid.x)} ${fmt(centroid.y - c)}V${fmt(centroid.y - c * 0.35)}M${fmt(centroid.x)} ${fmt(centroid.y + c * 0.35)}V${fmt(centroid.y + c)}" stroke="${palette.ink}" stroke-width="${hair}" />`
    } else {
      const m = 10 * u
      const arm = 16 * u * frameT
      const { x, y, w, h } = content
      frame = `<path d="M${fmt(x - m)} ${fmt(y)}h${fmt(-arm)}M${fmt(x)} ${fmt(y - m)}v${fmt(-arm)}M${fmt(x + w + m)} ${fmt(y)}h${fmt(arm)}M${fmt(x + w)} ${fmt(y - m)}v${fmt(-arm)}M${fmt(x - m)} ${fmt(y + h)}h${fmt(-arm)}M${fmt(x)} ${fmt(y + h + m)}v${fmt(arm)}M${fmt(x + w + m)} ${fmt(y + h)}h${fmt(arm)}M${fmt(x + w)} ${fmt(y + h + m)}v${fmt(arm)}" stroke="${palette.ink}" stroke-width="${hair}" />`
    }
  }

  const transform = `translate(${fmt(placement.x)} ${fmt(placement.y)}) scale(${fmt(placement.s, 5)})`
  const cutout = filter === 'photo' ? `<g transform="${transform}"><g clip-path="url(#mg-subject)"><use href="#mg-img" /></g></g>` : renderFilteredSubject(subject, placement, filter, FILTER_CELL[filter] * u, palette).svg
  const ink = (svg: string) => svg.replaceAll('currentColor', palette.ink)
  const svg = `${open}
${defs(text.defs())}
<rect width="100%" height="100%" fill="${palette.background}" />
${cutout}
${frame}
${rules ? `<path d="${rules}" fill="none" stroke="${palette.ink}" stroke-width="${hair}" />` : ''}
${leaders}
<g fill="${palette.ink}">${ink(blocks)}</g>
${post.overlay}
</svg>`

  return {
    svg,
    width: canvas.width,
    height: canvas.height,
    occupancy,
    stats: {
      modules: sheet.placed.filter((item) => item.zone !== 'callout' && item.zone !== 'accent').length,
      accents: sheet.placed.filter((item) => item.zone === 'accent').length,
      has_monogram: sheet.placed.filter((item) => item.block.kind === 'monogram').length,
      has_symbols: sheet.placed.filter((item) => item.block.kind === 'symbols').length,
      has_emblem: sheet.placed.filter((item) => item.block.kind === 'emblem').length,
      has_sign: sheet.placed.filter((item) => item.block.kind === 'sign').length,
      heroes: sheet.placed.filter((item) => item.tier === 'hero').length,
      repeats: sheetRepeats(sheet.placed.filter((item) => item.zone !== 'callout' && item.zone !== 'accent').map((item) => item.block.kind)) + ctx.symbols.repeats,
      callouts: sheet.leaders.length,
      zones: sheet.zones,
      glyphs: text.glyphCount,
      maskArea: Number(subject.mask.area.toFixed(3)),
      missingImage: 0,
      svgBytes: svg.length,
    },
  }
}

export const micrographicsTool: ToolDefinition = {
  id: 'micrographics',
  name: '微图形 Micrographics',
  description: '在主体四周排满工业标签和 HUD 式的小字、条码、标记和读数，每个数值都从这张图里量出来。',
  engineVersion: ENGINE,
  canvas: { width: 1600, height: 2000, marginRatio: 0.06 },
  // 16:9 stays closed: the HUD wall and the component card keep portrait columns on a landscape sheet.
  ratios: ['4:5', '3:4', '1:1', '9:16'],
  async prepare(loadAsset) {
    await Promise.all([loadSampleImages(loadAsset), loadFaces(['mono', 'monoBold', 'monoLight', 'hanSans'], loadAsset)])
  },
  prepareFor: (parameters, loadAsset) => loadFaces(facesFor(parameters), loadAsset),
  inputs: [{ id: 'subject', kind: 'image', label: '主体图片 Subject', defaultValue: SAMPLE_IMAGES[0].key }, CAPTION_INPUT],
  parameters: [
    {
      id: 'micro.flavor',
      hint: '标签：浅底印刷感的产品标签。HUD：深色屏幕上的读数和准星。',
      kind: 'select',
      label: '风格 Flavor',
      options: [...FLAVORS],
      optionLabels: { label: '工业标签 Label', hud: 'HUD 读数 HUD' },
      defaultValue: 'label',
    },
    {
      id: 'micro.layout',
      hint: '小图形放在哪：四角成簇、底部一条、两者都有，或单独收进组件卡片（密度决定 1、2 或 3 张，每张结构都不同）。',
      kind: 'select',
      label: '排布 Layout',
      options: [...LAYOUTS],
      optionLabels: { corners: '四角 Corners', strip: '底条 Strip', both: '四角 + 底条 Both', widget: '组件 Widget' },
      defaultValue: 'corners',
    },
    { id: 'micro.density', hint: '每簇放几个模块、占几个角，引线也随之从 1 条加到 4 条。', kind: 'range', label: '密度 Density', min: 0, max: 1, step: 0.05, defaultValue: 0.5 },
    {
      id: 'micro.image',
      hint: '主体图片的画法：原照片，或 1-bit 抖动、像素块、半调网点，像印在标签上或显示在屏幕上。',
      kind: 'select',
      label: '图像 Image',
      options: [...FILTERS],
      optionLabels: { photo: '照片 Photo', dither: '抖动 Dither', pixel: '像素 Pixel', halftone: '网点 Halftone' },
      defaultValue: 'photo',
    },
    {
      id: 'micro.script',
      hint: '标签文字用英文、中文，或中英日混排。',
      kind: 'select',
      label: '文字 Script',
      options: [...SCRIPTS],
      optionLabels: { en: '英文 English', zh: '中文 Chinese', mix: '中英日 Mixed' },
      defaultValue: 'en',
    },
    { id: 'micro.boot', hint: '开机动画进度：文字逐字打出、引线伸出、模块依次出现。1 = 全部显示。', kind: 'range', label: '启动 Boot', min: 0, max: 1, step: 0.01, defaultValue: 1 },
    {
      id: PALETTE_PARAMETER,
      hint: '整套配色：底色、小图形的墨色和强调色。',
      kind: 'select',
      label: '配色 Palette',
      options: palettes.map((preset) => preset.id),
      optionLabels: Object.fromEntries(palettes.map((preset) => [preset.id, preset.label])),
      defaultValue: palettes[0].id,
    },
  ],
  palettes,
  presets: [
    {
      id: 'lamp-label',
      label: '台灯 · 产品标签',
      inputs: { subject: 'sample:table-lamp' },
      parameters: { 'micro.flavor': 'label', 'micro.layout': 'corners', 'micro.density': 0.6, 'micro.image': 'photo', 'micro.script': 'en', 'micro.boot': 1, 'palette.preset': 'studio-white' },
    },
    {
      id: 'chair-strip',
      label: '椅子 · 底条规格',
      inputs: { subject: 'sample:chair' },
      parameters: { 'micro.flavor': 'label', 'micro.layout': 'both', 'micro.density': 0.5, 'micro.image': 'photo', 'micro.script': 'mix', 'micro.boot': 1, 'palette.preset': 'paper-moss' },
    },
    {
      id: 'lantern-hud',
      label: '灯笼 · HUD',
      inputs: { subject: 'sample:lantern' },
      parameters: { 'micro.flavor': 'hud', 'micro.layout': 'corners', 'micro.density': 0.8, 'micro.image': 'photo', 'micro.script': 'en', 'micro.boot': 1, 'palette.preset': 'hud-phosphor' },
    },
    {
      id: 'pendant-hud-zh',
      label: '吊灯 · 中文 HUD',
      inputs: { subject: 'sample:pendant' },
      parameters: { 'micro.flavor': 'hud', 'micro.layout': 'both', 'micro.density': 0.5, 'micro.image': 'photo', 'micro.script': 'zh', 'micro.boot': 1, 'palette.preset': 'night-brass' },
    },
    {
      id: 'lamp-widget',
      label: '台灯 · 组件卡片',
      inputs: { subject: 'sample:table-lamp' },
      parameters: { 'micro.flavor': 'label', 'micro.layout': 'widget', 'micro.density': 0, 'micro.image': 'photo', 'micro.script': 'en', 'micro.boot': 1, 'palette.preset': 'studio-white' },
    },
    {
      id: 'lantern-widgets-hud',
      label: '灯笼 · HUD 组件墙',
      inputs: { subject: 'sample:lantern' },
      parameters: { 'micro.flavor': 'hud', 'micro.layout': 'widget', 'micro.density': 0.8, 'micro.image': 'photo', 'micro.script': 'en', 'micro.boot': 1, 'palette.preset': 'hud-phosphor' },
    },
    {
      id: 'donut-dither',
      label: '甜甜圈 · 抖动标签',
      inputs: { subject: 'sample:donut' },
      parameters: { 'micro.flavor': 'label', 'micro.layout': 'corners', 'micro.density': 0.6, 'micro.image': 'dither', 'micro.script': 'mix', 'micro.boot': 1, 'palette.preset': 'studio-white' },
    },
    {
      id: 'camera-pixel-hud',
      label: '相机 · 像素 HUD',
      inputs: { subject: 'sample:camera' },
      parameters: { 'micro.flavor': 'hud', 'micro.layout': 'corners', 'micro.density': 0.7, 'micro.image': 'pixel', 'micro.script': 'en', 'micro.boot': 1, 'palette.preset': 'hud-phosphor' },
    },
  ],
  loopDefault: { parameterId: 'micro.boot', to: 0 },
  run: render,
  summarize: (stats) => [
    { label: 'modules', value: String(stats.modules ?? 0) },
    { label: 'callouts', value: String(stats.callouts ?? 0) },
    { label: 'zones', value: String(stats.zones ?? 0) },
    { label: 'svg', value: `${Math.round((stats.svgBytes ?? 0) / 1024)} KB` },
  ],
}
