import { tools } from '../src/tools'
import { buildToolRequest, GRADIENT_MAP_PARAMETER } from '../src/tools/request'
import type { ToolDefinition, ToolInputValues, ToolOutput } from '../src/tools/types'
import type { ParameterValue } from '../src/engine/parameterSchema'
import { readToolAsset } from './toolAssets'
import { LAYOUT_PREFIX } from '../src/tools/layout/layer'
import { loadAllSampleImages, SAMPLE_IMAGES } from '../src/tools/image/store'
import { SYMBOLS, symbolDeck } from '../src/tools/micrographics/symbols'
import { monogram, MONOGRAM_ARRANGEMENTS, MONOGRAM_FRAMES, SEAL_KINDS } from '../src/tools/micrographics/monogram'
import { sign, SIGN_KANA, SIGN_STYLES, SIGN_TAGS, SIGN_WORDS } from '../src/tools/micrographics/sign'
import { calloutBlock, makeModule, type Block, type ModuleContext } from '../src/tools/micrographics/modules'
import { TextKit } from '../src/tools/micrographics/text'
import { getFace, loadFaces } from '../src/tools/layout/face'
import { createRng } from '../src/engine/rng'
import { RATIO_SIZES, toolRatios, type RatioId } from '../src/tools/ratios'

const MAX_GLYPHS = 16_000

// The whole sample library, so presets may use any sample (the studio decodes non-core ones on demand).
await loadAllSampleImages(readToolAsset)

function run(tool: ToolDefinition, seed: number, inputs?: ToolInputValues, parameters?: Record<string, ParameterValue>, ratio?: RatioId) {
  return tool.run(buildToolRequest(tool, { seed, inputs, parameters, ratio }))
}

function assertOutput(tool: ToolDefinition, output: ToolOutput, label: string) {
  if (!output.svg.startsWith('<svg')) throw new Error(`${tool.id} ${label}: did not return an SVG`)
  if (/NaN|Infinity/.test(output.svg.replace(/data:[^"')]*/g, ''))) throw new Error(`${tool.id} ${label}: NaN or Infinity in the SVG`)
  for (const [key, value] of Object.entries(output.stats)) {
    if (!Number.isFinite(value)) throw new Error(`${tool.id} ${label}: stat ${key} is not finite`)
  }
  if ((output.stats.glyphCount ?? 0) > MAX_GLYPHS) throw new Error(`${tool.id} ${label}: ${output.stats.glyphCount} glyphs exceeds ${MAX_GLYPHS}`)
}

for (const tool of tools) {
  if (!tool.id.trim() || !tool.name.trim()) throw new Error('tool id and name are required')
  // The 7-parameter budget is the tool's own panel; the shared Type Layout layer has its own panel,
  // and the shared Gradient map layer adds one control to every tool.
  const ownParameters = tool.parameters.filter((parameter) => !parameter.id.startsWith(LAYOUT_PREFIX) && parameter.id !== GRADIENT_MAP_PARAMETER)
  if (ownParameters.length > 7) throw new Error(`${tool.id} exposes more than 7 parameters`)
  const ids = new Set<string>()
  for (const parameter of tool.parameters) {
    if (ids.has(parameter.id)) throw new Error(`${tool.id} has duplicate parameter ${parameter.id}`)
    ids.add(parameter.id)
    if (parameter.kind === 'range' && parameter.min > parameter.max) {
      throw new Error(`${tool.id} parameter ${parameter.id} has min greater than max`)
    }
  }

  await tool.prepare?.(readToolAsset)

  // Lazily loaded assets: a tool draws with its fallback before they arrive, and says when there is nothing left to load.
  for (const parameter of tool.parameters) {
    if (parameter.kind !== 'select') continue
    for (const value of parameter.options) {
      assertOutput(tool, run(tool, 7, undefined, { [parameter.id]: value }), `${parameter.id}=${String(value)} before prepareFor`)
      await tool.prepareFor?.({ [parameter.id]: value }, readToolAsset)
      if (tool.prepareFor?.({ [parameter.id]: value }, readToolAsset)) throw new Error(`${tool.id}: prepareFor should resolve to undefined once ${parameter.id}=${String(value)} is loaded`)
    }
  }
  for (const preset of tool.presets) await tool.prepareFor?.(preset.parameters ?? {}, readToolAsset)

  const presets = tool.presets.length > 0 ? tool.presets : [{ id: 'defaults', label: 'defaults', inputs: {}, parameters: {} }]
  for (const ratio of toolRatios(tool)) {
    // Photo Print and Photo Tiles work per pixel, over a second a picture: away from their own ratio one seed drawn
    // once is enough.
    const once = ['photo-print', 'photo-tiles'].includes(tool.id) && ratio !== '4:5'
    for (const preset of presets) {
      for (const seed of once ? [1] : [1, 2, 90001]) {
        const first = run(tool, seed, preset.inputs, preset.parameters, ratio)
        const second = once ? first : run(tool, seed, preset.inputs, preset.parameters, ratio)
        if (first.svg !== second.svg) throw new Error(`${tool.id} is non-deterministic (preset ${preset.id}, seed ${seed} at ${ratio})`)
        assertOutput(tool, first, `preset ${preset.id} at ${ratio}`)
        if (first.width !== RATIO_SIZES[ratio].width || first.height !== RATIO_SIZES[ratio].height) {
          throw new Error(`${tool.id} preset ${preset.id} at ${ratio}: drew ${first.width}×${first.height}`)
        }
        if (tool.id === 'glyph-fill' && (first.stats.glyphCount ?? 0) < 50) {
          throw new Error(`glyph-fill preset ${preset.id} at ${ratio} placed only ${first.stats.glyphCount} glyphs`)
        }
      }
    }
  }

  // Every range parameter at both ends, every select option.
  for (const parameter of tool.parameters) {
    const values: ParameterValue[] =
      parameter.kind === 'range' ? [parameter.min, parameter.max] : parameter.kind === 'select' ? parameter.options : [true, false]
    for (const value of values) {
      assertOutput(tool, run(tool, 7, undefined, { [parameter.id]: value }), `${parameter.id}=${String(value)}`)
    }
  }
}

// The pieces that lie on a page: each says where it is, a tape is cut to its frame, and a sheet speaks of its page.
{
  const { tapeTool } = await import('../src/tools/pieces/tapeTool')
  const { stickerTool } = await import('../src/tools/pieces/stickerTool')
  const { sheetTool, sheetWords } = await import('../src/tools/pieces/sheetTool')
  const { objectTool } = await import('../src/tools/pieces/objectTool')
  const { drawingTool } = await import('../src/tools/pieces/drawingTool')
  const { cardTool } = await import('../src/tools/pieces/cardTool')
  const { glassTool } = await import('../src/tools/pieces/glassTool')
  for (const tool of [tapeTool, stickerTool, sheetTool, objectTool, drawingTool, cardTool, glassTool]) {
    for (const preset of tool.presets) {
      await tool.prepareFor?.(preset.parameters, readToolAsset, preset.inputs)
      const { ink, width, height, stats } = run(tool, 1, preset.inputs, preset.parameters)
      if (!ink || ink.x < 0 || ink.y < 0 || ink.x + ink.w > width || ink.y + ink.h > height) throw new Error(`${tool.id} ${preset.id}: its box ${JSON.stringify(ink)} is not on its canvas`)
      // A comma or a descender hangs a little below the line the type stands on.
      if (stats.over > 20) throw new Error(`${tool.id} ${preset.id}: its type runs ${stats.over} px out of the sheet`)
      if (!tool.piece) throw new Error(`${tool.id} does not say how it lies on a page`)
      if (tool === objectTool || tool === drawingTool) {
        // The size the tool draws a picture at is the picture's own, or it is squeezed.
        const head = new DataView(await readToolAsset(`${tool.id}s/${preset.id}.png`))
        const { w, h } = tool.piece.size(preset.parameters, { width: 1600, height: 2000, margin: 96 })
        if (Math.abs(ink.w / ink.h / (head.getUint32(16) / head.getUint32(20)) - 1) > 0.001 || Math.abs(w / h / (ink.w / ink.h) - 1) > 0.01) throw new Error(`${tool.id} ${preset.id}: not drawn at its picture's proportion`)
      }
    }
  }
  for (const [w, h] of [[336, 104], [900, 100], [120, 500]]) {
    const { ink } = tapeTool.run({ ...buildToolRequest(tapeTool, { seed: 1 }), place: { turn: 30, w, h } })
    if (Math.abs(ink!.w / ink!.h - w / h) > 0.01) throw new Error(`tape: a frame of ${w} by ${h} gets a piece of ${ink!.w} by ${ink!.h}`)
  }
  const { dataChartTool } = await import('../src/tools/data-chart')
  for (const [w, h] of [[1300, 500], [400, 1500]]) {
    const { ink, stats } = dataChartTool.run({ ...buildToolRequest(dataChartTool, { seed: 1 }), place: { turn: 0, w, h } })
    if (Math.abs(ink!.w / ink!.h - w / h) > 0.01 || stats.over > 1) throw new Error(`data-chart: a frame of ${w} by ${h} gets ${ink!.w} by ${ink!.h}, ${stats.over} px over`)
  }
  for (const [w, h] of [[1400, 1880], [900, 400]]) {
    const { ink } = cardTool.run({ ...buildToolRequest(cardTool, { seed: 1 }), place: { turn: 0, w, h } })
    if (Math.abs(ink!.w / ink!.h - w / h) > 0.01) throw new Error(`cut-card: a frame of ${w} by ${h} gets a card of ${ink!.w} by ${ink!.h}`)
  }
  const { w: across, h: down } = cardTool.piece!.size({}, { width: 1080, height: 1920, margin: 70 })
  if (across !== 940 || down !== 1780) throw new Error('cut-card: comes onto a page without one margin on all four sides')
  const { toolRng } = await import('../src/tools/seed')
  // Glass fades in from its left edge, or from the top where its ribs lie across.
  const { glassPlates } = await import('../src/tools/pieces/glass')
  for (const kind of ['reeds', 'steps'] as const) {
    const { width, height, data } = glassPlates({ kind, w: 400, h: 400, rib: 40, bend: 1, fade: 1 }, toolRng(1, undefined)).throws
    const most = (from: number, to: number) => Math.max(...Array.from({ length: Math.max(width, height) }, (_, i) => i).filter((i) => i >= from && i < to).map((i) => Math.abs(data[i * 4 + (kind === 'steps' ? 1 : 0)] - 128)))
    if (most(0, 40) > 12 || most(360, 400) < 60) throw new Error(`ribbed-glass ${kind}: fades in from the wrong side`)
  }
  // Photo Tiles: columns of any width fill the photo with their gaps, and none is too narrow to read.
  const { tracks } = await import('../src/tools/photo-tiles/tiles')
  for (let seed = 1; seed <= 200; seed++) {
    const [count, gap] = [2 + (seed % 9), seed % 41]
    const all = tracks(count, 1600, gap, 1, toolRng(seed, undefined))
    const last = all[all.length - 1]
    if (Math.abs(last.at + last.long - 1600) > 1e-6 || all.some(({ at, long }, i) => long < 20 || (i > 0 && Math.abs(at - all[i - 1].at - all[i - 1].long - gap) > 1e-6))) throw new Error(`photo-tiles ${seed}: uneven columns do not fill the photo`)
  }
  // Photo Tiles: with no gap, neighbours overlap a hair and every print runs past the clip it is cut by, so no line shows between two tiles.
  {
    const { photoTilesTool } = await import('../src/tools/photo-tiles')
    for (const cut of ['even', 'uneven', 'repeat']) {
      const inputs = { subject: 'sample:runner' }
      const parameters = { 'tiles.gap': 0, 'tiles.cut': cut, 'tiles.columns': 4, 'tiles.change': 0.5 }
      await photoTilesTool.prepareFor?.(parameters, readToolAsset, inputs)
      const { svg } = photoTilesTool.run(buildToolRequest(photoTilesTool, { seed: 3, inputs, parameters }))
      const clips = new Map([...svg.matchAll(/<clipPath id="(pt-[^"]+)"><path d="M([\d.-]+) ([\d.-]+)h([\d.]+)v([\d.]+)h[^M"]*"/g)].map(([, id, ...box]) => [id, box.map(Number)]))
      let seen = 0
      for (const [, id, body] of svg.matchAll(/<g clip-path="url\(#(pt-[^)]+)\)">(.*?)<\/g>/g)) {
        const box = clips.get(id)
        const image = body.match(/<image x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="([\d.]+)"/)?.slice(1).map(Number)
        if (!box || !image) continue
        seen += 1
        if (image[0] >= box[0] || image[1] >= box[1] || image[0] + image[2] <= box[0] + box[2] || image[1] + image[3] <= box[1] + box[3]) throw new Error(`photo-tiles ${cut}: a print ends inside its tile ${id}`)
      }
      if (seen < 4) throw new Error(`photo-tiles ${cut}: only ${seen} printed tiles found`)
    }
  }
  // Photo Tiles: a changed tile is on the grid and on no other, and more change only adds tiles.
  const { changedTiles } = await import('../src/tools/photo-tiles/tiles')
  for (let seed = 1; seed <= 300; seed++) {
    const [columns, rows] = [2 + (seed % 9), 1 + (seed % 11)]
    const at = (change: number) => changedTiles(columns, rows, change, [[0.5, 0.5]], toolRng(seed, undefined))
    for (const change of [0, 0.4, 1]) {
      const cells = at(change).flatMap(({ column, row, span }) => Array.from({ length: span * span }, (_, i) => [column + (i % span), row + Math.floor(i / span)]))
      if (cells.some(([column, row]) => column >= columns || row >= rows)) throw new Error(`photo-tiles ${seed}: a tile runs off the grid`)
      if (new Set(cells.join(';').split(';')).size !== cells.length && cells.length) throw new Error(`photo-tiles ${seed}: two tiles lie on one cell`)
      if (cells.length !== Math.round(columns * rows * change)) throw new Error(`photo-tiles ${seed}: ${cells.length} cells changed at ${change}`)
    }
  }
  // However a card is cut, its outline reaches all four sides and never crosses itself, or a piece would fall out of it.
  const { CARD_SHAPES, cardOutline } = await import('../src/tools/pieces/card')
  // Which side of a line a point is on; two pieces of one straight side do not cross, whatever the rounding says.
  const side = ([ax, ay]: number[], [bx, by]: number[], [cx, cy]: number[]) => {
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
    return Math.abs(area) < 1e-9 ? 0 : Math.sign(area)
  }
  for (const shape of CARD_SHAPES) {
    for (let seed = 1; seed <= (shape === 'free' ? 2000 : 100); seed++) {
      const cut = cardOutline(shape, 1, toolRng(seed, undefined))
      const [xs, ys] = [cut.map(([x]) => x), cut.map(([, y]) => y)]
      if ([Math.min(...xs), Math.min(...ys), Math.max(...xs) - 1, Math.max(...ys) - 1].some((off) => Math.abs(off) > 1e-9)) throw new Error(`cut-card ${shape} ${seed}: does not fill its frame`)
      const edges = cut.map((from, i) => [from, cut[(i + 1) % cut.length]])
      const crosses = edges.some(([a, b], i) => edges.some(([c, d], j) => j > i + 1 && !(i === 0 && j === edges.length - 1) && side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0))
      if (crosses || cut.length < 6) throw new Error(`cut-card ${shape} ${seed}: its outline crosses itself or has no cut`)
    }
  }
  // From one seed to the next a free cut glides: no corner leaps, whatever cut comes or goes on the way. The furthest any
  // point of one outline lies from the other is how far it moved.
  const near = ([x, y]: number[], cut: number[][]) => Math.min(...cut.map(([ax, ay], i) => {
    const [bx, by] = cut[(i + 1) % cut.length]
    const long = (bx - ax) ** 2 + (by - ay) ** 2
    const t = long ? Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / long)) : 0
    return Math.hypot(ax + (bx - ax) * t - x, ay + (by - ay) * t - y)
  }))
  for (let seed = 1; seed <= 40; seed++) {
    const at = (step: number) => cardOutline('free', 1, toolRng(seed, { to: seed + 1, amount: step / 200 }))
    for (let step = 0; step < 200; step++) {
      const [a, b] = [at(step), at(step + 1)]
      const moved = Math.max(...a.map((point) => near(point, b)), ...b.map((point) => near(point, a)))
      if (moved > 0.09) throw new Error(`cut-card free ${seed} to ${seed + 1}: leaps ${moved.toFixed(3)} at ${step / 2}%`)
    }
  }
  const words = sheetWords([{ text: '落地', size: 760 }, { text: '之前', size: 760 }, { text: 'Before\nLanding', size: 60 }, { text: '周五\n周六\n周日', size: 40 }, { text: '南站旧候车厅', size: 30 }])
  const wanted = { title: '落地之前', latin: 'Before Landing', list: '周五\n周六\n周日', note: '南站旧候车厅', mark: '' }
  if (JSON.stringify(words) !== JSON.stringify(wanted)) throw new Error(`overlay-sheet: read ${JSON.stringify(words)} from the page`)
  if (run(stickerTool, 1, { subject: 'upload:does-not-exist' }, { 'sticker.shape': 'cutout' }).stats.missingImage !== 1) throw new Error('sticker: unknown image key should report missingImage')
}

// Glyph Fill specific edge cases.
const glyphFill = tools.find((tool) => tool.id === 'glyph-fill')
if (glyphFill) {
  const empty = run(glyphFill, 1, { container: '' })
  if (empty.stats.missingContainer !== 1 || empty.stats.glyphCount !== 0) throw new Error('glyph-fill: empty container should render empty')
  const unknown = run(glyphFill, 1, { container: '𠀀' })
  if (unknown.stats.missingContainer !== 1) throw new Error('glyph-fill: glyph outside the font subset should be reported missing')
  const badFill = run(glyphFill, 1, { container: '光', fill: '𠀀  ' })
  if ((badFill.stats.glyphCount ?? 0) === 0) throw new Error('glyph-fill: unusable fill characters should fall back')
  const multiA = run(glyphFill, 1, { container: '光', fill: '日月星' })
  const multiB = run(glyphFill, 2, { container: '光', fill: '日月星' })
  if (multiA.svg === multiB.svg) throw new Error('glyph-fill: seed should change the multi-character fill sequence')
  const fine = run(glyphFill, 1, { container: '鑫' }, { 'glyph.detail': 120 })
  console.log(`glyph-fill densest case: ${fine.stats.glyphCount} glyphs, ${(fine.stats.svgBytes / 1024).toFixed(0)} KB SVG`)
}


// Image tools: Subject Mask behaviour on samples, alpha input, missing image.
const stretch = tools.find((tool) => tool.id === 'image-stretch')
const subjectMask = tools.find((tool) => tool.id === 'subject-mask')
if (stretch && subjectMask) {
  const { SAMPLE_IMAGES, registerToolImage } = await import('../src/tools/image/store')
  for (const sample of SAMPLE_IMAGES.filter(({ scene }) => !scene)) {
    const output = run(subjectMask, 1, { subject: sample.key })
    const { maskArea, source } = output.stats
    // Backdrop flood (source 2); the subject fills a plausible share of the frame (not the shadow, not the whole frame).
    if (source !== 2 || !(maskArea > 0.08 && maskArea < 0.4)) {
      throw new Error(`subject-mask ${sample.key}: unexpected mask (source ${source}, area ${maskArea})`)
    }
  }
  const missing = run(stretch, 1, { subject: 'upload:does-not-exist' })
  if (missing.stats.missingImage !== 1) throw new Error('image-stretch: unknown image key should report missingImage')

  // A transparent cut-out uses its alpha channel directly.
  const size = 200
  const data = new Uint8ClampedArray(size * size * 4)
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const i = (y * size + x) * 4
      const inside = (x - 100) ** 2 + (y - 100) ** 2 < 70 ** 2
      data.set([200, 80, 40, inside ? 255 : 0], i)
    }
  }
  registerToolImage({ key: 'upload:test-disc', label: 'disc', href: 'data:image/png;base64,', width: size, height: size, pixels: { width: size, height: size, data } })
  const disc = run(subjectMask, 1, { subject: 'upload:test-disc' })
  const expected = (Math.PI * 70 ** 2) / size ** 2
  if (disc.stats.source !== 1 || Math.abs(disc.stats.maskArea - expected) > 0.02) {
    throw new Error(`subject-mask alpha input: source ${disc.stats.source}, area ${disc.stats.maskArea} (expected ~${expected.toFixed(3)})`)
  }

  // Backdrop seen through the subject is cut out, even when rails split it into small pockets.
  const { extractSubjectMask } = await import('../src/tools/mask/extract')
  const { getToolImage } = await import('../src/tools/image/store')
  const chair = extractSubjectMask(getToolImage('sample:chair')!.analysis)
  for (const [x, y] of [
    [135, 335], // under the seat, above the side stretcher
    [160, 355], // under the seat, below it
    [274, 212], // between the back rest and the seat
  ]) {
    const a = chair.alpha[y * chair.width + x]
    if (a > 0.1) throw new Error(`subject-mask chair: backdrop at (${x}, ${y}) kept in the mask (alpha ${a.toFixed(2)})`)
  }
  // Synthetic frame on a graded backdrop: a lattice of small windows (backdrop) and a beige lining panel (subject).
  const fw = 240
  const fh = 300
  const frame = new Uint8ClampedArray(fw * fh * 4)
  const inRect = (x: number, y: number, x0: number, y0: number, x1: number, y1: number) => x >= x0 && x < x1 && y >= y0 && y < y1
  for (let y = 0; y < fh; y += 1) {
    for (let x = 0; x < fw; x += 1) {
      const shade = 228 - (y / fh) * 22
      let rgb = [shade, shade - 3, shade - 8]
      const body = inRect(x, y, 50, 50, 190, 250)
      const window = inRect(x, y, 62, 62, 178, 120) && (x - 62) % 24 < 18 && (y - 62) % 20 < 14
      const lining = inRect(x, y, 70, 150, 170, 230)
      if (body && !window) rgb = [92, 58, 34]
      if (lining) rgb = [214, 196, 160]
      frame.set([...rgb, 255], (y * fw + x) * 4)
    }
  }
  const lattice = extractSubjectMask({ width: fw, height: fh, data: frame })
  const at = (x: number, y: number) => lattice.alpha[y * fw + x]
  const windowsKept = [0, 1, 2].flatMap((row) => [0, 1, 2, 3, 4].map((col) => at(62 + col * 24 + 9, 62 + row * 20 + 7))).filter((a) => a > 0.1)
  if (windowsKept.length > 0) throw new Error(`subject-mask lattice: ${windowsKept.length} backdrop windows kept in the mask`)
  if (!(at(120, 190) > 0.9)) throw new Error(`subject-mask lattice: the lining panel was cut out (alpha ${at(120, 190).toFixed(2)})`)
  if (!(at(56, 200) > 0.9)) throw new Error('subject-mask lattice: the frame itself was cut out')

  // Sliders: coverage 0 stretches nothing, coverage 1 stretches most subject cells.
  const none = run(stretch, 3, undefined, { 'stretch.share': 0 })
  const all = run(stretch, 3, undefined, { 'stretch.share': 1 })
  if (none.stats.stretched !== 0 || !(all.stats.stretched > all.stats.cells * 0.5)) {
    throw new Error(`image-stretch share: ${none.stats.stretched} at 0, ${all.stats.stretched}/${all.stats.cells} at 1`)
  }
  const reseeded = run(stretch, 4)
  if (reseeded.svg === run(stretch, 3).svg) throw new Error('image-stretch: seed should change the partition')
}

