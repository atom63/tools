import { LIGHT } from '../../surface/surface'
import { photoPalettes } from '../image/palettes'
import { loadSampleImages, loadSampleInputs } from '../image/store'
import { resolveSubject } from '../mask'
import { rgbaHref } from '../photo-print/png'
import { PALETTE_PARAMETER } from '../request'
import type { ToolDefinition, ToolOutput, ToolRunRequest } from '../types'
import { cast, contrast, fmt, pictureSvg, readable, roundedRect, shadow, type Box } from './draw'
import { loadPlates } from './plates'
import { foil, vinylLight } from './skin'
import { drawWords, fitLines, loadWords, setWords } from './words'

const SHAPE = 'sticker.shape'
const COLOR = 'sticker.color'
const PEEL = 'sticker.peel'
const CORNER = 'sticker.corner'
const GLOSS = 'sticker.gloss'

const SHAPES = ['circle', 'burst', 'label', 'cutout'] as const
type Shape = (typeof SHAPES)[number]
const COLORS = ['accent', 'ink', 'secondary', 'white', 'holo'] as const
/** The corner that comes away, by the way it points, degrees. */
const CORNERS = { 'bottom-right': 45, 'bottom-left': 135, 'top-left': 225, 'top-right': 315 } as const

/** The white of a sticker's edge and of its back. */
const WHITE = '#fdfcfa'

/** A sticker as it is cut: its outline, the white it leaves round the print, the box of both, and the room for words. All in its own px. */
interface Cut {
  d: string
  margin: number
  box: Box
  words: { w: number; h: number }
}

const circle = (r: number) => `M0 ${r}A${r} ${r} 0 1 1 ${2 * r} ${r}A${r} ${r} 0 1 1 0 ${r}Z`
function burst(r: number, points: number, deep: number) {
  const corners = Array.from({ length: points * 2 }, (_, i) => {
    const [turn, reach] = [(i * Math.PI) / points, i % 2 ? r * deep : r]
    return `${fmt(r + reach * Math.cos(turn))} ${fmt(r + reach * Math.sin(turn))}`
  })
  return `M${corners.join('L')}Z`
}

const CUTS: Record<Exclude<Shape, 'cutout'>, Cut> = {
  circle: { d: circle(170), margin: 0, box: { x: 0, y: 0, w: 340, h: 340 }, words: { w: 232, h: 180 } },
  burst: { d: burst(180, 20, 0.87), margin: 0, box: { x: 0, y: 0, w: 360, h: 360 }, words: { w: 236, h: 190 } },
  label: { d: roundedRect({ x: 0, y: 0, w: 420, h: 270 }, 16), margin: 16, box: { x: -16, y: -16, w: 452, h: 302 }, words: { w: 330, h: 180 } },
}

/** The least size of the small line, in a sticker's own px, as long as the words over it stay larger. */
const READ = 17

/** Two lines of words in the middle of a box: the first as large as fits, the second small under it. */
function block(words: string, note: string, room: { w: number; h: number }, middle: { x: number; y: number }) {
  const share = note.trim() ? 0.7 : 1
  const middling = { heavy: true, leading: 1.08, align: 'center', anchor: 'center' } as const
  const { size, ...set } = fitLines({ ...middling, text: words }, room.w, room.h * share)
  const big = { ...middling, ...set }
  const under = { leading: 1.2, align: 'center', anchor: 'start' } as const
  const { size: lesser, ...line } = fitLines({ ...under, text: note }, room.w * 0.9, room.h * (size ? 1 - share : 1), size ? Math.min(size * 0.8, Math.max(size * 0.4, READ)) : Infinity)
  const small = { ...under, ...line }
  const wide = { x: middle.x - 5000, w: 10000 }
  const first = setWords({ ...big, size }, { ...wide, y: middle.y - 5000, h: 10000 })
  if (!first) return [setWords({ ...small, anchor: 'center', size: lesser }, { ...wide, y: middle.y - 5000, h: 10000 })]
  const gap = lesser * 0.6
  const second = setWords({ ...small, size: lesser }, { ...wide, y: first.box.y + first.box.h + gap, h: 10000 })
  if (!second) return [first]
  // Both together stand in the middle.
  const up = (gap + second.box.h) / 2
  return [first, second].map((set) => ({ ...set, runs: set.runs.map((run) => ({ ...run, y: run.y - up })) }))
}

