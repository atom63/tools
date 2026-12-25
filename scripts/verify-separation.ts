import assert from 'node:assert/strict'
import {
  halftone,
  overprint,
  plateOffsets,
  separate,
  unmix,
  type Plate,
  type PlateRole,
  type Raster,
  type SeparationPalette,
} from '../src/separation/separate'
import { DEFAULT_SEPARATION, inkColour, paperColour, type SeparationSettings } from '../src/separation/settings'

/*
 * Spot-colour separation, on synthetic buffers. Run with `npm run verify:separation`;
 * throws on the first failure.
 */

async function check(name: string, body: () => void | Promise<void>) {
  await body()
  console.log(`ok ${name}`)
}

type Pixel = [number, number, number, number?] | string

function rgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.replace(/^#/, ''), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function hex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('').toUpperCase()}`
}

function mix(a: string, b: string, k: number): string {
  const [x, y] = [rgb(a), rgb(b)]
  return hex([0, 1, 2].map((i) => Math.round(x[i] + (y[i] - x[i]) * k)) as [number, number, number])
}

function raster(width: number, height: number, pixels: Pixel[]): Raster {
  const data = new Uint8ClampedArray(width * height * 4)
  pixels.forEach((p, i) => {
    const [r, g, b, a = 255] = typeof p === 'string' ? [...rgb(p), 255] : p
    data.set([r, g, b, a], i * 4)
  })
  return { width, height, data }
}

function row(...pixels: Pixel[]): Raster {
  return raster(pixels.length, 1, pixels)
}

function cov(plates: Plate[], role: PlateRole, length: number): number[] {
  const plate = plates.find((p) => p.role === role)
  return plate ? [...plate.coverage] : new Array<number>(length).fill(0)
}