// Photo Glyph: subject vs ground, photo colours, sentence order, missing image.
const photoGlyph = tools.find((tool) => tool.id === 'photo-glyph')
if (photoGlyph) {
  const subject = run(photoGlyph, 1, { subject: 'sample:chair', fill: '椅' })
  const ground = run(photoGlyph, 1, { subject: 'sample:chair', fill: '椅' }, { 'photo.region': 'ground' })
  if (!(subject.stats.glyphCount > 300)) throw new Error(`photo-glyph: subject fill placed only ${subject.stats.glyphCount} glyphs`)
  if (!(ground.stats.glyphCount > subject.stats.glyphCount)) throw new Error('photo-glyph: ground fill should place more glyphs than the subject')
  const photo = run(photoGlyph, 1, { subject: 'sample:lantern', fill: '灯' }, { 'photo.colour': 'photo' })
  if (!(photo.stats.photoColours > 50)) throw new Error(`photo-glyph: photo colour mode used only ${photo.stats.photoColours} colours`)
  const sentenceA = run(photoGlyph, 1, { subject: 'sample:chair', fill: '一把椅子' })
  const sentenceB = run(photoGlyph, 2, { subject: 'sample:chair', fill: '一把椅子' })
  if (sentenceA.svg === sentenceB.svg) throw new Error('photo-glyph: seed should move where the sentence starts')
  const fallback = run(photoGlyph, 1, { subject: 'sample:chair', fill: '𠀀' })
  if (!(fallback.stats.glyphCount > 0)) throw new Error('photo-glyph: unusable fill characters should fall back')
  const missing = run(photoGlyph, 1, { subject: 'upload:does-not-exist' })
  if (missing.stats.missingImage !== 1) throw new Error('photo-glyph: unknown image key should report missingImage')
}

// Slice Shift: protect holds the core still, shift 0 moves nothing, every cut and ground renders.
const photoSlice = tools.find((tool) => tool.id === 'photo-slice')
if (photoSlice) {
  const still = run(photoSlice, 1, undefined, { 'slice.shift': 0 })
  if (still.stats.moved !== 0) throw new Error(`photo-slice: shift 0 moved ${still.stats.moved} slices`)
  const free = run(photoSlice, 1, undefined, { 'slice.protect': 0 })
  const held = run(photoSlice, 1, undefined, { 'slice.protect': 0.9 })
  if (!(free.stats.moved > held.stats.moved)) throw new Error(`photo-slice: protect should hold slices still (${free.stats.moved} free vs ${held.stats.moved} held)`)
  for (const cut of ['rows', 'cols', 'rings']) {
    for (const ground of ['cutout', 'echo', 'photo']) {
      const output = run(photoSlice, 2, { subject: 'sample:chair' }, { 'slice.cut': cut, 'slice.ground': ground })
      if (!(output.stats.moved > 0)) throw new Error(`photo-slice ${cut}/${ground}: nothing moved`)
    }
  }
  if (run(photoSlice, 3).svg === run(photoSlice, 4).svg) throw new Error('photo-slice: seed should change the cut')
  const hidden = run(photoSlice, 1, { caption: '-' })
  const shown = run(photoSlice, 1)
  if (!(shown.stats.svgBytes > hidden.stats.svgBytes)) throw new Error('photo-slice: caption "-" should hide the annotation')
  const missing = run(photoSlice, 1, { subject: 'upload:does-not-exist' })
  if (missing.stats.missingImage !== 1) throw new Error('photo-slice: unknown image key should report missingImage')
}