/** The line a corner is folded along, and the folded part: the sticker mirrored over that line, seen from behind. */
function peeled({ box }: Cut, corner: number, amount: number, body: (paint: string) => string) {
  const turn = (corner * Math.PI) / 180
  const [nx, ny] = [Math.cos(turn), Math.sin(turn)]
  const reach = (box.w * Math.abs(nx) + box.h * Math.abs(ny)) / 2
  const round = Math.min(box.w, box.h) / 2
  // From the outermost point of a round sticker inwards; a square one has a corner further out.
  const lift = round * 0.7 * amount + (reach - round) * 0.5
  const k = reach - lift
  const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2]
  const [px, py] = [cx + nx * k, cy + ny * k]
  const far = 6 * Math.max(box.w, box.h)
  const kept = `M${fmt(px - ny * far)} ${fmt(py + nx * far)}L${fmt(px + ny * far)} ${fmt(py - nx * far)}L${fmt(px + ny * far - nx * far)} ${fmt(py - nx * far - ny * far)}L${fmt(px - ny * far - nx * far)} ${fmt(py + nx * far - ny * far)}Z`
  const along = 2 * (px * nx + py * ny)
  const mirror = `matrix(${[1 - 2 * nx * nx, -2 * nx * ny, -2 * nx * ny, 1 - 2 * ny * ny, along * nx, along * ny].map(fmt).join(' ')})`
  const stops = [[0, '#a5a29b'], [0.1, '#c9c6bf'], [0.3, '#efece6'], [0.5, '#f7f5f0'], [0.78, '#e6e3dc'], [1, '#d3d0c8']].map(([offset, color]) => `<stop offset="${offset}" stop-color="${color}" />`).join('')
  // Read before the mirror, so it runs from the fold outwards.
  const defs = `<clipPath id="kept"><path d="${kept}" /></clipPath><linearGradient id="back" gradientUnits="userSpaceOnUse" x1="${fmt(px)}" y1="${fmt(py)}" x2="${fmt(px + nx * lift)}" y2="${fmt(py + ny * lift)}">${stops}</linearGradient><linearGradient id="bend" gradientUnits="userSpaceOnUse" x1="${fmt(px - nx * lift * 1.5)}" y1="${fmt(py - ny * lift * 1.5)}" x2="${fmt(px)}" y2="${fmt(py)}"><stop offset="0" stop-color="#fff" stop-opacity="0" /><stop offset=".3" stop-color="#fff" stop-opacity=".14" /><stop offset=".42" stop-color="#000" stop-opacity="0" /><stop offset="1" stop-color="#000" stop-opacity=".34" /></linearGradient>`
  return { defs, lift, flap: `<g clip-path="url(#kept)"><g filter="url(#curl)"><g clip-path="url(#kept)"><g transform="${mirror}">${body('url(#back)')}</g></g></g></g>` }
}

/** How many pixels a sticker's light is made of. */
const PIXELS = 260_000

