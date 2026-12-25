import { renderPost } from '../../engine/post'
import { CAPTION_INPUT, captionLine, captionShown, captionTitle, renderCutRuler } from '../annotation'
import { photoPalettes } from '../image/palettes'
import { loadSampleImages, SAMPLE_IMAGES } from '../image/store'
import { placeSubject, type Placement } from '../image-stretch/engine'
import { resolveSubject } from '../mask'
import { PALETTE_PARAMETER } from '../request'
import type { ToolDefinition, ToolOutput, ToolRunRequest } from '../types'
import { computeGrid, computeSlices, type GridLayout, type Slice, type SliceCut } from './engine'

const CUTS: SliceCut[] = ['rows', 'cols', 'rings', 'grid']
const GROUNDS = ['cutout', 'echo', 'photo'] as const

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

/** Annulus (or disc when inner is 0) centred on (cx, cy), for fill-rule evenodd. */
function annulus(cx: number, cy: number, inner: number, outer: number) {
  const circle = (r: number) => `M${fmt(cx - r)} ${fmt(cy)}a${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(r * 2)} 0a${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(-r * 2)} 0Z`
  return inner > 0.5 ? circle(outer) + circle(inner) : circle(outer)
}

/** Strips that lie side by side and moved alike, as one: there is no cut to see between them. */
function joined(slices: Slice[]): Slice[] {
  const out: Slice[] = []
  for (const slice of slices) {
    const last = out.at(-1)
    if (last && Math.abs(last.offset - slice.offset) < 0.05) out[out.length - 1] = { ...last, to: slice.to }
    else out.push(slice)
  }
  return out
}