// Contour: every source traces lines; carve adds the glyph's shoreline; glyph source works without an image.
const contour = tools.find((tool) => tool.id === 'contour')
if (contour) {
  const plain = run(contour, 1, { subject: 'sample:table-lamp', peaks: '光' }, { 'contour.source': 'subject' })
  const carved = run(contour, 1, { subject: 'sample:table-lamp', peaks: '光' }, { 'contour.source': 'carve' })
  if (!(plain.stats.loops > 10)) throw new Error(`contour: subject source traced only ${plain.stats.loops} loops`)
  if (!(carved.stats.loops > plain.stats.loops)) throw new Error('contour: carving a glyph should add contour loops')
  const glyphs = run(contour, 1, { subject: 'upload:does-not-exist', peaks: '山水' }, { 'contour.source': 'glyph' })
  if (glyphs.stats.missingImage !== 0 || !(glyphs.stats.loops > 10)) throw new Error('contour: glyph source should not need an image')
  const missing = run(contour, 1, { subject: 'upload:does-not-exist' }, { 'contour.source': 'subject' })
  if (missing.stats.missingImage !== 1) throw new Error('contour: unknown image key should report missingImage')
  const empty = run(contour, 1, { peaks: '' }, { 'contour.source': 'glyph' })
  assertOutput(contour, empty, 'empty peaks')
  if (!(run(contour, 1).stats.labels > 0)) throw new Error('contour: lines style should label index contours')
}