function render(request: ToolRunRequest): ToolOutput {
  const { canvas, palette, parameters, inputs, place } = request
  const { width, height, content } = canvas
  const turn = place?.turn ?? 0
  const shape = SHAPES.find((item) => item === parameters[SHAPE]) ?? 'circle'
  const found = shape === 'cutout' ? resolveSubject(inputs, 'subject') : undefined
  if (shape === 'cutout' && !found) {
    const svg = pictureSvg(request, 'Sticker', '', '')
    return { svg, width, height, stats: { missingImage: 1, svgBytes: svg.length } }
  }
  let cut: Cut
  if (found) {
    const { bbox } = found.mask
    const [x, y, w, h] = [bbox.x, bbox.y, bbox.w, bbox.h].map((value) => value * found.scale)
    const margin = Math.max(w, h) * 0.035
    cut = { d: found.path, margin, box: { x: x - margin, y: y - margin, w: w + 2 * margin, h: h + 2 * margin }, words: { w: 0, h: 0 } }
  } else cut = CUTS[shape as keyof typeof CUTS]
  const { box, margin, d } = cut
  const s = Math.min(content.w / box.w, content.h / box.h)
  const ink = { x: content.x + (content.w - box.w * s) / 2, y: content.y + (content.h - box.h * s) / 2, w: box.w * s, h: box.h * s }
  /** Lengths that were set on a sticker 340 px across. */
  const unit = Math.min(box.w, box.h) / 340

  const named = COLORS.find((item) => item === parameters[COLOR]) ?? 'accent'
  const holo = named === 'holo'
  const wanted = named === 'white' || holo ? WHITE : (palette[named] ?? palette.accent)
  // A palette whose accent is its ground has no sticker to show in it.
  const flat = named !== 'white' && !holo && contrast(wanted, palette.background) < 1.15 ? palette.ink : wanted
  const all = `x="${fmt(box.x - box.w)}" y="${fmt(box.y - box.h)}" width="${fmt(3 * box.w)}" height="${fmt(3 * box.h)}"`
  const outline = (paint: string) => `<path d="${d}" fill="${paint}"${margin ? ` stroke="${paint}" stroke-width="${fmt(2 * margin)}" stroke-linejoin="round"` : ''} />`
  const type = found ? { defs: '', body: '' } : drawWords(block(inputs.words ?? '', inputs.note ?? '', cut.words, { x: box.x + box.w / 2, y: box.y + box.h / 2 }), holo ? '#101014' : readable(flat, [palette.ink, palette.background, '#ffffff']))
  // The light lies across the page, so it is turned back by what the sticker is turned.
  const light = LIGHT - (turn * Math.PI) / 180
  const frame = `x="${fmt(box.x)}" y="${fmt(box.y)}" width="${fmt(box.w)}" height="${fmt(box.h)}" preserveAspectRatio="none"`
  const fine = Math.sqrt(PIXELS / (box.w * box.h))
  const print = found
    ? `<image width="${found.image.width}" height="${found.image.height}" href="${found.href}" />`
    : `<rect x="${fmt(box.x)}" y="${fmt(box.y)}" width="${fmt(box.w)}" height="${fmt(box.h)}" fill="${flat}" />${holo ? `<image ${frame} href="${rgbaHref(foil(box.w, box.h, fine, light))}" />` : ''}${type.body}`
  const amount = Math.min(1, Math.max(0, Number(parameters[PEEL] ?? 0)))
  const corner = CORNERS[parameters[CORNER] as keyof typeof CORNERS] ?? CORNERS['bottom-right']
  const peel = amount > 0 ? peeled(cut, corner, amount, outline) : undefined
  const gloss = Math.min(1, Math.max(0, Number(parameters[GLOSS] ?? 0.6)))
  // The dents keep their size on the page whatever the sticker's own px are.
  const skin = rgbaHref(vinylLight(box.w / unit, box.h / unit, fine * unit, gloss, light))
  // It is as thick as it is: the rim towards the light catches it, the far one is in shade.
  const by = (length: number) => `translate(${fmt(length * unit * Math.cos(light))} ${fmt(length * unit * Math.sin(light))})`
  const rims = `<mask id="lit-rim" maskUnits="userSpaceOnUse" ${all}>${outline('#fff')}<g transform="${by(-1.3)}">${outline('#000')}</g></mask><mask id="dim-rim" maskUnits="userSpaceOnUse" ${all}>${outline('#fff')}<g transform="${by(1.3)}">${outline('#000')}</g></mask>`
  const rim = `<rect ${all} fill="#fff" fill-opacity=".55" mask="url(#lit-rim)" /><rect ${all} fill="#000" fill-opacity=".28" mask="url(#dim-rim)" />`
  const defs = [
    cast('lift', turn, { by: 1.8 * unit, soft: 1.7 * unit, dark: 0.45 }),
    `<clipPath id="print"><path d="${d}" clip-rule="evenodd" /></clipPath><mask id="face" maskUnits="userSpaceOnUse" ${all}>${outline('#fff')}</mask>${rims}`,
    peel ? `${peel.defs}${shadow('curl', corner + 110, { by: 5.8 * unit, soft: 9 * unit, dark: 0.5 })}` : '',
    type.defs,
  ].join('')
  const face = `${outline(margin ? WHITE : holo ? '#d9d9de' : flat)}<g clip-path="url(#print)">${print}</g><g mask="url(#face)"><image ${frame} href="${skin}" />${peel ? `<rect ${all} fill="url(#bend)" />` : ''}</g>${rim}`
  const kept = (part: string) => `<g${peel ? ' clip-path="url(#kept)"' : ''}>${part}</g>`
  // The shadow is thrown by the plain shape: in a filter, Safari's engine mixes the light into the colour another way.
  const body = `<g transform="translate(${fmt(ink.x - box.x * s)} ${fmt(ink.y - box.y * s)}) scale(${Number(s.toFixed(5))})"><g filter="url(#lift)">${kept(outline('#000'))}</g>${kept(face)}${peel?.flap ?? ''}</g>`
  const svg = pictureSvg(request, 'Sticker', defs, body)
  return { svg, width, height, ink, stats: { missingImage: 0, svgBytes: svg.length } }
}

