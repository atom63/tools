import { photoPalettes } from '../image/palettes'
import { loadTypeFace, type TypeFace } from '../pieces/bend'
import { contrast } from '../pieces/draw'
import { PALETTE_PARAMETER } from '../request'
import { toolRng } from '../seed'
import { mix } from '../sign-wall/colours'
import type { ToolDefinition, ToolOutput, ToolRunRequest } from '../types'
import { KINDS, type PatternKind } from './kinds'
import { wordPath } from './word'

/*
 * A pattern over the whole page, with a word in it that is drawn by nothing but the pattern: inside the letters the
 * stripes turn, the colours change places or the layers slip.
 */

const KIND = 'pattern.kind'
const COUNT = 'pattern.count'
const FINE = 'pattern.fine'
const WEIGHT = 'pattern.weight'
const CHANGE = 'pattern.change'
const SHIFT = 'pattern.shift'

const FACE: TypeFace = 'heavy'

/** The palette's colours with none twice; two of a kind would run together where they meet. */
function colorsOf({ background, ink, accent, secondary }: ToolRunRequest['palette']): string[] {
  const colors = [background, ink]
  for (const color of [accent, secondary, mix(background, ink, 0.55)]) {
    if (color && colors.length < 4 && colors.every((own) => contrast(own, color) > (own === background ? 1.15 : 1.25))) colors.push(color)
  }
  return colors.length > 2 ? colors : [...colors, mix(background, ink, 0.4)]
}

function render(request: ToolRunRequest): ToolOutput {
  const { canvas: { width, height, content }, parameters, inputs, palette } = request
  const number = (id: string, fallback: number) => Number(parameters[id] ?? fallback)
  const kind = (Object.keys(KINDS) as PatternKind[]).find((own) => own === parameters[KIND]) ?? 'stripes'
  const colors = colorsOf(palette)
  const word = wordPath(inputs.word ?? '', FACE, content)
  const draw = KINDS[kind]({
    width, height, colors, word: word !== '',
    count: Math.max(1, Math.round(number(COUNT, 8))), fine: Math.round(number(FINE, 5)),
    weight: number(WEIGHT, 0.5), change: number(CHANGE, 0.5), shift: number(SHIFT, 0),
  }, toolRng(request.seed, request.seedBlend, (seed) => seed * 6151 + 29))
  const cut = word
    // A mask and not a clip: a clip cuts each piece by itself, and the pieces beneath show as a line round the letters.
    ? `<mask id="word" maskUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}"><path fill="#fff" d="${word}" /></mask><g mask="url(#word)"><rect width="${width}" height="${height}" fill="${colors[0]}" />${draw(true)}</g>`
    : ''
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Pattern Ground">
<defs><clipPath id="page"><rect width="${width}" height="${height}" /></clipPath></defs>
<rect width="100%" height="100%" fill="${palette.background}" />
<g clip-path="url(#page)"><rect width="${width}" height="${height}" fill="${colors[0]}" />${draw(false)}${cut}</g>
</svg>`
  // The first colour is a part of the pattern, so an element on a page keeps it, and its box is the whole canvas.
  return { svg, width, height, ink: { x: 0, y: 0, w: width, h: height }, stats: { colorCount: colors.length, svgBytes: svg.length } }
}

export const patternGroundTool: ToolDefinition = {
  id: 'pattern-ground',
  name: '图案底 Pattern Ground',
  description: '条纹、编带、色环、几何零件和地层五种满版图案，可以藏一个字：字里的条纹转向、颜色换掉，或者地层错位。',
  engineVersion: 'pattern-ground@1',
  canvas: { width: 1600, height: 2000 },
  prepareFor: (_, loadAsset, inputs = {}) => loadTypeFace(FACE, loadAsset, inputs.word ?? ''),
  inputs: [{ id: 'word', kind: 'text', label: '藏在图案里的字 Word', defaultValue: '', minLength: 0, maxLength: 12 }],
  parameters: [
    { id: KIND, kind: 'select', label: '图案 Pattern', options: Object.keys(KINDS), optionLabels: { stripes: '条纹 Stripes', braid: '编带 Braid', rings: '色环 Rings', parts: '几何零件 Parts', strata: '地层 Strata' }, defaultValue: 'stripes' },
    { id: COUNT, kind: 'range', label: '数量 Count', hint: '横着排几格；编带和地层是竖着有几条。', min: 2, max: 16, step: 1, defaultValue: 8 },
    { id: FINE, kind: 'range', label: '细度 Fine', hint: '每一格里有几条线、几圈环，或几股带子。', min: 1, max: 12, step: 1, defaultValue: 5 },
    { id: WEIGHT, kind: 'range', label: '粗细 Weight', min: 0.15, max: 0.85, step: 0.05, defaultValue: 0.5 },
    { id: CHANGE, kind: 'range', label: '变化 Change', hint: '0 是每一格都一样，1 是各有各的方向、大小和颜色。编带是越大越紧。', min: 0, max: 1, step: 0.05, defaultValue: 0.5 },
    { id: SHIFT, kind: 'range', label: '推移 Shift', hint: '整数的时候画面和 0 一样，所以动画从 0 走到整数就能无缝循环。', min: 0, max: 6, step: 0.01, defaultValue: 0 },
    { id: PALETTE_PARAMETER, kind: 'select', label: '配色 Palette', options: photoPalettes.map((preset) => preset.id), optionLabels: Object.fromEntries(photoPalettes.map((preset) => [preset.id, preset.label])), defaultValue: 'studio-white' },
  ],
  palettes: photoPalettes,
  presets: [
    { id: 'turn', label: '转 条纹转向', inputs: { word: '转' }, parameters: { [KIND]: 'stripes', [COUNT]: 4, [FINE]: 9, [CHANGE]: 0, [PALETTE_PARAMETER]: 'ref-cream-blue' } },
    { id: 'patchwork', label: '条纹拼布', inputs: { word: '' }, parameters: { [KIND]: 'stripes', [COUNT]: 6, [FINE]: 5, [CHANGE]: 1, [PALETTE_PARAMETER]: 'ref-white-red' } },
    { id: 'braid', label: '编带', inputs: { word: '' }, parameters: { [KIND]: 'braid', [COUNT]: 6, [FINE]: 3, [WEIGHT]: 0.6, [CHANGE]: 1, [PALETTE_PARAMETER]: 'ref-green-yellow' } },
    { id: 'targets', label: 'OK 色环', inputs: { word: 'OK' }, parameters: { [KIND]: 'rings', [COUNT]: 4, [FINE]: 4, [CHANGE]: 0.6, [PALETTE_PARAMETER]: 'ref-white-violet-pink' } },
    { id: 'parts', label: '几何零件', inputs: { word: '' }, parameters: { [KIND]: 'parts', [COUNT]: 6, [FINE]: 4, [CHANGE]: 0.8, [PALETTE_PARAMETER]: 'signal-blue' } },
    { id: 'strata', label: '山 地层错位', inputs: { word: '山' }, parameters: { [KIND]: 'strata', [COUNT]: 11, [FINE]: 5, [CHANGE]: 0.8, [PALETTE_PARAMETER]: 'paper-moss' } },
  ],
  ratios: ['4:5', '3:4', '1:1', '9:16', '16:9'],
  loopDefault: { parameterId: SHIFT, to: 1, ease: 'linear', keys: [[0, 0], [1, 1]] },
  run: render,
  summarize: (stats) => [{ label: 'colours', value: String(stats.colorCount ?? 0) }],
}