// Sign Wall: every layout fills its boards, names follow the words input, phones stay masked,
// stretch reaches signwriter extremes, and the seed glide changes boards a few at a time.
const signWall = tools.find((tool) => tool.id === 'sign-wall')
if (signWall) {
  for (const layout of ['split', 'front', 'fill']) {
    const output = run(signWall, 1, { subject: 'sample:chair' }, { 'sign.layout': layout, 'sign.count': 20 })
    if (!(output.stats.signs >= 20)) throw new Error(`sign-wall ${layout}: only ${output.stats.signs} signs for 20 asked`)
    if (!(output.stats.glyphCount > output.stats.signs * 2)) throw new Error(`sign-wall ${layout}: ${output.stats.glyphCount} glyphs for ${output.stats.signs} signs`)
  }
  const peanut = run(signWall, 1, { words: '花生 炒货 干果' }, { 'sign.count': 24 })
  if (!peanut.svg.includes('aria-label="Sign wall"') || !(peanut.stats.names > 200)) throw new Error(`sign-wall: words input built ${peanut.stats.names} names`)
  const phones = run(signWall, 2, undefined, { 'sign.sub': 'phone', 'sign.count': 30 })
  if (!(phones.stats.glyphCount > 0) || /\d{3}-\d{4}-\d{4}/.test(phones.svg)) throw new Error('sign-wall: phone numbers must be masked')
  const wide = run(signWall, 3, undefined, { 'sign.count': 30 })
  if (!(wide.stats.maxStretch > 2)) throw new Error(`sign-wall: letters should be stretched, max ${wide.stats.maxStretch}`)
  // Faces: the mixed wall paints some boards in 宋体 (with serif italic small lines), sans none, song all.
  const byType = (type: string) => run(signWall, 4, undefined, { 'sign.type': type, 'sign.count': 30 })
  const mixed = byType('mix')
  const sans = byType('sans')
  const song = byType('song')
  if (sans.stats.songSigns !== 0) throw new Error('sign-wall: the sans wall should have no 宋体 boards')
  if (!(mixed.stats.songSigns > 0 && mixed.stats.songSigns < mixed.stats.signs)) throw new Error(`sign-wall: the mixed wall should mix faces, ${mixed.stats.songSigns}/${mixed.stats.signs} 宋体`)
  if (song.stats.songSigns !== song.stats.signs) throw new Error('sign-wall: the song wall should be all 宋体')
  if (mixed.svg === sans.svg || song.svg === mixed.svg) throw new Error('sign-wall: the face should change the picture')
  const missing = run(signWall, 1, { subject: 'upload:does-not-exist' })
  if (missing.stats.missingImage !== 1 || !(missing.stats.signs > 0)) throw new Error('sign-wall: a missing image should still draw the wall')
  // No flicker: animating skew and gliding the seed (before the next wall pushes in) keep every board's
  // colour, name glyphs and count; only the boards' rects move.
  const fills = (svg: string) => Array.from(svg.matchAll(/<rect x="[\d.]+" y="[\d.]+" width="[\d.]+" height="[\d.]+" fill="([^"]+)"/g), (m) => m[1]).join(' ')
  const glyphs = (svg: string) => Array.from(svg.matchAll(/<use href="#(s[ab]?w?\d+)"/g), (m) => m[1]).join(' ')
  for (const layout of ['split', 'front', 'fill']) {
    const at = (skew: number, amount = 0) =>
      signWall.run(buildToolRequest(signWall, { seed: 5, seedBlend: amount > 0 ? { to: 6, amount } : undefined, inputs: { subject: 'sample:chair' }, parameters: { 'sign.layout': layout, 'sign.skew': skew } })).svg
    const base = at(0.6)
    for (const other of [at(0.1), at(1), at(0.6, 0.05), at(0.6, 0.1)]) {
      if (fills(other) !== fills(base) || glyphs(other) !== glyphs(base)) throw new Error(`sign-wall ${layout}: boards changed while animating (flicker)`)
    }
    if (at(0.6, 0.08) === base) throw new Error(`sign-wall ${layout}: the seed glide should still move the boards`)
    // Between seeds the next wall pushes in: both walls on screen, no fade, and every board
    // in one frame has a board of the same colour close by in the next (continuous motion).
    const mid = at(0.6, 0.5)
    if (mid.includes('<g opacity=') || !mid.includes('href="#sa') || !mid.includes('href="#sb')) throw new Error(`sign-wall ${layout}: mid glide should show both walls without a fade`)
    const rects = (svg: string) => Array.from(svg.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" fill="([^"]+)"/g), (m) => ({ box: m.slice(1, 5).map(Number), fill: m[5] }))
    for (const amount of [0.3, 0.5, 0.7]) {
      const now = rects(at(0.6, amount))
      const next = rects(at(0.6, amount + 1 / 90))
      // At the push's top speed a board travels about 45 px per frame of a 3-seed, 6 s loop.
      const jumped = now.filter((a) => a.box[2] > 8 && a.box[3] > 8 && !next.some((b) => b.fill === a.fill && a.box.every((v, i) => Math.abs(v - b.box[i]) < 80)))
      if (jumped.length > 0) throw new Error(`sign-wall ${layout}: ${jumped.length} boards jumped between two frames at ${amount}`)
    }
  }
}

// Seed axis: a blend at 0 is the start seed and at 1 the end seed, byte for byte; in-betweens are
// deterministic, differ from both ends, and change a little at a time near either end.
{
  for (const tool of tools) {
    const preset = tool.presets[0]
    const at = (seed: number, seedBlend?: { to: number; amount: number }) =>
      tool.run(buildToolRequest(tool, { seed, seedBlend, inputs: preset?.inputs, parameters: preset?.parameters })).svg
    const a = at(3)
    const b = at(4)
    if (at(3, { to: 4, amount: 0 }) !== a) throw new Error(`${tool.id}: seed blend 0 should equal the start seed`)
    if (at(3, { to: 4, amount: 1 }) !== b) throw new Error(`${tool.id}: seed blend 1 should equal the end seed`)
    if (a === b) continue // Tools whose picture does not depend on the seed (subject mask).
    const mid = at(3, { to: 4, amount: 0.5 })
    if (mid !== at(3, { to: 4, amount: 0.5 })) throw new Error(`${tool.id}: seed blend is non-deterministic`)
    assertOutput(tool, tool.run(buildToolRequest(tool, { seed: 3, seedBlend: { to: 4, amount: 0.37 }, inputs: preset?.inputs, parameters: preset?.parameters })), 'seed blend 0.37')
  }
  // Glyph Fill with several fill characters: the share of cells that changed grows with the blend.
  const glyphFillTool = tools.find((tool) => tool.id === 'glyph-fill')!
  const cells = (amount: number) =>
    computeGlyphCells(glyphFillTool.run(buildToolRequest(glyphFillTool, { seed: 3, seedBlend: { to: 4, amount }, inputs: { container: '森', fill: '木林森' } })).svg)
  const start = cells(0)
  const changed = [0.1, 0.5, 0.9, 1].map((amount) => cells(amount).filter((cell, index) => cell !== start[index]).length)
  if (!(changed[0] < changed[1] && changed[1] <= changed[2] && changed[2] <= changed[3] && changed[0] > 0)) {
    throw new Error(`glyph-fill: seed glide should change cells gradually, got ${changed.join(', ')}`)
  }
}

function computeGlyphCells(svg: string) {
  return Array.from(svg.matchAll(/<use [^>]*href="#([^"]+)"/g), (match) => match[1])
}

// Animation axis: timelines close the loop, keys are hit exactly, eases stay in range, seed tracks glide.
{
  const timeline = await import('../src/tools/timeline')
  const { defaultTimeline, evaluateTimeline, frameCount, frameTime, setKey, seedGlideTrack, SEED_TRACK, videoSize, applyEase, EASES } = timeline
  for (const ease of EASES) {
    if (Math.abs(applyEase(ease.value, 0)) > 1e-9) throw new Error(`ease ${ease.value} should start at 0`)
    if (ease.value !== 'step' && Math.abs(applyEase(ease.value, 1) - 1) > 1e-9) throw new Error(`ease ${ease.value} should end at 1`)
  }
  for (const tool of tools) {
    const parameters = buildToolRequest(tool, { seed: 1 }).parameters
    const spec = defaultTimeline(tool, parameters)
    const count = frameCount(spec)
    const base = { seed: 5, parameters }
    const first = evaluateTimeline(tool, spec, base, frameTime(spec, 0))
    if (JSON.stringify(first) !== JSON.stringify(evaluateTimeline(tool, spec, base, frameTime(spec, count)))) throw new Error(`${tool.id}: frame ${count} should equal frame 0`)
    if (JSON.stringify(first.parameters) !== JSON.stringify(parameters)) throw new Error(`${tool.id}: frame 0 of the default timeline should be the still`)
    const track = spec.tracks[0]
    if (track) {
      const definition = tool.parameters.find((item) => item.id === track.target)
      if (!definition || definition.kind !== 'range') throw new Error(`${tool.id}: default timeline animates a non-range parameter`)
      for (const { t, value } of track.keys) {
        const met = Number(evaluateTimeline(tool, spec, base, t).parameters[track.target])
        if (Math.abs(met - Number(value)) > 1e-6) throw new Error(`${tool.id}: ${met} at ${t} should be the key's ${value}`)
      }
      for (const index of [1, Math.floor(count / 3), count - 1]) {
        const frame = evaluateTimeline(tool, spec, base, frameTime(spec, index))
        const value = Number(frame.parameters[track.target])
        if (value < definition.min - 1e-9 || value > definition.max + 1e-9) throw new Error(`${tool.id}: frame ${index} leaves the range`)
        assertOutput(tool, tool.run(buildToolRequest(tool, { seed: frame.seed, parameters: frame.parameters })), `timeline frame ${index}`)
      }
    }
  }

  // Three keys with different eases, and a select parameter that cuts.
  const glyphFillTool = tools.find((tool) => tool.id === 'glyph-fill')!
  let spec = { seconds: 4, fps: 30, tracks: [] } as Parameters<typeof setKey>[0]
  spec = setKey(spec, 'glyph.detail', 0, 30)
  spec = setKey(spec, 'glyph.detail', 0.25, 90, 'step')
  spec = setKey(spec, 'glyph.detail', 0.5, 60, 'linear')
  spec = setKey(spec, 'glyph.mode', 0, 'uniform')
  spec = setKey(spec, 'glyph.mode', 0.5, 'edge')
  const value = (t: number, id = 'glyph.detail') => evaluateTimeline(glyphFillTool, spec, { seed: 1, parameters: {} }, t).parameters[id]
  if (value(0.25) !== 90 || value(0.4) !== 90) throw new Error(`step key should hold, got ${value(0.4)}`)
  if (Math.abs(Number(value(0.75)) - 45) > 1e-9) throw new Error(`linear key from 60 back to 30 should be 45 at 0.75, got ${value(0.75)}`)
  if (value(0.49, 'glyph.mode') !== 'uniform' || value(0.5, 'glyph.mode') !== 'edge') throw new Error('select keys should cut')
  if (spec.tracks[0].keys.length !== 3 || setKey(spec, 'glyph.detail', 0.2501, 70).tracks[0].keys.length !== 3) throw new Error('a key at the same frame should be replaced')

  // Seed track: integer frames at keys, blends between, and Seed x Time offsets.
  const seedSpec = { seconds: 4, fps: 30, tracks: [seedGlideTrack(10, 4)] }
  const seeds = [0, 0.125, 0.25, 0.875].map((t) => evaluateTimeline(glyphFillTool, seedSpec, { seed: 1, parameters: {} }, t))
  if (seeds[0].seed !== 10 || seeds[0].seedBlend || seeds[2].seed !== 11 || seeds[2].seedBlend) throw new Error('seed keys should land on whole seeds')
  if (seeds[1].seed !== 10 || seeds[1].seedBlend?.to !== 11 || Math.abs(seeds[1].seedBlend.amount - 0.5) > 1e-9) throw new Error(`seed glide midpoint: ${JSON.stringify(seeds[1])}`)
  if (seeds[3].seed !== 13 || seeds[3].seedBlend?.to !== 10) throw new Error('the last seed should glide back to the first across the loop seam')
  const offset = evaluateTimeline(glyphFillTool, seedSpec, { seed: 1, parameters: {} }, 0.125, 5)
  if (offset.seed !== 15 || offset.seedBlend?.to !== 16) throw new Error('seed offset should shift every keyed seed')
  if (seedSpec.tracks[0].target !== SEED_TRACK) throw new Error('seed glide track target')

  // Camera track: push-in keys are hit exactly, zoom glides geometrically, the view never leaves the canvas.
  {
    const { applyCamera, cameraRect, parseCamera } = await import('../src/tools/camera')
    const { CAMERA_TRACK, pushInTrack } = timeline
    const camSpec = { seconds: 4, fps: 30, tracks: [pushInTrack({ seconds: 4, fps: 30, tracks: [] }, '', 0)] }
    if (camSpec.tracks[0].target !== CAMERA_TRACK || camSpec.tracks[0].keys.length !== 4) throw new Error('push-in should be a four-key camera track')
    const cameraAtT = (t: number) => evaluateTimeline(glyphFillTool, camSpec, { seed: 1, parameters: {} }, t).camera
    if (cameraAtT(0) !== '1|0.5|0.5' || cameraAtT(0.4) !== '1.6|0.5|0.5' || cameraAtT(0.45) !== '1.6|0.5|0.5') throw new Error(`push-in keys and hold: ${cameraAtT(0)} ${cameraAtT(0.4)} ${cameraAtT(0.45)}`)
    if (Math.abs(parseCamera(cameraAtT(0.2)).zoom - Math.sqrt(1.6)) > 1e-3) throw new Error(`smooth push-in midpoint should be the geometric mean, got ${cameraAtT(0.2)}`)
    if (cameraAtT(0.95) !== '1|0.5|0.5') throw new Error('the camera should hold wide after pulling back')
    const pan = { seconds: 2, fps: 30, tracks: [{ target: CAMERA_TRACK, keys: [{ t: 0, value: '2|0.25|0.25', ease: 'smooth' as const }, { t: 0.5, value: '3|0.9|0.9', ease: 'linear' as const }] }] }
    for (let index = 0; index < frameCount(pan); index += 1) {
      const rect = cameraRect(parseCamera(evaluateTimeline(glyphFillTool, pan, { seed: 1, parameters: {} }, frameTime(pan, index)).camera))
      if (rect.x < -1e-9 || rect.y < -1e-9 || rect.x + rect.w > 1 + 1e-9 || rect.y + rect.h > 1 + 1e-9) throw new Error(`camera frame ${index} leaves the canvas: ${JSON.stringify(rect)}`)
    }
    if (parseCamera('9|-1|2').zoom !== 4 || parseCamera('2|0|1').cx !== 0.25 || parseCamera('2|0|1').cy !== 0.75) throw new Error('cameras should settle inside the canvas')
    for (const tool of tools) {
      const out = tool.run(buildToolRequest(tool, { seed: 1 }))
      if (applyCamera(out.svg, '') !== out.svg || applyCamera(out.svg, '1|0.5|0.5') !== out.svg) throw new Error(`${tool.id}: a wide camera should leave the SVG alone`)
      const framed = applyCamera(out.svg, '2|0.5|0.5')
      const root = framed.slice(0, framed.indexOf('>') + 1)
      const expected = `<svg xmlns="http://www.w3.org/2000/svg" width="${out.width}" height="${out.height}" viewBox="${out.width / 4} ${out.height / 4} ${out.width / 2} ${out.height / 2}">`
      if (root !== expected || framed !== `${expected}${out.svg}</svg>`) throw new Error(`${tool.id}: camera should nest the picture untouched in a framed SVG, got ${root}`)
    }
  }

  const { composeUiFrame, UI_FRAME } = await import('../src/tools/loopChrome')
  for (const tool of tools) {
    const parameters = buildToolRequest(tool, { seed: 1 }).parameters
    for (const spec of [defaultTimeline(tool, parameters), { ...defaultTimeline(tool, parameters), tracks: [...defaultTimeline(tool, parameters).tracks, seedGlideTrack(1)] }]) {
      const at = evaluateTimeline(tool, spec, { seed: 1, parameters }, 0.1)
      const out = tool.run(buildToolRequest(tool, { seed: at.seed, seedBlend: at.seedBlend, parameters: at.parameters }))
      const ui = composeUiFrame({ tool, svg: out.svg, width: out.width, height: out.height, timeline: spec, seed: at.seed, seedBlend: at.seedBlend, parameters: at.parameters, frameIndex: 0, frameCount: frameCount(spec) })
      if (!ui.startsWith(`<svg xmlns="http://www.w3.org/2000/svg" width="${UI_FRAME.width}" height="${UI_FRAME.height}"`) || (ui.match(/<svg /g) ?? []).length !== (out.svg.match(/<svg /g) ?? []).length + 1) {
        throw new Error(`${tool.id}: UI loop frame should wrap exactly one tool SVG`)
      }
    }
  }
  const size = videoSize(1600, 2000)
  if (size.width !== 1080 || size.height !== 1350) throw new Error(`video size ${size.width}x${size.height}`)
  for (const [w, h, ew, eh] of [[1600, 1600, 1080, 1080], [1600, 2134, 1080, 1440], [2844, 1600, 1920, 1080], [1600, 2844, 1080, 1920]]) {
    const at = videoSize(w, h)
    if (at.width !== ew || at.height !== eh) throw new Error(`video size of ${w}x${h}: ${at.width}x${at.height}, expected ${ew}x${eh}`)
  }
}

// Crop as an input: deterministic, changes the picture, never counts as a parameter, and the
// preprocessing line reports it. Every image tool reads the crop through resolveSubject.
{
  const { cropKey, croppedToolImage, frameToRect, parseCropFrame, formatCropFrame } = await import('../src/tools/image/crop')
  const { preprocessLine } = await import('../src/tools/image/preprocess')
  const { getToolImage, SAMPLE_IMAGES } = await import('../src/tools/image/store')
  const frame = '4:5|1.6|0.5|0.4'
  if (formatCropFrame(parseCropFrame(frame)) !== frame) throw new Error('crop frame should round-trip')
  if (formatCropFrame(parseCropFrame('free|1|0.5|0.5')) !== '') throw new Error('an uncropped frame should store as empty')
  const sample = getToolImage(SAMPLE_IMAGES[0].key)
  if (!sample) throw new Error('samples should be loaded by the image tools')
  const rect = frameToRect(parseCropFrame(frame), sample.width, sample.height)
  if (!rect || Math.abs((rect.w * sample.width) / (rect.h * sample.height) - 0.8) > 0.01) throw new Error(`crop rect should keep 4:5, got ${JSON.stringify(rect)}`)
  if (rect.x < 0 || rect.y < 0 || rect.x + rect.w > 1.0001 || rect.y + rect.h > 1.0001) throw new Error('crop rect should stay inside the photo')
  const cropped = croppedToolImage(sample.key, frame)
  if (!cropped || cropped.key === sample.key || cropped.width >= sample.width) throw new Error('crop should produce a smaller image')
  const line = preprocessLine(sample, parseCropFrame(frame))
  if (!line.includes('crop 4:5') || !line.includes('mask ')) throw new Error(`preprocess line: ${line}`)
  for (const tool of tools.filter((item) => item.inputs.some((input) => input.kind === 'image'))) {
    // A sticker has words on it unless it is a photo cut out.
    const parameters = tool.id === 'sticker' ? tool.presets.find((preset) => preset.id === 'camera')!.parameters : {}
    const whole = run(tool, 3, {}, parameters)
    const a = run(tool, 3, { [cropKey('subject')]: frame }, parameters)
    const b = run(tool, 3, { [cropKey('subject')]: frame }, parameters)
    if (a.svg !== b.svg) throw new Error(`${tool.id}: cropped run is non-deterministic`)
    if (a.svg === whole.svg) throw new Error(`${tool.id}: crop should change the picture`)
    assertOutput(tool, a, 'cropped')
  }
  console.log(`crop: ${line}`)
}

console.log(`Tool verification passed for ${tools.length} tool(s).`)

// Region Pattern: the partition follows the count, the darkest region stays solid, glyph tiles
// follow the library, the seed redraws patterns over a fixed partition, and flow loops whole tiles.
const regionPattern = tools.find((tool) => tool.id === 'region-pattern')
if (regionPattern) {
  for (const count of [2, 6, 10]) {
    const output = run(regionPattern, 1, undefined, { 'region.count': count })
    if (!(output.stats.regions >= Math.min(count, 2) && output.stats.regions <= count)) throw new Error(`region-pattern: count ${count} gave ${output.stats.regions} regions`)
    if (output.stats.solidRegions !== 1) throw new Error(`region-pattern: count ${count} should keep one solid region`)
  }
  const geometric = run(regionPattern, 1, undefined, { 'region.library': 'geometric' })
  const glyph = run(regionPattern, 1, undefined, { 'region.library': 'glyph' })
  if (geometric.stats.glyphRegions !== 0) throw new Error('region-pattern: geometric library should use no glyph tiles')
  if (!(glyph.stats.glyphRegions >= 2)) throw new Error(`region-pattern: glyph library drew ${glyph.stats.glyphRegions} glyph regions`)
  if (run(regionPattern, 1, { glyphs: '' }, { 'region.library': 'glyph' }).stats.glyphRegions !== 0) throw new Error('region-pattern: empty glyphs should fall back to geometric tiles')
  const subject = run(regionPattern, 1, undefined, { 'region.scope': 'subject' })
  if (!(subject.stats.cells < geometric.stats.cells * 0.6)) throw new Error('region-pattern: subject scope should partition only the subject')
  const a = run(regionPattern, 3)
  const b = run(regionPattern, 4)
  if (a.svg === b.svg) throw new Error('region-pattern: seed should change the patterns')
  if (a.stats.cells !== b.stats.cells || a.stats.regions !== b.stats.regions) throw new Error('region-pattern: seed should not change the partition')
  const paths = (svg: string) => svg.match(/<path d="[^"]*" fill="url\(#rp-\d+\)"/g)?.join('') ?? ''
  if (paths(a.svg) !== paths(b.svg)) throw new Error('region-pattern: seed should not move region outlines')
  const still = run(regionPattern, 5, undefined, { 'region.flow': 0 })
  const moving = run(regionPattern, 5, undefined, { 'region.flow': 0.5 })
  const looped = run(regionPattern, 5, undefined, { 'region.flow': 1 })
  if (still.svg === moving.svg) throw new Error('region-pattern: flow should move the patterns')
  if (looped.svg === still.svg) throw new Error('region-pattern: flow 1 should shift by whole tiles, not be a no-op string')
  // v2: a soft backdrop gradient joins into one surface instead of blotches (v1 left 55% of the side table's backdrop in one region).
  const sideTable = run(regionPattern, 1, { subject: 'sample:side-table' }, { 'region.count': 6, 'region.simplify': 0.5, 'region.scope': 'photo' })
  if (!(sideTable.stats.backdropShare >= 0.7)) throw new Error(`region-pattern: side table backdrop should be one region, got ${sideTable.stats.backdropShare}`)
  // v2: glyph regions place whole glyphs (no clipped pattern fill), and a flow step keeps them whole too.
  for (const flow of [0, 0.37]) {
    const whole = run(regionPattern, 1, undefined, { 'region.library': 'glyph', 'region.flow': flow })
    if (!(whole.stats.glyphs > 20)) throw new Error(`region-pattern: glyph library placed ${whole.stats.glyphs} whole glyphs`)
    const glyphFills = (whole.svg.match(/<path d="[^"]*" fill="url\(#rp-\d+\)"/g) ?? []).length
    if (glyphFills + whole.stats.glyphRegions > whole.stats.regions) throw new Error('region-pattern: glyph regions should not be filled with a clipped pattern')
  }
  const missing = run(regionPattern, 1, { subject: 'upload:does-not-exist' })
  if (missing.stats.missingImage !== 1) throw new Error('region-pattern: unknown image key should report missingImage')
}

// Type Layout layer: every tool, every flow and solver, several picks. Text must fit, stay off
// the art when avoiding it, be deterministic, and leave the art alone when off.
const LAYOUT_SOLVERS = ['grid', 'split', 'free'] as const
for (const tool of tools) {
  const off = run(tool, 3)
  if (off.stats.layoutVersion) throw new Error(`${tool.id}: type layout should be off by default`)
  if (off.occupancy) throw new Error(`${tool.id}: the occupancy grid should not leave the layer`)
  if (!tool.parameters.some((parameter) => parameter.id.startsWith(LAYOUT_PREFIX))) continue
  for (const ratio of toolRatios(tool)) {
    let index = 0
    for (const flow of ['avoid', 'overprint'] as const) {
      for (const solver of LAYOUT_SOLVERS) {
        for (const seed of [1, 41]) {
          const pick = 1 + (index++ % 4)
          const parameters = { 'layout.mode': flow, 'layout.solver': solver, 'layout.pick': pick }
          await tool.prepareFor?.(parameters, readToolAsset)
          const first = run(tool, seed, undefined, parameters, ratio)
          const second = run(tool, seed, undefined, parameters, ratio)
          const label = `layout ${flow}/${solver}/pick ${pick} seed ${seed} at ${ratio}`
          if (first.svg !== second.svg) throw new Error(`${tool.id} ${label}: non-deterministic`)
          assertOutput(tool, first, label)
          if (first.occupancy) throw new Error(`${tool.id} ${label}: the occupancy grid should not leave the layer`)
          if (first.scene) throw new Error(`${tool.id} ${label}: a typeset poster must not carry the art's canvas draw list`)
          if ((first.stats.layoutBlocks ?? 0) < 3) throw new Error(`${tool.id} ${label}: placed only ${first.stats.layoutBlocks} text blocks`)
          if (first.stats.layoutOverflow) throw new Error(`${tool.id} ${label}: text overflowed`)
          if (flow === 'avoid' && (first.stats.layoutOverlap ?? 0) > 0.05) {
            throw new Error(`${tool.id} ${label}: text sits on the art (overlap ${first.stats.layoutOverlap})`)
          }
        }
      }
    }
  }
  // An old link with the retired 'wrap' flow still lays the text out, as 'avoid'.
  const legacy = run(tool, 1, undefined, { 'layout.mode': 'wrap' })
  if (legacy.svg !== run(tool, 1, undefined, { 'layout.mode': 'avoid' }).svg) throw new Error(`${tool.id}: layout.mode=wrap should read as avoid`)
  for (const preset of tool.presets.filter((item) => item.parameters['layout.mode'] && item.parameters['layout.mode'] !== 'off')) {
    const output = run(tool, 1, preset.inputs, preset.parameters)
    if (!output.stats.layoutVersion) throw new Error(`${tool.id} preset ${preset.id}: layout did not run`)
    if (output.stats.layoutOverflow) throw new Error(`${tool.id} preset ${preset.id}: text overflowed`)
  }
}
console.log('type layout: all tools x flows x solvers x picks place every block')

// subject-mask ratios: the outline is as thick on screen at every ratio (short side / 600).
{
  const mask = tools.find((tool) => tool.id === 'subject-mask')!
  for (const ratio of toolRatios(mask)) {
    const out = run(mask, 1, undefined, { 'mask.view': 'outline' }, ratio)
    const scale = Number(/scale\(([\d.]+)\)/.exec(out.svg)?.[1])
    const stroke = Number(/stroke-width="([\d.]+)"/.exec(out.svg)?.[1])
    const expected = Math.max(1.5, Math.min(RATIO_SIZES[ratio].width, RATIO_SIZES[ratio].height) / 600)
    if (Math.abs(stroke * scale - expected) > 0.05) throw new Error(`subject-mask at ${ratio}: outline ${(stroke * scale).toFixed(2)} px on screen, expected ${expected.toFixed(2)}`)
  }
}

// image-stretch ratios: the corner ticks keep one weight on screen at every ratio (short side / 900).
{
  const stretchTool = tools.find((tool) => tool.id === 'image-stretch')!
  const preset = stretchTool.presets.find((item) => item.id === 'chair')!
  for (const ratio of toolRatios(stretchTool)) {
    const out = run(stretchTool, 1, preset.inputs, preset.parameters, ratio)
    const stroke = Number(/stroke-linecap="square"/.test(out.svg) ? /stroke-width="([\d.]+)" stroke-linecap="square"/.exec(out.svg)?.[1] : NaN)
    const expected = Math.max(1.5, Math.min(RATIO_SIZES[ratio].width, RATIO_SIZES[ratio].height) / 900)
    if (!(Math.abs(stroke - expected) < 0.01)) throw new Error(`image-stretch at ${ratio}: tick stroke ${stroke}, expected ${expected.toFixed(2)}`)
  }
}

// Canvas ratios for the map-like procedures: line weights come from the short side, so every
// offered ratio draws the same stroke widths as the default (the short side is 1600 at each).
// Which modules find room on a micrographics sheet differs by ratio, and a monogram brings weights of its own,
// so there it is the weights every sheet has (the hairline and the frame), over twelve seeds.
for (const [id, seeds] of [['contour', 1], ['micrographics', 12]] as const) {
  const tool = tools.find((item) => item.id === id)!
  const drawn = (seed: number, ratio: RatioId) => new Set([...tool.run(buildToolRequest(tool, { seed, ratio })).svg.matchAll(/stroke-width="([\d.]+)"/g)].map((match) => match[1]))
  const widths = (ratio: RatioId) => {
    const sheets = Array.from({ length: seeds }, (_, i) => drawn(i + 1, ratio))
    return [...sheets[0]].filter((width) => sheets.every((sheet) => sheet.has(width))).sort().join(',')
  }
  const base = widths(toolRatios(tool)[0])
  if (!base) throw new Error(`${id}: no stroke width is on every sheet`)
  for (const ratio of toolRatios(tool)) if (widths(ratio) !== base) throw new Error(`${id} at ${ratio}: stroke widths ${widths(ratio)}, expected ${base}`)
}

// Type Layout and the post layers on all five canvases, on the simplest art.
{
  const art = tools.find((tool) => tool.id === 'subject-mask')!
  const { RATIO_IDS } = await import('../src/tools/ratios')
  for (const ratio of RATIO_IDS) {
    let index = 0
    for (const flow of ['avoid', 'overprint'] as const) {
      for (const solver of LAYOUT_SOLVERS) {
        for (const seed of [1, 41]) {
          const pick = 1 + (index++ % 4)
          const parameters = { 'layout.mode': flow, 'layout.solver': solver, 'layout.pick': pick }
          await art.prepareFor?.(parameters, readToolAsset)
          const first = run(art, seed, undefined, parameters, ratio)
          const label = `layout at ${ratio} ${flow}/${solver}/pick ${pick} seed ${seed}`
          if (first.svg !== run(art, seed, undefined, parameters, ratio).svg) throw new Error(`${label}: non-deterministic`)
          assertOutput(art, first, label)
          if (first.width !== RATIO_SIZES[ratio].width || first.height !== RATIO_SIZES[ratio].height) throw new Error(`${label}: drew ${first.width}×${first.height}`)
          if ((first.stats.layoutBlocks ?? 0) < 3) throw new Error(`${label}: placed only ${first.stats.layoutBlocks} text blocks`)
          if (first.stats.layoutOverflow) throw new Error(`${label}: text overflowed`)
          if (flow === 'avoid' && (first.stats.layoutOverlap ?? 0) > 0.05) throw new Error(`${label}: text sits on the art (overlap ${first.stats.layoutOverlap})`)
        }
      }
    }
    const gradient = art.parameters.find((parameter) => parameter.id === GRADIENT_MAP_PARAMETER)
    const post = run(art, 1, undefined, { 'post.grain': 0.5, ...(gradient?.kind === 'range' ? { [GRADIENT_MAP_PARAMETER]: gradient.max } : {}) }, ratio)
    assertOutput(art, post, `post layers at ${ratio}`)
    const root = /^<svg[^>]*\bwidth="(\d+)" height="(\d+)"/.exec(post.svg)
    if (!root || Number(root[1]) !== RATIO_SIZES[ratio].width || Number(root[2]) !== RATIO_SIZES[ratio].height) throw new Error(`post layers at ${ratio}: root is ${root?.[1]}×${root?.[2]}`)
  }
  console.log('type layout and post layers: five canvases')
}

// Micrographics: both flavours fill the sheet, callouts follow the count, every value is
// measured (the serial follows the seed, the swatches are the subject's colours), the boot
// animation empties the sheet at 0 and nothing reaches the subject.
const micro = tools.find((tool) => tool.id === 'micrographics')
if (micro) {
  for (const flavor of ['label', 'hud']) {
    for (const layout of ['corners', 'strip', 'both']) {
      const output = run(micro, 1, undefined, { 'micro.flavor': flavor, 'micro.layout': layout, 'micro.density': 0.6 })
      if (!(output.stats.modules >= 6)) throw new Error(`micrographics: ${flavor}/${layout} placed only ${output.stats.modules} modules`)
      if (output.svg.includes('currentColor')) throw new Error('micrographics: artwork must not use currentColor')
    }
  }
  for (const [density, count] of [[0, 1], [0.5, 3], [1, 4]] as const) {
    const output = run(micro, 2, undefined, { 'micro.density': density })
    if (output.stats.callouts !== count) throw new Error(`micrographics: density ${density} drew ${output.stats.callouts} callouts, expected ${count}`)
  }
  // Image filters redraw the cut-out as plain SVG marks: no embedded photo is drawn.
  for (const filter of ['dither', 'pixel', 'halftone']) {
    for (const layout of ['corners', 'widget']) {
      const output = run(micro, 1, undefined, { 'micro.image': filter, 'micro.layout': layout })
      if (output.svg.includes('<use href="#mg-img"')) throw new Error(`micrographics: ${filter}/${layout} should not draw the photo`)
      if (!(output.stats.svgBytes < 1_500_000)) throw new Error(`micrographics: ${filter}/${layout} SVG is ${output.stats.svgBytes} bytes`)
    }
  }
  const sparse = run(micro, 1, undefined, { 'micro.density': 0 })
  const dense = run(micro, 1, undefined, { 'micro.density': 1 })
  if (!(dense.stats.modules > sparse.stats.modules)) throw new Error('micrographics: density should add modules')
  const off = run(micro, 1, undefined, { 'micro.boot': 0 })
  const half = run(micro, 1, undefined, { 'micro.boot': 0.5 })
  const full = run(micro, 1, undefined, { 'micro.boot': 1 })
  const uses = (svg: string) => (svg.match(/<use href="#mgt-/g) ?? []).length
  if (uses(off.svg) !== 0) throw new Error('micrographics: boot 0 should draw no text')
  if (!(uses(half.svg) > 0 && uses(half.svg) < uses(full.svg))) throw new Error('micrographics: boot 0.5 should draw part of the text')
  if (run(micro, 3).svg === run(micro, 4).svg) throw new Error('micrographics: seed should change the sheet')
  // Widget: the micrographics gather into 1, 2 or 3 cards, off the photo, each card holding modules.
  for (const [density, cards] of [[0, 1], [0.5, 2], [1, 3]] as const) {
    const output = run(micro, 1, undefined, { 'micro.layout': 'widget', 'micro.density': density })
    if (output.stats.zones !== cards) throw new Error(`micrographics: widget density ${density} drew ${output.stats.zones} cards`)
    if (!(output.stats.modules >= cards * 3)) throw new Error(`micrographics: widget cards hold only ${output.stats.modules} modules`)
  }
  // One poster never repeats a module (a text group or a mark), in any flavour, layout or density.
  for (const flavor of ['label', 'hud']) {
    for (const layout of ['corners', 'strip', 'both', 'widget']) {
      for (const density of [0, 0.5, 1]) {
        for (const seed of [1, 2, 3]) {
          const output = run(micro, seed, undefined, { 'micro.flavor': flavor, 'micro.layout': layout, 'micro.density': density })
          if (output.stats.repeats !== 0) throw new Error(`micrographics: ${flavor}/${layout}/${density} seed ${seed} repeats ${output.stats.repeats} module(s)`)
          // Hierarchy: every poster layout carries one hero module at large size.
          if (layout !== 'widget' && output.stats.heroes !== 1) throw new Error(`micrographics: ${flavor}/${layout}/${density} seed ${seed} has ${output.stats.heroes} hero modules, expected 1`)
        }
      }
    }
  }
  // Symbol library: unique ids, every mark draws plain SVG (no CSS variables), and the supporting
  // graphics (monogram, legend, emblem, accents) reach the sheets.
  if (new Set(SYMBOLS.map((symbol) => symbol.id)).size !== SYMBOLS.length) throw new Error('micrographics: symbol ids must be unique')
  for (const symbol of SYMBOLS) {
    const drawn = symbol.draw(40, 1, '#fff')
    if (!drawn.includes('<') || drawn.includes('var(') || drawn.includes('NaN')) throw new Error(`micrographics: symbol ${symbol.id} draws ${drawn.slice(0, 80)}`)
  }
  const supporting = new Set<string>()
  for (const flavor of ['label', 'hud']) {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const output = run(micro, seed, undefined, { 'micro.flavor': flavor, 'micro.density': 1, 'micro.script': seed % 2 ? 'en' : 'zh' })
      if (output.svg.includes('var(')) throw new Error('micrographics: artwork must not use CSS variables')
      if (!(output.stats.accents >= 1)) throw new Error(`micrographics: ${flavor} seed ${seed} placed no accent marks`)
      for (const kind of ['monogram', 'symbols', 'emblem', 'sign']) if ((output.stats[`has_${kind}`] ?? 0) > 0) supporting.add(kind)
    }
  }
  for (const kind of ['monogram', 'symbols', 'emblem', 'sign']) if (!supporting.has(kind)) throw new Error(`micrographics: no dense sheet drew a ${kind}`)
  // Monograms and signs: every frame × arrangement, seal and sign style draws, and every sign
  // word is set from characters the label faces carry (a missing glyph would leave a gap).
  {
    await loadFaces(['monoLight', 'hanSong', 'hanText', 'hanTextBold', 'hanTextLight'], readToolAsset)
    const text = new TextKit({ regular: getFace('mono')!, bold: getFace('monoBold')!, light: getFace('monoLight')!, hanDisplay: getFace('hanSans')!, hanText: getFace('hanText'), hanTextBold: getFace('hanTextBold'), hanTextLight: getFace('hanTextLight'), displayFrom: 16 * 1.6 })
    for (const word of [...SIGN_WORDS, ...SIGN_KANA, ...SIGN_TAGS]) {
      for (const char of word) if (char !== ' ' && !(text.width(char, 10, { bold: true }) > 0)) throw new Error(`micrographics: sign word ${word} uses ${char}, which the label face lacks`)
    }
    const context = (seed: number, flavor: 'label' | 'hud', script: 'en' | 'zh') => {
      const rng = createRng(seed)
      return { text, u: 1.6, ink: '#111', accent: '#f40', background: '#fff', rng, flavor, script, symbols: symbolDeck(rng.next), info: { nameZh: '台灯', nameEn: 'TABLE LAMP', seed, edition: 'No.0001', engine: 'micrographics@1', canvas: { width: 1600, height: 2000 } } } as unknown as ModuleContext
    }
    const drawn = (block: Block, what: string) => {
      const svg = block.draw(1)
      if (!(block.w > 0 && block.h > 0) || !svg.includes('<use') || svg.includes('NaN') || svg.includes('var(')) throw new Error(`micrographics: ${what} drew ${svg.slice(0, 80)}`)
    }
    MONOGRAM_FRAMES.forEach((frame, i) => MONOGRAM_ARRANGEMENTS.forEach((arrangement, j) => drawn(monogram(context(i * 10 + j, 'label', 'en'), { frame, arrangement }), `monogram ${frame}/${arrangement}`)))
    for (const seal of SEAL_KINDS) drawn(monogram(context(3, 'label', 'zh'), { seal }), `seal ${seal}`)
    for (const style of SIGN_STYLES) for (const flavor of ['label', 'hud'] as const) for (const seed of [1, 2, 3, 4, 5]) drawn(sign(context(seed, flavor, 'zh'), style), `sign ${style}/${flavor}`)

    // Visual QA: text set in a box (a sign's word, a seal's characters, a monogram's letters)
    // sits in the middle of it by its ink, with the same padding on opposite sides, and inside it.
    // Every frame × arrangement, seal and sign style is drawn over several names and seeds.
    text.qa = []
    const names = [
      ['台灯', 'TABLE LAMP'],
      ['饭团', 'ONIGRI'],
      ['运动鞋', 'SNEAKER'],
      ['甜甜圈', 'DONUT'],
      ['吊灯', 'PENDANT LAMP'],
      ['相机', 'WXYZ QJ'],
    ] as const
    const named = (seed: number, flavor: 'label' | 'hud', script: 'en' | 'zh', [zh, en]: readonly [string, string]) => {
      const ctx = context(seed, flavor, script)
      ctx.info = { ...ctx.info, nameZh: zh, nameEn: en }
      return ctx
    }
    names.forEach((name, n) => {
      for (const frame of MONOGRAM_FRAMES) for (const arrangement of MONOGRAM_ARRANGEMENTS) monogram(named(n + 1, 'label', 'en', name), { frame, arrangement }).draw(1)
      for (const seal of SEAL_KINDS) monogram(named(n + 1, 'label', 'zh', name), { seal }).draw(1)
      for (const style of SIGN_STYLES) for (const flavor of ['label', 'hud'] as const) for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) sign(named(seed * 7 + n, flavor, 'zh', name), style).draw(1)
      for (const script of ['en', 'zh'] as const) {
        const ctx = named(n + 1, 'label', script, name)
        ctx.facts = { mask: { source: 'auto', tolerance: 40 } } as unknown as ModuleContext['facts']
        for (const kind of ['title', 'stamp', 'caution'] as const) makeModule(kind, ctx).draw(1)
      }
    })
    const records = text.qa
    text.qa = undefined

    // Weight contrast: a text group pairs a bold lead with light or regular notes, so it reads in
    // order instead of as one grey block. Every group module draws at least two weights.
    const weightOf = (face: string) => (/Bold$|^hanSans$|^hanSong$/.test(face) ? 'bold' : /Light$/.test(face) ? 'light' : 'regular')
    const stubFacts = {
      box: { x: 400, y: 300, w: 800, h: 1200 },
      centroid: { x: 800, y: 900 },
      top: { x: 800, y: 300 },
      bottom: { x: 800, y: 1500 },
      left: { x: 400, y: 800 },
      right: { x: 1200, y: 800 },
      area: 0.3,
      colours: [{ hex: '#D99631', share: 0.5 }, { hex: '#483F36', share: 0.3 }, { hex: '#D1B89A', share: 0.2 }],
      tones: Array.from({ length: 24 }, (_, i) => (i % 7) / 7),
      luma: 0.5,
      source: { width: 1200, height: 1500 },
      mask: { source: 'auto', tolerance: 40 },
    }
    const TEXT_GROUPS = ['spec', 'bignum', 'status', 'stamp', 'caution', 'maker', 'levels', 'ruler', 'sign', 'callout'] as const
    for (const script of ['en', 'zh'] as const) {
      for (const kind of TEXT_GROUPS) {
        for (const seed of [1, 2, 3]) {
          const ctx = named(seed, 'label', script, names[seed % names.length])
          ctx.facts = stubFacts as unknown as ModuleContext['facts']
          const svg = kind === 'callout' ? calloutBlock(ctx, 'EDGE', 'X 0400').draw(1) : makeModule(kind, ctx).draw(1)
          const weights = new Set([...svg.matchAll(/href="#mgt-([a-zA-Z]+)\d+-/g)].map((match) => weightOf(match[1])))
          if (weights.size < 2) throw new Error(`micrographics QA: ${kind} (${script}) sets its text in one weight (${[...weights].join(', ')}); pair a bold lead with light notes`)
        }
      }
    }
    const kinds = new Set<string>()
    for (const { what, container: box, ink, axes } of records) {
      kinds.add(what.replace(/^monogram\.[a-z]+\./, 'monogram.'))
      const left = ink.x - box.x
      const right = box.x + box.w - (ink.x + ink.w)
      const top = ink.y - box.y
      const bottom = box.y + box.h - (ink.y + ink.h)
      const where = `micrographics QA: ${what} (padding left ${left.toFixed(1)}, right ${right.toFixed(1)}, top ${top.toFixed(1)}, bottom ${bottom.toFixed(1)} px)`
      const slack = 0.5
      if (Math.min(top, bottom) < -slack || (axes === 'both' && Math.min(left, right) < -slack)) throw new Error(`${where}: the text runs out of its box`)
      if (Math.abs(top - bottom) > Math.max(1, box.h * 0.03)) throw new Error(`${where}: unequal padding above and below`)
      if (axes === 'both' && Math.abs(left - right) > Math.max(1, box.w * 0.03)) throw new Error(`${where}: unequal padding left and right`)
    }
    if (records.length < 500) throw new Error(`micrographics QA: only ${records.length} boxes were checked`)
    console.log(`micrographics QA: ${records.length} text boxes centred (${kinds.size} kinds); ${TEXT_GROUPS.length} text groups pair weights`)
  }
  const missing = run(micro, 1, { subject: 'upload:does-not-exist' })
  if (missing.stats.missingImage !== 1) throw new Error('micrographics: unknown image key should report missingImage')
}

// Photo Print: every method draws in the palette's own colours, more ink means more ink, and a page tells it its paper.
{
  const { photoPrintTool, printedOn } = await import('../src/tools/photo-print')
  const { PAPER_KINDS } = await import('../src/paper/paper')
  const { OWN_METHODS } = await import('../src/tools/photo-print/engine')
  const ink = (method: string, parameters: Record<string, ParameterValue> = {}) => run(photoPrintTool, 1, { subject: 'sample:chair' }, { 'print.method': method, ...parameters }).stats.inkShare
  for (const kind of [...PAPER_KINDS, ...OWN_METHODS]) {
    const [less, plain, more] = [-0.8, 0, 0.8].map((tone) => ink(kind, { 'print.tone': tone }))
    if (!(less < plain && plain < more)) throw new Error(`photo-print ${kind}: ink ${less}, ${plain}, ${more} does not grow with the tone`)
    // A chair on a plain backdrop: the backdrop stays paper.
    if (!(plain > 0.02 && plain < 0.3)) throw new Error(`photo-print ${kind}: ${plain} of the page is ink`)
  }
  const on = (parameters: Record<string, ParameterValue>, paper?: (typeof PAPER_KINDS)[number], scale = 1) => printedOn(parameters, paper, scale)
  if (on({ 'print.method': 'paper' }, 'riso')['print.method'] !== 'riso' || on({}, undefined)['print.method'] !== 'newsprint') throw new Error('photo-print: does not follow the paper')
  if (on({ 'print.method': 'copier' }, 'riso')['print.method'] !== 'copier') throw new Error('photo-print: a method of its own should win over the paper')
  if (on({ 'print.cell': 1.5 }, 'riso', 0.5)['print.cell'] !== 3) throw new Error('photo-print: dots should be as large in a frame half the size')
  if (run(photoPrintTool, 1, { subject: 'upload:does-not-exist' }).stats.missingImage !== 1) throw new Error('photo-print: unknown image key should report missingImage')
}

// Sample library: every sample decodes at 1200 × 1500 and its subject separates from the backdrop.
{
  const { getToolImage } = await import('../src/tools/image/store')
  const { resolveSubject } = await import('../src/tools/mask')
  for (const item of SAMPLE_IMAGES) {
    const image = getToolImage(item.key)
    if (!image || image.width !== 1200 || image.height !== 1500) throw new Error(`sample ${item.key} should decode at 1200 × 1500`)
    if (item.scene) continue
    const subject = resolveSubject({ subject: item.key }, 'subject')
    const area = subject?.mask.area ?? 0
    if (!(area > 0.03 && area < 0.7)) throw new Error(`sample ${item.key}: subject mask covers ${area.toFixed(3)} of the frame`)
  }
  console.log(`samples: ${SAMPLE_IMAGES.length} decode and mask`)
}

// Contour ripple: rings spread from the subject's edge at an even pitch, never enter it, and repeat per seed.
{
  const { distanceTo, rippleField, terrainNoise } = await import('../src/tools/contour/field')
  const { traceContours } = await import('../src/tools/mask/contour')
  type Mask = Parameters<typeof traceContours>[0]
  const cols = 120
  const rows = 120
  const levels = 12
  const pitch = 3.5
  const cx = 60
  const cy = 60
  const radius = 14
  const disc = new Float32Array(cols * rows)
  for (let i = 0; i < disc.length; i += 1) disc[i] = Math.hypot((i % cols) + 0.5 - cx, Math.floor(i / cols) + 0.5 - cy) < radius ? 1 : 0
  const trace = (field: Float32Array) =>
    Array.from({ length: levels }, (_, k) => traceContours({ width: cols, height: rows, alpha: field } as unknown as Mask, (k + 1) / (levels + 1)))
  // Relief 0: along eight rays from the disc's centre, each level crosses once, one pitch beyond the last.
  const flat = trace(rippleField(disc, cols, rows, levels, pitch))
  for (let a = 0; a < 8; a += 1) {
    const dx = Math.cos((a * Math.PI) / 4 + 0.3)
    const dy = Math.sin((a * Math.PI) / 4 + 0.3)
    const hits = flat.map((loops, k) => {
      let best = Infinity
      for (const loop of loops) {
        for (let j = 0; j < loop.length; j += 1) {
          const [px, py] = loop[j]
          const [qx, qy] = loop[(j + 1) % loop.length]
          // Ray (cx, cy) + t (dx, dy) against segment p + s (q - p).
          const ex = qx - px
          const ey = qy - py
          const den = dx * ey - dy * ex
          if (Math.abs(den) < 1e-9) continue
          const t = ((px - cx) * ey - (py - cy) * ex) / den
          const s = ((px - cx) * dy - (py - cy) * dx) / den
          if (t > 0 && s >= 0 && s <= 1) best = Math.min(best, t)
        }
      }
      if (!Number.isFinite(best)) throw new Error(`contour ripple: level ${k} does not cross ray ${a}`)
      return best
    })
    // Level levels-1 is the edge itself; each lower level sits one pitch further out.
    if (Math.abs(hits[levels - 1] - radius) > 0.6) throw new Error(`contour ripple: edge ring sits at ${hits[levels - 1].toFixed(2)}, not ${radius}`)
    for (let k = 0; k < levels - 1; k += 1) {
      const gap = hits[k] - hits[k + 1]
      if (Math.abs(gap - pitch) > 0.35) throw new Error(`contour ripple: ray ${a}, rings ${k + 1}→${k} are ${gap.toFixed(2)} apart, not ${pitch}`)
    }
  }
  // Relief 1 (the tool's wobble is relief × pitch × 4): rings bend but stay outside the shape, on a disc and an L.
  const ell = new Float32Array(cols * rows)
  for (let i = 0; i < ell.length; i += 1) {
    const x = i % cols
    const y = Math.floor(i / cols)
    ell[i] = (x >= 40 && x < 56 && y >= 30 && y < 90) || (x >= 40 && x < 85 && y >= 74 && y < 90) ? 1 : 0
  }
  const noise = terrainNoise(cols, rows, 8, 1, undefined)
  for (const [name, shape] of [['disc', disc], ['L', ell]] as const) {
    const wobbly = trace(rippleField(shape, cols, rows, levels, pitch, pitch * 4, noise))
    const toShape = distanceTo((i) => shape[i] >= 0.5, cols, rows)
    wobbly.forEach((loops, k) => {
      if (loops.length === 0) throw new Error(`contour ripple: ${name} level ${k} traced nothing at relief 1`)
      for (const loop of loops)
        for (const [px, py] of loop) {
          const cell = Math.min(rows - 1, Math.max(0, Math.floor(py))) * cols + Math.min(cols - 1, Math.max(0, Math.floor(px)))
          // The top level is the edge itself and must not drift off it; every other ring stays outside.
          if (k === levels - 1 && toShape[cell] > 1.5) throw new Error(`contour ripple: ${name} edge ring drifts ${toShape[cell].toFixed(1)} cells off the shape`)
          if (k < levels - 1 && shape[cell] >= 0.5) throw new Error(`contour ripple: ${name} level ${k} enters the shape at (${px.toFixed(1)}, ${py.toFixed(1)})`)
        }
    })
  }
  // The inside of the shape stays above the top level even where it is one cell thin, so the blur never
  // opens a ring inside it.
  const thin = new Float32Array(cols * rows)
  for (let i = 0; i < thin.length; i += 1) thin[i] = i % cols === 30 && Math.floor(i / cols) > 20 && Math.floor(i / cols) < 100 ? 1 : 0
  const thinField = rippleField(thin, cols, rows, levels, pitch)
  for (let i = 0; i < thin.length; i += 1)
    if (thin[i] >= 0.5 && thinField[i] <= levels / (levels + 1)) throw new Error('contour ripple: a one-cell-thin shape drops below the top level inside')
  // The tool: all three styles draw every ring, and the same seed gives the same picture.
  const ripple = (seed: number, parameters: Record<string, ParameterValue>, subject = 'sample:pendant') =>
    run(contour!, seed, { subject }, { 'contour.source': 'ripple', 'contour.levels': 18, ...parameters })
  for (const style of ['lines', 'bands', 'paper']) {
    const outputs = [0, 0.6].map((relief) => {
      const a = ripple(3, { 'contour.style': style, 'contour.relief': relief })
      assertOutput(contour!, a, `ripple ${style} ${relief}`)
      if (a.stats.missingImage !== 0 || a.stats.labels !== 0) throw new Error(`contour ripple ${style} ${relief}: missingImage ${a.stats.missingImage}, labels ${a.stats.labels}`)
      // At relief 0 every level is one closed ring around the pendant.
      if (relief === 0 ? a.stats.loops !== 18 : !(a.stats.loops >= 18)) throw new Error(`contour ripple ${style} ${relief}: traced ${a.stats.loops} loops for 18 levels`)
      if (ripple(3, { 'contour.style': style, 'contour.relief': relief }).svg !== a.svg) throw new Error(`contour ripple ${style} ${relief}: same seed gave a different SVG`)
      return a.svg
    })
    if (outputs[0] === outputs[1]) throw new Error(`contour ripple ${style}: relief 0.6 draws the same as relief 0`)
  }
  // Through the tool, at relief 0 the rings step out from the pendant by the pitch Spread asks for:
  // the reach runs from 1.6 cells a ring to 0.68 of the short side (200 cells on the 1600 × 2000
  // canvas), 8 px a cell. Measured on the top and bottom of the innermost rings (well inside the frame).
  for (const spread of [0.2, 0.6]) {
    const levels = 18
    const want = ((levels * 1.6 + ((spread - 0.05) / 0.95) * (200 * 0.68 - levels * 1.6)) / levels) * 8
    const svg = ripple(5, { 'contour.style': 'lines', 'contour.relief': 0, 'contour.spread': spread }).svg
    const group = svg.slice(svg.indexOf('<g clip-path="url(#ct-frame)">'), svg.indexOf('</g>', svg.indexOf('<g clip-path="url(#ct-frame)">')))
    const rings = [...group.matchAll(/<path d="([^"]+)"/g)].map(([, d]) => {
      const ys = [...d.matchAll(/(-?[\d.]+)[ ,](-?[\d.]+)/g)].map((m) => Number(m[2]))
      return { top: Math.min(...ys), bottom: Math.max(...ys) }
    })
    if (rings.length !== levels) throw new Error(`contour ripple: expected ${levels} ring paths, found ${rings.length}`)
    // Rings run outermost first; the last is the pendant's own outline.
    for (let k = levels - 1; k > levels - 4; k -= 1) {
      for (const side of ['top', 'bottom'] as const) {
        const gap = Math.abs(rings[k - 1][side] - rings[k][side])
        if (Math.abs(gap - want) > 0.25 * 8) throw new Error(`contour ripple spread ${spread}: rings ${k}→${k - 1} are ${gap.toFixed(1)} px apart at the ${side}, not ${want.toFixed(1)}`)
      }
    }
  }
  // Every Spread step moves the rings, at the most rings too.
  for (const levels of [18, 48]) {
    const spreads = [0.05, 0.15, 0.3, 0.5, 0.8, 1].map((spread) => ripple(7, { 'contour.levels': levels, 'contour.spread': spread }).svg)
    if (new Set(spreads).size !== spreads.length) throw new Error(`contour ripple: two Spread values draw the same rings at ${levels} levels`)
  }
  // Without a picture, ripple still draws no summit or elevation labels and never claims a contour interval.
  // The tool reports its caption line (the layer sets it); the summit mark is the contour's only paint-order stroke.
  const { contourTool: bareContour } = await import('../src/tools/contour')
  const lostRequest = buildToolRequest(bareContour, { seed: 1, inputs: { subject: 'upload:does-not-exist', caption: '池' }, parameters: { 'contour.source': 'ripple', 'contour.style': 'lines' } })
  const lost = bareContour.run(lostRequest)
  if (lost.stats.missingImage !== 1 || lost.stats.labels !== 0 || lost.caption !== `池 · 主体波纹 · ${lost.stats.levels} 圈 · No.0001` || lost.svg.includes('paint-order="stroke"'))
    throw new Error('contour ripple: a missing image should not draw a mountain map')
  console.log('contour ripple: even pitch at relief 0, rings stay outside, relief and every spread step move the rings, 3 styles deterministic')
}

// Slice Shift grid swap: the cells are a permutation at every slider stop, Shift 0 is the photo,
// the protected core never moves, Shift only adds pairs, and seed glides pass through the photo.
{
  const { computeGrid } = await import('../src/tools/photo-slice/engine')
  const { resolveSubject } = await import('../src/tools/mask')
  const { placeSubject } = await import('../src/tools/image-stretch/engine')
  const span = { x: 112, y: 140, w: 1376, h: 1720 }
  const stops = Array.from({ length: 21 }, (_, i) => i / 20)
  let layouts = 0
  for (const key of ['sample:table-lamp', 'sample:lantern']) {
    const subject = resolveSubject({ subject: key }, 'subject')
    if (!subject) throw new Error(`grid swap: ${key} did not resolve`)
    const placement = placeSubject(subject, span, 0.1)
    for (const slices of [4, 9, 18, 48]) {
      for (const seed of [1, 2, 7, 42]) {
        for (const protect of [0, 0.35, 0.9]) {
          const where = (shift: number) => `grid swap ${key} count ${slices} seed ${seed} protect ${protect} shift ${shift}`
          let previous: Set<number> | undefined
          const whole = computeGrid(subject, placement, span, { slices, shift: 1, protect, seed })
          for (const shift of stops) {
            const settings = { slices, shift, protect, seed }
            const grid = computeGrid(subject, placement, span, settings)
            layouts += 1
            if (JSON.stringify(grid) !== JSON.stringify(computeGrid(subject, placement, span, settings))) throw new Error(`${where(shift)}: same settings gave a different grid`)
            const seen = new Uint8Array(grid.cells.length)
            const moved = new Set<number>()
            for (const cell of grid.cells) {
              if (grid.cells[cell.partner].partner !== cell.index) throw new Error(`${where(shift)}: cell ${cell.index} is not paired both ways`)
              if (cell.progress !== 0 && cell.progress !== 1) throw new Error(`${where(shift)}: cell ${cell.index} is mid-swap at a slider stop`)
              if (cell.held && cell.progress !== 0) throw new Error(`${where(shift)}: protected cell ${cell.index} moved`)
              if (shift === 0 && cell.progress !== 0) throw new Error(`${where(shift)}: Shift 0 moved cell ${cell.index}`)
              const to = cell.progress === 1 ? cell.partner : cell.index
              if (seen[to]) throw new Error(`${where(shift)}: two cells land on ${to}`)
              seen[to] = 1
              if (to !== cell.index) moved.add(cell.index)
            }
            if (previous) for (const index of previous) if (!moved.has(index)) throw new Error(`${where(shift)}: cell ${index} swapped back as Shift rose`)
            if (previous) for (const index of moved) if (!previous.has(index) && grid.cells[index].partner !== whole.cells[index].partner) throw new Error(`${where(shift)}: cell ${index} changed partner`)
            previous = moved
          }
          if (protect === 0 && slices >= 9 && previous!.size === 0) throw new Error(`${where(1)}: nothing swapped`)
          // Protect only holds pairs back: every pair still swapping is one the unprotected grid has too.
          const open = computeGrid(subject, placement, span, { slices, shift: 1, protect: 0, seed })
          for (const cell of whole.cells) {
            if (cell.progress > 0 && open.cells[cell.index].partner !== cell.partner) throw new Error(`${where(1)}: Protect re-paired cell ${cell.index}`)
          }
        }
      }
      // Seed glide: the ends are the two seeds exactly, and the midpoint is the unswapped photo.
      const base = { slices, shift: 0.6, protect: 0.35, seed: 3 }
      const at = (amount: number) => JSON.stringify(computeGrid(subject, placement, span, { ...base, seedBlend: { to: 4, amount } }))
      if (at(0) !== JSON.stringify(computeGrid(subject, placement, span, base))) throw new Error(`grid swap ${key} count ${slices}: glide amount 0 is not seed 3`)
      if (at(1) !== JSON.stringify(computeGrid(subject, placement, span, { ...base, seed: 4 }))) throw new Error(`grid swap ${key} count ${slices}: glide amount 1 is not seed 4`)
      if (at(0.001) !== at(0)) throw new Error(`grid swap ${key} count ${slices}: glide jumps just after seed 3`)
      if (at(0.999) !== at(1)) throw new Error(`grid swap ${key} count ${slices}: glide jumps just before seed 4`)
      if (JSON.parse(at(0.5)).pairs !== 0) throw new Error(`grid swap ${key} count ${slices}: glide midpoint should be the unswapped photo`)
    }
  }
  if (photoSlice) {
    for (const ground of ['cutout', 'echo', 'photo']) {
      const still = run(photoSlice, 1, undefined, { 'slice.cut': 'grid', 'slice.ground': ground, 'slice.shift': 0 })
      if (still.stats.moved !== 0 || still.svg.includes('ps-c0')) throw new Error(`photo-slice grid/${ground}: Shift 0 should draw the photo unswapped`)
      const output = run(photoSlice, 1, undefined, { 'slice.cut': 'grid', 'slice.ground': ground })
      if (!(output.stats.moved > 0)) throw new Error(`photo-slice grid/${ground}: nothing swapped`)
      if (output.stats.moved % 2 !== 0) throw new Error(`photo-slice grid/${ground}: ${output.stats.moved} cells moved, swaps come in pairs`)
    }
  }
  // Seams: on the photo ground at a slider stop the swapped cells cover the frame, so the ground
  // colour shows nowhere; the same grid under two palettes rasterises to the same pixels.
  let seamPixels = 0
  if (photoSlice) {
    const { chromium } = await import('playwright')
    const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})
    try {
      const page = await browser.newPage()
      // Rasterises two SVGs at their own size and counts the pixels that differ by more than 8 in a channel.
      const differ = (one: string, two: string) =>
        page.evaluate(async (svgs: string[]) => {
          // No named helpers in here: tsx would wrap them in a __name call the page does not have.
          const data: Uint8ClampedArray[] = []
          for (const svg of svgs) {
            const img = new Image()
            img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
            await img.decode()
            const canvas = document.createElement('canvas')
            canvas.width = img.width
            canvas.height = img.height
            const g = canvas.getContext('2d')!
            g.drawImage(img, 0, 0)
            data.push(g.getImageData(0, 0, canvas.width, canvas.height).data)
          }
          const [a, b] = data
          let count = 0
          for (let i = 0; i < a.length; i += 4) if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) > 8) count += 1
          return { count, pixels: a.length / 4 }
        }, [one, two])
      // 0.325 and 0.625 sit between two stops, mid-glide: a gliding cell slides over the photo, never over a blank.
      for (const shift of [0.3, 0.325, 0.6, 0.625, 1]) {
        const params = (palette: string) => ({ 'slice.cut': 'grid', 'slice.count': 14, 'slice.shift': shift, 'slice.protect': 0.4, 'slice.ground': 'photo', 'palette.preset': palette })
        const result = await differ(
          run(photoSlice, 1, { subject: 'sample:lantern', caption: '-' }, params('night-brass')).svg,
          run(photoSlice, 1, { subject: 'sample:lantern', caption: '-' }, params('studio-white')).svg,
        )
        if (result.count > 0) throw new Error(`photo-slice grid/photo shift ${shift}: the ground colour shows through ${result.count} px`)
        seamPixels += result.pixels
      }
      // Permutation: at a slider stop the photo-ground output is the Shift 0 render with each
      // swapped cell's pixels moved to its partner's place, pixel for pixel.
      const { computeGrid } = await import('../src/tools/photo-slice/engine')
      const { resolveSubject } = await import('../src/tools/mask')
      for (const slices of [9, 14, 30]) {
        for (const shift of [0.6, 1]) {
          const params = (value: number) => ({ 'slice.cut': 'grid', 'slice.count': slices, 'slice.shift': value, 'slice.protect': 0, 'slice.ground': 'photo' })
          const inputs = { subject: 'sample:lantern', caption: '-' }
          const request = buildToolRequest(photoSlice, { seed: 1, inputs, parameters: params(shift) })
          const subject = resolveSubject(request.inputs, 'subject')!
          const { canvas } = request
          const scale = Math.max(canvas.width / subject.image.width, canvas.height / subject.image.height)
          const placement = { s: scale, x: (canvas.width - subject.image.width * scale) / 2, y: (canvas.height - subject.image.height * scale) / 2 }
          const grid = computeGrid(subject, placement, { x: 0, y: 0, w: canvas.width, h: canvas.height }, { slices, shift, protect: 0, seed: 1 })
          const moves = grid.cells.filter((cell) => cell.progress >= 1).map((cell) => [cell.x, cell.y, grid.cells[cell.partner].x, grid.cells[cell.partner].y])
          if (moves.length === 0) throw new Error(`photo-slice grid/photo count ${slices} shift ${shift}: nothing swapped`)
          const off = await page.evaluate(
            async ([still, swapped, moves, w, h]: [string, string, number[][], number, number]) => {
              const data: Uint8ClampedArray[] = []
              let width = 0
              for (const svg of [still, swapped]) {
                const img = new Image()
                img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
                await img.decode()
                const canvas = document.createElement('canvas')
                canvas.width = img.width
                canvas.height = img.height
                width = img.width
                const g = canvas.getContext('2d')!
                g.drawImage(img, 0, 0)
                data.push(g.getImageData(0, 0, canvas.width, canvas.height).data)
              }
              const [base, out] = data
              const expected = base.slice()
              for (const [sx, sy, dx, dy] of moves) {
                for (let y = 0; y < h; y += 1) expected.set(base.subarray(((sy + y) * width + sx) * 4, ((sy + y) * width + sx + w) * 4), ((dy + y) * width + dx) * 4)
              }
              let count = 0
              for (let i = 0; i < out.length; i += 4) if (Math.max(Math.abs(expected[i] - out[i]), Math.abs(expected[i + 1] - out[i + 1]), Math.abs(expected[i + 2] - out[i + 2])) > 8) count += 1
              return count
            },
            [run(photoSlice, 1, inputs, params(0)).svg, photoSlice.run(request).svg, moves, grid.cell.w, grid.cell.h] as [string, string, number[][], number, number],
          )
          if (off > 0) throw new Error(`photo-slice grid/photo count ${slices} shift ${shift}: ${off} px are not an exact permutation of the cells`)
        }
      }
    } finally {
      await browser.close()
    }
  }
  console.log(`photo-slice grid swap: ${layouts} layouts are permutations; glides pass through the photo; ${seamPixels} photo-ground px seam-free; rasters are exact cell permutations`)
}

// Gradient map: off is byte-identical to the unwrapped tool, on maps the art and never the layout text.
{
  const { gradientMapTables } = await import('../src/tools/gradient-map')
  const { withTypeLayout } = await import('../src/tools/layout/layer')
  const bare = [
    (await import('../src/tools/glyph-fill')).glyphFillTool,
    (await import('../src/tools/subject-mask')).subjectMaskTool,
    (await import('../src/tools/image-stretch')).imageStretchTool,
    (await import('../src/tools/photo-glyph')).photoGlyphTool,
    (await import('../src/tools/photo-slice')).photoSliceTool,
    (await import('../src/tools/contour')).contourTool,
    (await import('../src/tools/sign-wall')).signWallTool,
    (await import('../src/tools/region-pattern')).regionPatternTool,
    (await import('../src/tools/micrographics')).micrographicsTool,
  ].map(withTypeLayout).concat((await import('../src/tools/photo-print')).photoPrintTool)
  const mapped = tools.filter((tool) => tool.parameters.some((parameter) => parameter.id === GRADIENT_MAP_PARAMETER))
  if (bare.length !== mapped.length) throw new Error('gradient map: the bare tool list is out of step with src/tools/index.ts')
  for (const tool of mapped) {
    const plain = bare.find((item) => item.id === tool.id)
    if (!plain) throw new Error(`gradient map: no bare ${tool.id}`)
    for (const preset of [{ id: 'defaults', inputs: {}, parameters: {} }, ...plain.presets.slice(0, 1)]) {
      const off = run(tool, 3, preset.inputs, { ...preset.parameters, [GRADIENT_MAP_PARAMETER]: 0 })
      const before = run(plain, 3, preset.inputs, preset.parameters)
      if (off.svg !== before.svg) throw new Error(`gradient map: ${tool.id} (${preset.id}) at strength 0 differs from the tool without the layer`)
      if (Boolean(off.scene) !== Boolean(before.scene)) throw new Error(`gradient map: ${tool.id} (${preset.id}) at strength 0 changed its scene`)
      const on = run(tool, 3, preset.inputs, { ...preset.parameters, [GRADIENT_MAP_PARAMETER]: 1 })
      assertOutput(tool, on, `${preset.id} gradient map 1`)
      if ((on.svg.match(/filter="url\(#gradient-map-/g) ?? []).length !== 1) throw new Error(`gradient map: ${tool.id} (${preset.id}) at strength 1 should apply the map once`)
      if (on.scene) throw new Error(`gradient map: ${tool.id} (${preset.id}) at strength 1 should be SVG-only (no scene)`)
    }
  }

  // With the layout on, everything outside the art's nested <svg> (the text, rules, page) is unchanged.
  const glyph = tools.find((tool) => tool.id === 'glyph-fill')!
  const forest = glyph.presets.find((preset) => preset.id === 'layout-forest')!
  await glyph.prepareFor?.(forest.parameters ?? {}, readToolAsset)
  const outsideArt = (svg: string) => {
    const start = svg.indexOf('<svg x="')
    const last = svg.lastIndexOf('</svg>')
    const end = svg.lastIndexOf('</svg>', last - 1) + '</svg>'.length
    if (start < 0 || end <= start) throw new Error('gradient map: no nested art <svg> in the layout')
    return { art: svg.slice(start, end), page: svg.slice(0, start) + svg.slice(end) }
  }
  const layoutOff = outsideArt(run(glyph, 5, forest.inputs, { ...forest.parameters, [GRADIENT_MAP_PARAMETER]: 0 }).svg)
  const layoutOn = outsideArt(run(glyph, 5, forest.inputs, { ...forest.parameters, [GRADIENT_MAP_PARAMETER]: 1 }).svg)
  if (layoutOn.page !== layoutOff.page) throw new Error('gradient map: the layout text changed when the map was on')
  if (layoutOn.page.includes('gradient-map') || !layoutOn.art.includes('filter="url(#gradient-map-')) throw new Error('gradient map: the map should sit on the art only')

  // The darker of ink and background takes the shadows, the lighter the highlights, accent the middle:
  // a light palette runs ink → accent → background, a dark one keeps its ground as the darkest end.
  const hex = (value: string) => [1, 3, 5].map((i) => Number.parseInt(value.slice(i, i + 2), 16) / 255)
  const lum = (rgb: number[]) => 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
  let dark = 0
  for (const tool of tools) {
    for (const preset of tool.palettes) {
      const tables = gradientMapTables(preset.roles)
      const at = (t: number) => tables.map((table) => table[Math.round(t * (table.length - 1))])
      const near = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9)
      const ground = hex(preset.roles.background)
      const ink = hex(preset.roles.ink)
      const darkPalette = lum(ink) > lum(ground)
      if (darkPalette) dark += 1
      const [shadow, highlight] = darkPalette ? [ground, ink] : [ink, ground]
      const where = `gradient map: ${tool.id}/${preset.id} (${darkPalette ? 'dark' : 'light'})`
      if (!near(at(0), shadow)) throw new Error(`${where}: shadows should map to ${darkPalette ? 'the background' : 'ink'}`)
      if (!near(at(0.5), hex(preset.roles.accent))) throw new Error(`${where}: midtones should map to accent`)
      if (!near(at(1), highlight)) throw new Error(`${where}: highlights should map to ${darkPalette ? 'ink' : 'the background'}`)
    }
  }
  if (dark === 0) throw new Error('gradient map: no dark palette was checked')

  // The filter math, emulated in Node per the SVG spec: the colour matrix (clamped), the table
  // transfer, then the arithmetic mix. Background stays background, ink stays ink, the midpoint
  // grey is accent, and the mix weight is the strength.
  const { gradientMapFilter } = await import('../src/tools/gradient-map')
  const applyFilter = (filter: string, source: number[]) => {
    const numbers = (text: string) => text.trim().split(/\s+/).map(Number)
    const matrix = numbers(/<feColorMatrix[^>]*values="([^"]+)"/.exec(filter)![1])
    const tables = ['R', 'G', 'B'].map((c) => numbers(new RegExp(`<feFunc${c} type="table" tableValues="([^"]+)"`).exec(filter)![1]))
    const k = ['k1', 'k2', 'k3', 'k4'].map((name) => Number(new RegExp(`${name}="([^"]+)"`).exec(filter)![1]))
    const clamp = (v: number) => Math.min(1, Math.max(0, v))
    return [0, 1, 2].map((c) => {
      const row = matrix.slice(c * 5, c * 5 + 5)
      const value = clamp(row[0] * source[0] + row[1] * source[1] + row[2] * source[2] + row[3] + row[4])
      const table = tables[c]
      const at = value * (table.length - 1)
      const i = Math.min(table.length - 2, Math.floor(at))
      const mapped = table[i] + (at - i) * (table[i + 1] - table[i])
      return clamp(k[0] * mapped * source[c] + k[1] * mapped + k[2] * source[c] + k[3])
    })
  }
  const close = (a: number[], b: number[], what: string) => {
    if (a.some((v, i) => Math.abs(v - b[i]) > 1 / 255)) throw new Error(`gradient map filter: ${what} (got ${a.map((v) => Math.round(v * 255))}, want ${b.map((v) => Math.round(v * 255))})`)
  }
  for (const tool of tools) {
    for (const preset of tool.palettes) {
      const { background, ink, accent } = preset.roles
      const full = gradientMapFilter('t', preset.roles, 1, 10, 10)
      const where = `${tool.id}/${preset.id}`
      close(applyFilter(full, hex(background)), hex(background), `${where} background should stay background`)
      close(applyFilter(full, hex(ink)), hex(ink), `${where} ink should stay ink`)
      const mid = (lum(hex(background)) + lum(hex(ink))) / 2
      close(applyFilter(full, [mid, mid, mid]), hex(accent), `${where} the midpoint grey should map to accent`)
      const red = [1, 0, 0]
      for (const strength of [0.3, 0.7]) {
        const mixed = applyFilter(gradientMapFilter('t', preset.roles, strength, 10, 10), red)
        const mapped = applyFilter(full, red)
        close(mixed, mapped.map((v, c) => strength * v + (1 - strength) * red[c]), `${where} strength ${strength} should mix ${strength} of the map`)
      }
    }
  }

  // A '>' inside an attribute of the art's root tag (Photo Glyph puts the fill in aria-label) still
  // gives a well-formed mapped SVG.
  {
    const photo = tools.find((tool) => tool.id === 'photo-glyph')!
    const mapped = run(photo, 2, { fill: 'A>B' }, { [GRADIENT_MAP_PARAMETER]: 1 })
    const { chromium } = await import('playwright')
    const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {})
    try {
      const page = await browser.newPage()
      const error = await page.evaluate((svg) => {
        const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
        const fault = doc.querySelector('parsererror')
        if (fault) return fault.textContent
        return doc.documentElement.querySelector(':scope > g[filter]') ? '' : 'the map group is not a child of the root'
      }, mapped.svg)
      if (error) throw new Error(`gradient map: Photo Glyph with fill "A>B" at strength 1 is not a well-formed SVG: ${error}`)
    } finally {
      await browser.close()
    }
  }
  console.log(`gradient map: ${mapped.length} tools byte-identical at 0, mapped at 1; layout text untouched; tables run dark → accent → light; ${dark} dark palettes keep their ground`)
}