function render(request: ToolRunRequest): ToolOutput {
  const { canvas, palette, parameters, inputs, seed } = request
  const subject = resolveSubject(inputs, 'subject')
  if (!subject) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}" role="img" aria-label="Slice shift: no image"><rect width="100%" height="100%" fill="${palette.background}" /></svg>`
    return { svg, width: canvas.width, height: canvas.height, stats: { slices: 0, moved: 0, maxOffset: 0, maskArea: 0, missingImage: 1, svgBytes: svg.length } }
  }

  const cut = pick(parameters['slice.cut'], CUTS, 'rows')
  const ground = pick(parameters['slice.ground'], GROUNDS, 'cutout')
  const { image } = subject

  // The photo ground fills the whole frame (cover); the cut-out grounds frame the subject.
  let placement: Placement
  if (ground === 'photo') {
    const s = Math.max(canvas.width / image.width, canvas.height / image.height)
    placement = { s, x: (canvas.width - image.width * s) / 2, y: (canvas.height - image.height * s) / 2 }
  } else {
    placement = placeSubject(subject, canvas.content, 0.1)
  }
  const full = { x: 0, y: 0, w: canvas.width, h: canvas.height }
  const grid: GridLayout | undefined =
    cut === 'grid'
      ? // Cells stay inside the content box, clear of the tag, unless the photo fills the frame.
        computeGrid(subject, placement, ground === 'photo' ? full : canvas.content, {
          slices: num(parameters['slice.count'], 18),
          shift: num(parameters['slice.shift'], 0.6),
          protect: num(parameters['slice.protect'], 0.35) * (ground === 'echo' ? 0.4 : 1),
          seed,
          seedBlend: request.seedBlend,
        })
      : undefined
  const layout = computeSlices(subject, placement, full, {
    cut: cut === 'grid' ? 'rows' : cut,
    slices: num(parameters['slice.count'], 18),
    // Echo fragments sit behind a whole subject, so they travel farther and from closer in to show.
    shift: num(parameters['slice.shift'], 0.6) * (ground === 'echo' ? 1.7 : 1),
    protect: num(parameters['slice.protect'], 0.35) * (ground === 'echo' ? 0.4 : 1),
    seed,
    seedBlend: request.seedBlend,
  })

  const transform = `translate(${fmt(placement.x)} ${fmt(placement.y)}) scale(${fmt(placement.s, 5)})`
  const source =
    ground === 'photo'
      ? `<g id="ps-src" transform="${transform}"><use href="#ps-img" /></g>`
      : ground === 'echo'
        ? `<g id="ps-src" transform="${transform}"><path d="${subject.path}" fill-rule="evenodd" fill="${palette.secondary ?? palette.ink}" /></g>`
        : `<g id="ps-src" transform="${transform}"><use href="#ps-cut" /></g>`

  // The photo wraps around, so a strip that slides out on one side comes back on the other.
  const period = { x: image.width * placement.s, y: image.height * placement.s }
  // Each strip runs on under the next, or a hairline of the ground opens between them once the page is shown small.
  // Trails are see-through, so there it would show; they keep to a sliver.
  const under = ground === 'echo' ? 0.6 : Math.max(1, Math.min(canvas.width, canvas.height) / 400)
  const clips: string[] = []
  const bands: string[] = []
  if (grid) {
    // Grid: everything in place, then each moving cell's home blanked (at its exact bounds, so the
    // blank never peeks past the copy that lands there) and its content drawn where it is now.
    // The photo ground is never blanked: the palette background need not match the photo, so a
    // gliding cell slides over the unswapped photo, and a finished swap covers its home whole.
    const { w, h } = grid.cell
    const moving = grid.cells.filter((cell) => cell.progress > 0)
    const blank = ground !== 'photo'
    const homes = blank ? moving.map((cell) => `<rect x="${fmt(cell.x)}" y="${fmt(cell.y)}" width="${fmt(w)}" height="${fmt(h)}" />`).join('') : ''
    bands.push(`<use href="#ps-src" />`)
    if (homes) bands.push(`<g fill="${palette.background}">${homes}</g>`)
    const at = (cell: (typeof moving)[number], t: number) => {
      const to = grid.cells[cell.partner]
      return { dx: (to.x - cell.x) * t, dy: (to.y - cell.y) * t }
    }
    moving.forEach((cell, i) => {
      const id = `ps-c${i}`
      clips.push(`<clipPath id="${id}"><rect x="${fmt(cell.x)}" y="${fmt(cell.y)}" width="${fmt(w)}" height="${fmt(h)}" /></clipPath>`)
      // The clip travels with the content: the cell's own square at its exact whole-pixel bounds
      // (no overlap, which would drag a sliver of the neighbour along), carried along the swap.
      const copy = (t: number, opacity?: number) => {
        const { dx, dy } = at(cell, t)
        return `<g transform="translate(${fmt(dx)} ${fmt(dy)})"${opacity === undefined ? '' : ` opacity="${fmt(opacity)}"`}><g clip-path="url(#${id})"><use href="#ps-src" /></g></g>`
      }
      const trail = ground === 'echo' ? [1 / 3, 2 / 3].map((t) => copy(cell.progress * t, 0.35 + t * 0.3)).join('') : ''
      bands.push(trail + copy(cell.progress))
    })
  }
  // What opens beside a strip on a photo that fills the frame is the photo itself.
  if (!grid && ground === 'photo') bands.push('<use href="#ps-src" />')
  ;(grid ? [] : joined(layout.slices)).forEach((slice: Slice, i) => {
    const id = `ps-c${i}`
    if (cut === 'rings') {
      clips.push(`<clipPath id="${id}"><path clip-rule="evenodd" d="${annulus(layout.centre.x, layout.centre.y, Math.max(0, slice.from), slice.to + under)}" /></clipPath>`)
      const rotate = Math.abs(slice.offset) < 0.05 ? '' : ` transform="rotate(${fmt(slice.offset)} ${fmt(layout.centre.x)} ${fmt(layout.centre.y)})"`
      bands.push(`<g clip-path="url(#${id})"><use href="#ps-src"${rotate} /></g>`)
      return
    }
    const rect =
      cut === 'rows'
        ? `x="0" y="${fmt(slice.from)}" width="${canvas.width}" height="${fmt(slice.to - slice.from + under)}"`
        : `x="${fmt(slice.from)}" y="0" width="${fmt(slice.to - slice.from + under)}" height="${canvas.height}"`
    clips.push(`<clipPath id="${id}"><rect ${rect} /></clipPath>`)
    const move = (d: number) => (Math.abs(d) < 0.05 ? '' : cut === 'rows' ? ` transform="translate(${fmt(d)} 0)"` : ` transform="translate(0 ${fmt(d)})"`)
    let uses = `<use href="#ps-src"${move(slice.offset)} />`
    if (ground === 'echo' && Math.abs(slice.offset) >= 0.05) {
      // A trail: fainter copies at a third and two thirds of the way, the full step solid.
      uses = [1 / 3, 2 / 3].map((t) => `<use href="#ps-src"${move(slice.offset * t)} opacity="${fmt(0.35 + t * 0.3)}" />`).join('') + uses
    }
    if (ground === 'photo' && Math.abs(slice.offset) >= 0.05) {
      const p = cut === 'rows' ? period.x : period.y
      uses += `<use href="#ps-src"${move(slice.offset - Math.sign(slice.offset) * p)} />`
    }
    bands.push(`<g clip-path="url(#${id})">${uses}</g>`)
  })

  // Echo: the bands are flat silhouette fragments, and the photo cut-out sits on top, whole.
  const intact = ground === 'echo' ? `<g transform="${transform}"><use href="#ps-cut" /></g>` : ''

  // Annotation: the tag in the bottom margin, and for strips a ruler of the cuts with the moved bands marked.
  let annotation = ''
  let caption: string | undefined
  const title = captionTitle(inputs, '切片')
  if (title) {
    const moved = layout.slices.filter((slice) => Math.abs(slice.offset) >= 1)
    const meta = grid
      ? `网格 ${grid.cols}×${grid.rows} · 换了 ${grid.pairs} 对`
      : cut === 'rings' ? `同心环 ${layout.slices.length} 圈 · 最大转角 ${Math.round(layout.maxOffset)}°` : `${cut === 'rows' ? '横条' : '竖条'} ${layout.slices.length} 片 · 动了 ${moved.length} 片`
    caption = captionLine({ title, meta, seed })
    if (cut === 'rows' || cut === 'cols') {
      annotation += renderCutRuler(canvas, palette, {
        axis: cut === 'rows' ? 'y' : 'x',
        cuts: layout.slices.slice(1).map((slice) => slice.from),
        moved: moved.map((slice) => ({ from: slice.from, to: slice.to, amount: Math.abs(slice.offset) / (layout.maxOffset || 1) })),
      })
    }
  }

  const post = renderPost(request.post, `grain-photo-slice-${seed}`, seed)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}" role="img" aria-label="Slice shift">