function near(actual: number, expected: number, tolerance: number, label: string) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} not within ${tolerance} of ${expected}`)
}

const P: SeparationPalette = { background: '#F7F6F2', ink: '#16181B', accent: '#E0482B', secondary: '#9AA0A6' }
const bg = P.background

await check('paper is empty', () => {
  assert.deepEqual(unmix(raster(4, 4, new Array<Pixel>(16).fill(bg)), P), [])
})

await check('solid roles', () => {
  const plates = unmix(row(P.ink, P.accent, P.secondary!), P)
  assert.deepEqual(plates.map((p) => p.role), ['ink', 'accent', 'secondary'])
  assert.deepEqual(cov(plates, 'ink', 3), [255, 0, 0])
  assert.deepEqual(cov(plates, 'accent', 3), [0, 255, 0])
  assert.deepEqual(cov(plates, 'secondary', 3), [0, 0, 255])
})

await check('tone along the line', () => {
  const plates = unmix(row(P.ink, mix(bg, P.ink, 0.5)), P)
  assert.deepEqual(plates.map((p) => p.role), ['ink'])
  const [a, b] = cov(plates, 'ink', 2)
  assert.equal(a, 255)
  assert.ok(b === 127 || b === 128, `tone ${b}`)
})

await check('transparent is paper', () => {
  const plates = unmix(row([22, 24, 27, 0], [22, 24, 27, 128], P.ink), P)
  const [a, b, c] = cov(plates, 'ink', 3)
  assert.equal(a, 0)
  near(b, 127, 1, 'half alpha')
  assert.equal(c, 255)
})

await check('secondary edge stays on secondary', () => {
  const plates = unmix(row(P.secondary!, mix(bg, P.secondary!, 0.5), bg), P)
  const [a, b, c] = cov(plates, 'secondary', 3)
  assert.equal(a, 255)
  near(b, 127, 1, 'edge')
  assert.equal(c, 0)
  assert.ok(!plates.some((p) => p.role === 'ink'), 'ink plate leaked')
})

await check('ink edge stays on ink', () => {
  const plates = unmix(row(P.ink, mix(bg, P.ink, 0.25), bg), P)
  const [a, b, c] = cov(plates, 'ink', 3)
  assert.equal(a, 255)
  near(b, 64, 1, 'edge')
  assert.equal(c, 0)
  assert.ok(!plates.some((p) => p.role === 'secondary'), 'secondary plate leaked')
})

await check('ink/accent boundary goes to one plate', () => {
  const plates = unmix(row(P.ink, mix(P.ink, P.accent, 0.5), P.accent), P)
  const onInk = cov(plates, 'ink', 3)[1] > 0
  const onAccent = cov(plates, 'accent', 3)[1] > 0
  assert.ok(onInk !== onAccent, `boundary on ink ${onInk}, accent ${onAccent}`)
  assert.ok(!plates.some((p) => p.role === 'secondary'), 'secondary plate')
})

const T: SeparationPalette = { ...P, secondary: mix(bg, P.ink, 0.5) }
const X = mix(bg, P.ink, 0.25)

await check('tie goes to the neighbouring solid role', () => {
  let plates = unmix(row(T.secondary!, X, bg, bg, bg, bg, P.ink), T)
  near(cov(plates, 'secondary', 7)[1], 128, 1, 'secondary')
  assert.equal(cov(plates, 'ink', 7)[1], 0)
  plates = unmix(row(P.ink, X, bg, bg, bg, bg, T.secondary!), T)
  near(cov(plates, 'ink', 7)[1], 64, 1, 'ink')
  assert.equal(cov(plates, 'secondary', 7)[1], 0)
})

await check('where two overprinted inks meet, both plates print', () => {
  for (const over of ['multiply', 'screen'] as const) {
    const both = hex([0, 1, 2].map((ch) => {
      const [a, b] = [rgb(P.accent)[ch], rgb(P.secondary!)[ch]]
      return Math.round(over === 'multiply' ? (a * b) / 255 : 255 - ((255 - a) * (255 - b)) / 255)
    }) as [number, number, number])
    const plates = unmix(row(P.accent, both, P.secondary!, bg), P, over)
    assert.deepEqual([cov(plates, 'ink', 4), cov(plates, 'accent', 4), cov(plates, 'secondary', 4)], [[0, 0, 0, 0], [255, 255, 0, 0], [0, 255, 255, 0]], over)
  }
})

await check('overprinted ink goes on its own plates on a coloured ground', () => {
  const grounds: [SeparationPalette, 'multiply' | 'screen'][] = [
    [{ background: '#D9C9A3', ink: '#1F2A24', accent: '#D9572B', secondary: '#3F7F5F' }, 'multiply'],
    [{ background: '#26221C', ink: '#EFE6D2', accent: '#C98B2B', secondary: '#4F78B8' }, 'screen'],
  ]
  for (const [palette, over] of grounds) {
    const blend = (...colours: string[]) => hex([0, 1, 2].map((ch) => Math.round(colours.map((c) => rgb(c)[ch]).reduce((a, b) => (over === 'multiply' ? (a * b) / 255 : 255 - ((255 - a) * (255 - b)) / 255)))) as [number, number, number])
    const { background, accent } = palette
    const secondary = palette.secondary!
    const plates = unmix(row(blend(background, accent), blend(background, secondary), blend(background, accent, secondary), mix(background, blend(background, secondary), 0.5), background), palette, over)
    assert.deepEqual([cov(plates, 'ink', 5), cov(plates, 'accent', 5)], [[0, 0, 0, 0, 0], [255, 0, 255, 0, 0]], over)
    const tints = cov(plates, 'secondary', 5)
    near(tints[3], 128, 3, `${over} half tint`)
    assert.deepEqual([tints[0], tints[1], tints[2], tints[4]], [0, 255, 255, 0], over)
  }
})

await check('no neighbour: the longer line wins', () => {
  const plates = unmix(row(P.ink, bg, bg, bg, X, bg, bg, bg, T.secondary!), T)
  near(cov(plates, 'ink', 9)[4], 64, 1, 'ink')
  assert.equal(cov(plates, 'secondary', 9)[4], 0)
})

await check('duplicate and missing roles', () => {
  assert.deepEqual(unmix(row(P.ink, P.secondary!), { ...P, accent: P.ink }).map((p) => p.role), ['ink', 'secondary'])
  const noSecondary: SeparationPalette = { background: P.background, ink: P.ink, accent: P.accent }
  assert.deepEqual(unmix(row(P.ink, P.secondary!), noSecondary).map((p) => p.role), ['ink'])
  assert.ok(!unmix(row(P.ink, P.accent, P.secondary!), { ...P, accent: bg }).some((p) => p.role === 'accent'))
})

await check('faint role is unused', () => {
  assert.deepEqual(unmix(row(P.ink, mix(bg, P.accent, 0.3)), P).map((p) => p.role), ['ink'])
})

await check('dark palette', () => {
  const night: SeparationPalette = { background: '#15181C', ink: '#E9E1CF', accent: '#D6A63E', secondary: '#5F6B73' }
  assert.deepEqual(cov(unmix(row('#E9E1CF', '#15181C'), night), 'ink', 2), [255, 0])
})

// --- Task 2: halftone, overprint, settings ---

function mean(values: Uint8ClampedArray): number {
  let sum = 0
  for (const v of values) sum += v
  return sum / values.length / 255
}

function pixel(r: Raster, x: number, y = 0): number[] {
  const i = (y * r.width + x) * 4
  return [...r.data.slice(i, i + 3)]
}

await check('halftone solid', () => {
  assert.ok(halftone(new Uint8ClampedArray(256).fill(255), 16, 16, 45, 8).every((v) => v === 255))
  assert.ok(halftone(new Uint8ClampedArray(256), 16, 16, 45, 8).every((v) => v === 0))
  const ramp = Uint8ClampedArray.from({ length: 256 }, (_, i) => i)
  assert.ok(halftone(ramp, 16, 16, 45, 8).every((v) => v === 0 || v === 255))
})

await check('halftone mean', () => {
  const flat = (c: number) => new Uint8ClampedArray(64 * 64).fill(c)
  near(mean(halftone(flat(128), 64, 64, 0, 8)), 0.5, 0.03, '128 at 0°')
  near(mean(halftone(flat(51), 64, 64, 0, 8)), 0.2, 0.03, '51 at 0°')
  near(mean(halftone(flat(128), 64, 64, 45, 8)), 0.5, 0.04, '128 at 45°')
  near(mean(halftone(flat(51), 64, 64, 45, 8)), 0.2, 0.04, '51 at 45°')
})

await check('halftone centre', () => {
  const dots = halftone(new Uint8ClampedArray(64).fill(64), 8, 8, 0, 8)
  assert.equal(dots[3 * 8 + 3], 255)
  assert.equal(dots[0], 0)
})

const solidPlate = (role: PlateRole, values: number[]): Plate => ({ role, coverage: Uint8ClampedArray.from(values) })

await check('overprint solid', () => {
  const out = overprint([solidPlate('ink', [255, 0])], 2, 1, ['#0078BF'], '#F2EEE3')
  assert.deepEqual(pixel(out, 0), [0, 120, 191])
  assert.deepEqual(pixel(out, 1), [242, 238, 227])
  assert.equal(out.data[3], 255)
})

await check('overprint two inks', () => {
  const out = overprint([solidPlate('ink', [255]), solidPlate('accent', [255])], 1, 1, ['#0078BF', '#FF48B0'], '#FFFFFF')
  assert.deepEqual(pixel(out, 0), [0, 34, 132])
})

await check('dark paper', () => {
  const out = overprint([solidPlate('ink', [255, 0])], 2, 1, ['#FFE800'], '#000000')
  assert.deepEqual(pixel(out, 0), [255, 232, 0])
  assert.deepEqual(pixel(out, 1), [0, 0, 0])
  const night = overprint([solidPlate('ink', [128])], 1, 1, ['#E9E1CF'], '#15181C')
  const [paper, ink] = [rgb('#15181C'), rgb('#E9E1CF')]
  pixel(night, 0).forEach((v, ch) => {
    assert.ok(Number.isFinite(v) && v >= paper[ch] && v <= ink[ch], `channel ${ch}: ${v}`)
  })
})

await check('misregistration does not wrap', () => {
  const plate = solidPlate('ink', [0, 0, 0, 0, 0, 0, 0, 255])
  const paper = rgb('#F2EEE3')
  const shifted = overprint([plate], 8, 1, ['#0078BF'], '#F2EEE3', { offsets: [[2, 0]] })
  assert.deepEqual(pixel(shifted, 0), paper)
  assert.deepEqual(pixel(shifted, 1), paper)
  const still = overprint([plate], 8, 1, ['#0078BF'], '#F2EEE3', { offsets: [[0, 0]] })
  assert.deepEqual(pixel(still, 7), [0, 120, 191])
})

await check('offsets', () => {
  const offsets = plateOffsets(['ink', 'accent', 'secondary'], 3, 7)
  assert.deepEqual(offsets[0], [0, 0])
  for (const [dx, dy] of offsets.slice(1)) {
    const length = Math.hypot(dx, dy)
    assert.ok(length >= 2 && length <= 4.25, `length ${length}`)
  }
  assert.deepEqual(plateOffsets(['ink', 'accent', 'secondary'], 3, 7), offsets)
  assert.notDeepEqual(plateOffsets(['ink', 'accent', 'secondary'], 3, 8), offsets)
  assert.deepEqual(plateOffsets(['ink', 'accent', 'secondary'], 0, 7), [[0, 0], [0, 0], [0, 0]])
})

/** An ink square, an accent ramp and a secondary edge on paper. */
function picture(size = 40): Raster {
  const pixels: Pixel[] = []
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (x >= 4 && x < 16 && y >= 4 && y < 16) pixels.push(P.ink)
      else if (y >= 22 && y < 30) pixels.push(mix(bg, P.accent, x / (size - 1)))
      else if (x >= 24 && y < 18) pixels.push(x === 24 ? mix(bg, P.secondary!, 0.5) : P.secondary!)
      else pixels.push(bg)
    }
  }
  return raster(size, size, pixels)
}

const settings = (over: Partial<SeparationSettings> = {}): SeparationSettings => ({ ...DEFAULT_SEPARATION, ...over })
const options = (over: Partial<SeparationSettings> = {}, seed = 3) => ({ palette: P, settings: settings(over), seed, scale: 1 })

await check('plates are clean', () => {
  const rough = separate(picture(), options({ misregistration: 6, grain: 0.8 }))
  const clean = separate(picture(), options({ misregistration: 0, grain: 0 }))
  assert.deepEqual(rough.plates.map((p) => p.role), ['ink', 'accent', 'secondary'])
  rough.plates.forEach((plate, i) => assert.deepEqual(plate.raster.data, clean.plates[i].raster.data))
  assert.notDeepEqual(rough.preview.data, clean.preview.data)
})

await check('preview matches plates', () => {
  const s = settings({ misregistration: 0, grain: 0, halftone: { cell: 4 }, inks: { ink: 'blue', accent: 'fluorescent-pink', secondary: 'yellow' } })
  const { plates, preview } = separate(picture(), { palette: P, settings: s, seed: 3, scale: 1 })
  const readBack: Plate[] = plates.map(({ role, raster: r }) => ({
    role,
    coverage: Uint8ClampedArray.from({ length: r.width * r.height }, (_, i) => 255 - r.data[i * 4]),
  }))
  const inks = plates.map((p) => inkColour(s.inks[p.role], p.role, P))
  assert.deepEqual(preview.data, overprint(readBack, 40, 40, inks, paperColour(s.paper, P)).data)
})

await check('grain is seeded', () => {
  const a = separate(picture(), options({ grain: 0.6 }, 3))
  const b = separate(picture(), options({ grain: 0.6 }, 3))
  assert.deepEqual(a.preview.data, b.preview.data)
  const c = separate(picture(), options({ grain: 0.6 }, 4))
  assert.notDeepEqual(c.preview.data, a.preview.data)
  c.plates.forEach((plate, i) => assert.deepEqual(plate.raster.data, a.plates[i].raster.data))
  const flat = separate(picture(), options({ grain: 0, misregistration: 0 }))
  const grained = separate(picture(), options({ grain: 0.6, misregistration: 0 }))
  for (let y = 4; y < 16; y++) {
    for (let x = 4; x < 16; x++) {
      pixel(grained.preview, x, y).forEach((v, ch) => assert.ok(v >= pixel(flat.preview, x, y)[ch], `(${x},${y}) darker`))
    }
  }
})

await check('inks and paper', () => {
  assert.equal(inkColour('palette', 'accent', P), P.accent)
  assert.equal(inkColour('fluorescent-pink', 'accent', P), '#FF48B0')
  assert.equal(paperColour('palette', P), P.background)
  assert.equal(paperColour('#FFFFFF', P), '#FFFFFF')
})

await check('large raster', () => {
  const size = 6400
  const data = new Uint8ClampedArray(size * size * 4)
  const [ir, ig, ib] = rgb(P.ink)
  const [br, bgG, bb] = rgb(bg)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      const k = ((x >> 6) + (y >> 6)) % 3 === 0 ? 1 : x / size
      data[i] = br + (ir - br) * k
      data[i + 1] = bgG + (ig - bgG) * k
      data[i + 2] = bb + (ib - bb) * k
      data[i + 3] = 255
    }
  }
  const start = performance.now()
  separate({ width: size, height: size, data }, { ...options({ halftone: { cell: 8 } }), scale: 4 })
  console.log(`   6400² with halftone: ${Math.round(performance.now() - start)} ms`)
})

// --- Task 3: the photo pre-map ---

const { findTool } = await import('../src/tools')
const { buildToolRequest } = await import('../src/tools/request')
const { loadAllSampleImages } = await import('../src/tools/image/store')
const { readToolAsset } = await import('./toolAssets')
await loadAllSampleImages(readToolAsset)

async function toolSvg(id: string, presetId: string | undefined, parameters: Record<string, number | string | boolean>, premap: boolean) {
  const tool = findTool(id)!
  await tool.prepare?.(readToolAsset)
  const preset = presetId ? tool.presets.find((p) => p.id === presetId)! : undefined
  const request = buildToolRequest(tool, { seed: 1, inputs: preset?.inputs, parameters: { ...preset?.parameters, ...parameters }, ...(premap ? { premap } : {}) })
  return { request, svg: tool.run(request).svg }
}

await check('premap maps photos', async () => {
  const mapped = await toolSvg('subject-mask', 'map-chair', { 'post.gradientMap': 0 }, true)
  assert.ok(mapped.svg.includes('<filter id="gradient-map-'), 'no gradient map filter')
  assert.ok(mapped.svg.includes('k2="1"'), 'not at strength 1')
  const plain = await toolSvg('subject-mask', 'map-chair', { 'post.gradientMap': 0 }, false)
  assert.equal('premap' in plain.request, false)
  assert.ok(!plain.svg.includes('<filter id="gradient-map-'))
})

await check('premap overrides strength', async () => {
  assert.ok((await toolSvg('subject-mask', 'map-chair', { 'post.gradientMap': 0.4 }, true)).svg.includes('k2="1"'))
})

await check('premap leaves line work', async () => {
  assert.equal((await toolSvg('contour', undefined, {}, true)).svg, (await toolSvg('contour', undefined, {}, false)).svg)
})

await check('tints of inks with a zero channel', () => {
  // 10% coverage is a pale tint near the paper, for every ink, including ones with a zero channel.
  for (const ink of ['#0078BF', '#000000', '#FFE800']) {
    const out = overprint([solidPlate('ink', [26])], 1, 1, [ink], '#F2EEE3')
    const [paper, colour] = [rgb('#F2EEE3'), rgb(ink)]
    pixel(out, 0).forEach((v, ch) => near(v, paper[ch] + (colour[ch] - paper[ch]) * (26 / 255), 2, `${ink} channel ${ch}`))
  }
})

await check('offsets keyed by role', () => {
  // A plate keeps its offset whichever other plates the frame uses: the loop reads as one print.
  assert.deepEqual(plateOffsets(['ink', 'accent'], 3, 7)[1], plateOffsets(['accent'], 3, 7)[0])
  assert.deepEqual(plateOffsets(['accent', 'secondary'], 3, 7)[1], plateOffsets(['ink', 'accent', 'secondary'], 3, 7)[2])
  assert.notDeepEqual(plateOffsets(['accent'], 3, 7)[0], [0, 0])
})