const PALETTE = PALETTE_PARAMETER

export const stickerTool: ToolDefinition = {
  id: 'sticker',
  name: '贴纸 Sticker',
  description: '圆贴、爆炸贴、标签，或把照片主体抠成白边贴纸，边角可以翘起来。',
  engineVersion: 'sticker@1',
  canvas: { width: 1600, height: 1600, marginRatio: 0.08 },
  inkOnly: true,
  async prepare(loadAsset) {
    await loadSampleImages(loadAsset)
  },
  prepareFor(parameters, loadAsset, inputs = {}) {
    const waiting = [
      loadPlates(parameters[COLOR] === 'holo' ? ['vinyl', 'foil'] : ['vinyl'], loadAsset),
      parameters[SHAPE] === 'cutout' ? loadSampleInputs(inputs, loadAsset) : loadWords([inputs.words ?? '', inputs.note ?? ''], loadAsset),
    ]
    return waiting.some(Boolean) ? Promise.all(waiting).then(() => undefined) : undefined
  },
  inputs: [
    { id: 'words', kind: 'text', label: '文字 Words', defaultValue: '免费', minLength: 0, maxLength: 24, multiline: true },
    { id: 'note', kind: 'text', label: '小字 Small line', defaultValue: 'ENTRY', minLength: 0, maxLength: 40 },
    { id: 'subject', kind: 'image', label: '照片 Photo', defaultValue: 'sample:camera' },
  ],
  parameters: [
    { id: SHAPE, kind: 'select', label: '形状 Shape', hint: '抠图用照片的主体，其他形状用文字。', options: [...SHAPES], optionLabels: { circle: '圆 Circle', burst: '爆炸 Burst', label: '标签 Label', cutout: '抠图 Cut-out' }, defaultValue: 'circle' },
    { id: COLOR, kind: 'select', label: '颜色 Colour', options: [...COLORS], optionLabels: { accent: '强调色 Accent', ink: '墨色 Ink', secondary: '辅色 Secondary', white: '白 White', holo: '镭射 Holographic' }, defaultValue: 'accent' },
    { id: PEEL, kind: 'range', label: '翘边 Peel', hint: '一个角离开纸面多少。', min: 0, max: 1, step: 0.05, defaultValue: 0.5 },
    { id: CORNER, kind: 'select', label: '翘起的角 Corner', options: Object.keys(CORNERS), optionLabels: { 'bottom-right': '右下 Bottom right', 'bottom-left': '左下 Bottom left', 'top-left': '左上 Top left', 'top-right': '右上 Top right' }, defaultValue: 'bottom-right' },
    { id: GLOSS, kind: 'range', label: '反光 Gloss', min: 0, max: 1, step: 0.05, defaultValue: 0.6 },
    { id: PALETTE, kind: 'select', label: '配色 Palette', hint: '贴纸的颜色和底色。', options: photoPalettes.map((preset) => preset.id), optionLabels: Object.fromEntries(photoPalettes.map((preset) => [preset.id, preset.label])), defaultValue: 'ref-cream-blue' },
  ],
  palettes: photoPalettes,
  presets: [
    { id: 'free', label: '圆贴 · 免费', inputs: { words: '免费', note: 'ENTRY' }, parameters: { [SHAPE]: 'circle', [COLOR]: 'secondary' } },
    { id: 'burst', label: '爆炸贴 · 不卖', inputs: { words: '不卖', note: '' }, parameters: { [SHAPE]: 'burst', [PEEL]: 0, [PALETTE]: 'ref-white-red' } },
    { id: 'fragile', label: '标签 · 易碎', inputs: { words: '易碎', note: 'FRAGILE' }, parameters: { [SHAPE]: 'label', [PEEL]: 0.2, [PALETTE]: 'ref-white-red' } },
    { id: 'holo', label: '镭射 · 9', inputs: { words: '9', note: '' }, parameters: { [SHAPE]: 'circle', [COLOR]: 'holo', [CORNER]: 'bottom-left' } },
    { id: 'camera', label: '抠图 · 相机', inputs: { subject: 'sample:camera' }, parameters: { [SHAPE]: 'cutout', [PEEL]: 0.3 } },
  ],
  piece: { size: (parameters) => (parameters[SHAPE] === 'cutout' ? { w: 560, h: 460, turn: -8 } : { w: 360, h: 360, turn: 8 }) },
  seedless: true,
  run: render,
  summarize: (stats) => [{ label: 'svg', value: `${Math.round((stats.svgBytes ?? 0) / 1024)} KB` }],
}