<defs>
<image id="ps-img" width="${image.width}" height="${image.height}" preserveAspectRatio="none" href="${subject.href}" />
<clipPath id="ps-subject" clipPathUnits="userSpaceOnUse"><path clip-rule="evenodd" d="${subject.path}" /></clipPath>
<g id="ps-cut" clip-path="url(#ps-subject)"><use href="#ps-img" /></g>
${source}
${clips.join('')}
${post.defs}
</defs>
<rect width="100%" height="100%" fill="${palette.background}" />
${bands.join('')}
${intact}
${annotation}
${post.overlay}
</svg>`

  const unit = cut === 'rings' ? 1 : Math.max(1, canvas.width / 400)
  if (grid) {
    return {
      svg,
      width: canvas.width,
      height: canvas.height,
      caption,
      stats: {
        slices: grid.cells.length,
        moved: grid.cells.filter((cell) => cell.progress > 0).length,
        maxOffset: Number(grid.maxOffset.toFixed(1)),
        maskArea: Number(subject.mask.area.toFixed(3)),
        missingImage: 0,
        svgBytes: svg.length,
      },
    }
  }
  return {
    svg,
    width: canvas.width,
    height: canvas.height,
    caption,
    stats: {
      slices: layout.slices.length,
      moved: layout.slices.filter((slice) => Math.abs(slice.offset) >= unit).length,
      maxOffset: Number(layout.maxOffset.toFixed(1)),
      maskArea: Number(subject.mask.area.toFixed(3)),
      missingImage: 0,
      svgBytes: svg.length,
    },
  }
}

export const photoSliceTool: ToolDefinition = {
  id: 'photo-slice',
  name: '切片位移 Slice Shift',
  description: '把照片切成条、环或方格，主体中心保持不动，越往外切片滑得越远，方格成对互换位置。',
  engineVersion: 'photo-slice@1',
  canvas: { width: 1600, height: 2000, marginRatio: 0.07 },
  captionFor: (request) => captionShown(request.inputs),
  // 16:9 stays closed: the photo ground covers the frame, and a landscape cover cuts the subject off.
  ratios: ['4:5', '3:4', '1:1', '9:16'],
  async prepare(loadAsset) {
    await loadSampleImages(loadAsset)
  },
  inputs: [{ id: 'subject', kind: 'image', label: '主体图片 Subject', defaultValue: SAMPLE_IMAGES[0].key }, CAPTION_INPUT],
  parameters: [
    {
      id: 'slice.cut',
      hint: '切成横条、竖条、围着主体的同心环，或方格网格（成对互换位置）。',
      kind: 'select',
      label: '切法 Cut',
      options: CUTS,
      optionLabels: { rows: '横条 Rows', cols: '竖条 Columns', rings: '同心环 Rings', grid: '网格 Grid' },
      defaultValue: 'rows',
    },
    { id: 'slice.count', hint: '切片数量（网格是每行几格）；这是唯一会重新洗牌切法的参数。', kind: 'range', label: '切片数 Slices', min: 4, max: 48, step: 1, defaultValue: 18 },
    { id: 'slice.shift', hint: '每片错开多远；网格是换多少对、换多远。0 是原图，1 是最大位移。', kind: 'range', label: '位移 Shift', min: 0, max: 1, step: 0.05, defaultValue: 0.6 },
    { id: 'slice.protect', hint: '主体中心保持不动的比例，让主体还认得出来。', kind: 'range', label: '中心保护 Protect', min: 0, max: 0.9, step: 0.05, defaultValue: 0.35 },
    {
      id: 'slice.ground',
      hint: '切片背后放什么：纯底抠图、色块回声，或整张照片。',
      kind: 'select',
      label: '画面 Ground',
      options: [...GROUNDS],
      optionLabels: { cutout: '抠图 Cut-out', echo: '色块回声 Echo', photo: '整张照片 Full photo' },
      defaultValue: 'cutout',
    },
    {
      id: PALETTE_PARAMETER,
      hint: '底色和标注颜色。',
      kind: 'select',
      label: '配色 Palette',
      options: photoPalettes.map((preset) => preset.id),
      optionLabels: Object.fromEntries(photoPalettes.map((preset) => [preset.id, preset.label])),
      defaultValue: photoPalettes[0].id,
    },
  ],
  palettes: photoPalettes,
  presets: [
    {
      id: 'lamp-rows',
      label: '台灯 · 横条',
      inputs: { subject: 'sample:table-lamp' },
      parameters: { 'slice.cut': 'rows', 'slice.count': 22, 'slice.shift': 0.7, 'slice.protect': 0.3, 'slice.ground': 'cutout', 'palette.preset': 'studio-white' },
    },
    {
      id: 'chair-echo',
      label: '椅子 · 色块回声',
      inputs: { subject: 'sample:chair' },
      parameters: { 'slice.cut': 'rows', 'slice.count': 20, 'slice.shift': 0.6, 'slice.protect': 0.2, 'slice.ground': 'echo', 'palette.preset': 'paper-moss' },
    },
    {
      id: 'pendant-rings',
      label: '吊灯 · 同心环',
      inputs: { subject: 'sample:pendant' },
      parameters: { 'slice.cut': 'rings', 'slice.count': 26, 'slice.shift': 0.7, 'slice.protect': 0.05, 'slice.ground': 'cutout', 'palette.preset': 'signal-blue' },
    },
    {
      id: 'lantern-photo',
      label: '灯笼 · 整张照片',
      inputs: { subject: 'sample:lantern' },
      parameters: { 'slice.cut': 'rows', 'slice.count': 34, 'slice.shift': 0.75, 'slice.protect': 0.15, 'slice.ground': 'photo', 'palette.preset': 'night-brass' },
    },
    {
      id: 'lamp-grid',
      label: '台灯 · 网格互换',
      inputs: { subject: 'sample:table-lamp' },
      parameters: { 'slice.cut': 'grid', 'slice.count': 16, 'slice.shift': 0.5, 'slice.protect': 0.5, 'slice.ground': 'cutout', 'palette.preset': 'studio-white' },
    },
    {
      id: 'lantern-grid',
      label: '灯笼 · 整张照片网格',
      inputs: { subject: 'sample:lantern' },
      parameters: { 'slice.cut': 'grid', 'slice.count': 14, 'slice.shift': 0.6, 'slice.protect': 0.4, 'slice.ground': 'photo', 'palette.preset': 'night-brass' },
    },
  ],
  loopDefault: { parameterId: 'slice.shift', to: 0 },
  run: render,
  summarize: (stats) => [
    { label: 'moved', value: `${stats.moved ?? 0} / ${stats.slices ?? 0}` },
    { label: 'max shift', value: String(Math.round(stats.maxOffset ?? 0)) },
    { label: 'subject', value: `${Math.round((stats.maskArea ?? 0) * 100)}%` },
    { label: 'svg', value: `${Math.round((stats.svgBytes ?? 0) / 1024)} KB` },
  ],
}
