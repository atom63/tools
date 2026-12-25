import { computeGrid } from '../../src/tools/photo-slice/engine'
import type { ResolvedSubject } from '../../src/tools/mask'
import { assert, fc, holds, type Property } from './harness'

/** A synthetic subject: an ellipse of ink in a small mask (computeGrid reads only the mask and the scale). */
const subject = fc
  .record({
    w: fc.integer({ min: 8, max: 48 }),
    h: fc.integer({ min: 8, max: 48 }),
    cx: fc.double({ min: 0.2, max: 0.8, noNaN: true }),
    cy: fc.double({ min: 0.2, max: 0.8, noNaN: true }),
    rx: fc.double({ min: 0.1, max: 0.5, noNaN: true }),
    ry: fc.double({ min: 0.1, max: 0.5, noNaN: true }),
    scale: fc.double({ min: 1, max: 8, noNaN: true }),
  })
  .map(({ w, h, cx, cy, rx, ry, scale }) => {
    const alpha = new Float32Array(w * h)
    let x0 = w
    let y0 = h
    let x1 = -1
    let y1 = -1
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const inside = ((x + 0.5) / w - cx) ** 2 / rx ** 2 + ((y + 0.5) / h - cy) ** 2 / ry ** 2 <= 1
        if (!inside) continue
        alpha[y * w + x] = 1
        x0 = Math.min(x0, x)
        y0 = Math.min(y0, y)
        x1 = Math.max(x1, x)
        y1 = Math.max(y1, y)
      }
    }
    const bbox = x1 < 0 ? { x: 0, y: 0, w, h } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
    return {
      mask: { width: w, height: h, alpha, bbox },
      scale,
    } as unknown as ResolvedSubject
  })

const scene = fc.record({
  subject,
  span: fc.record({
    x: fc.integer({ min: 0, max: 200 }),
    y: fc.integer({ min: 0, max: 200 }),
    w: fc.integer({ min: 60, max: 1800 }),
    h: fc.integer({ min: 60, max: 2200 }),
  }),
  place: fc.record({
    fx: fc.double({ min: 0, max: 1, noNaN: true }),
    fy: fc.double({ min: 0, max: 1, noNaN: true }),
    fs: fc.double({ min: 0.3, max: 1.5, noNaN: true }),
  }),
  slices: fc.integer({ min: 3, max: 48 }),
  protect: fc.double({ min: 0, max: 0.95, noNaN: true }),
  seed: fc.integer({ min: 1, max: 1_000_000 }),
})

type Scene = typeof scene extends fc.Arbitrary<infer T> ? T : never

function placed(s: Scene) {
  const { subject: sub, span, place } = s
  // The subject's mask spans about the span at scale 1; fs scales it, fx/fy slide it across.
  const s0 = (Math.min(span.w, span.h) / Math.max(sub.mask.width * sub.scale, sub.mask.height * sub.scale)) * place.fs
  return {
    x: span.x + place.fx * span.w * 0.5,
    y: span.y + place.fy * span.h * 0.5,
    s: s0,
  }
}

export const properties: Property[] = [
  {
    name: 'photo-slice grid: cells are whole-pixel squares that tile inside the span',
    fix: 'fix(photo-slice): remove grid swap seams',
    check: () =>
      holds(scene, 300, (s) => {
        const grid = computeGrid(s.subject, placed(s), s.span, {
          slices: s.slices,
          shift: 0.5,
          protect: s.protect,
          seed: s.seed,
        })
        const { w, h } = grid.cell
        assert(Number.isInteger(w) && w === h && w >= 1, `cell ${w}×${h} is not a whole-pixel square`)
        assert(grid.cells.length === grid.cols * grid.rows, 'cell count')
        for (const cell of grid.cells) {
          assert(Number.isInteger(cell.x) && Number.isInteger(cell.y), `cell ${cell.index} at ${cell.x},${cell.y} is off the pixel grid`)
          assert(cell.x === grid.cells[cell.row * grid.cols].x + cell.col * w && cell.y === grid.cells[cell.col].y + cell.row * h, `cell ${cell.index} leaves a gap or overlaps`)
        }
        if (s.span.w >= grid.cols && s.span.h >= w) {
          const first = grid.cells[0]
          const last = grid.cells[grid.cells.length - 1]
          assert(first.x >= s.span.x && first.y >= s.span.y && last.x + w <= s.span.x + s.span.w && last.y + h <= s.span.y + s.span.h, 'the grid spills out of the span')
        }
      }),
  },
  {
    name: 'photo-slice grid: at every slider stop the cells are an exact permutation, held cells stay, Protect never re-pairs',
    // A companion: it holds before the fix too, and generalises the checks the fix added to verify-tools.
    fix: 'fix(photo-slice): remove grid swap seams and tighten its tests (companion)',
    check: () =>
      holds(fc.tuple(scene, fc.integer({ min: 0, max: 20 })), 300, ([s, stop]) => {
        const p = placed(s)
        const settings = {
          slices: s.slices,
          shift: stop / 20,
          protect: s.protect,
          seed: s.seed,
        }
        const grid = computeGrid(s.subject, p, s.span, settings)
        const open = computeGrid(s.subject, p, s.span, {
          ...settings,
          protect: 0,
        })
        const landed = new Uint8Array(grid.cells.length)
        for (const cell of grid.cells) {
          assert(grid.cells[cell.partner].partner === cell.index, `cell ${cell.index} is not paired both ways`)
          assert(cell.progress === 0 || cell.progress === 1, `cell ${cell.index} is mid-swap (${cell.progress}) at stop ${stop}`)
          if (cell.held) assert(cell.progress === 0, `protected cell ${cell.index} moved`)
          if (cell.progress > 0) assert(open.cells[cell.index].partner === cell.partner, `Protect re-paired cell ${cell.index}`)
          const to = cell.progress === 1 ? cell.partner : cell.index
          assert(!landed[to], `two cells land on ${to}`)
          landed[to] = 1
        }
      }),
  },
  {
    name: 'photo-slice grid: raising Shift only adds swaps, with the same partners',
    fix: 'fix(photo-slice): remove grid swap seams and tighten its tests (companion)',
    check: () =>
      holds(fc.tuple(scene, fc.integer({ min: 0, max: 20 }), fc.integer({ min: 0, max: 20 })), 200, ([s, a, b]) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a]
        const p = placed(s)
        const at = (stop: number) =>
          computeGrid(s.subject, p, s.span, {
            slices: s.slices,
            shift: stop / 20,
            protect: s.protect,
            seed: s.seed,
          })
        const low = at(lo)
        const high = at(hi)
        for (const cell of low.cells) {
          if (cell.progress === 1)
            assert(high.cells[cell.index].progress === 1 && high.cells[cell.index].partner === cell.partner, `cell ${cell.index} swapped back or changed partner from stop ${lo} to ${hi}`)
        }
      }),
  },
]

const rects = (svg: string, pattern: RegExp) => Array.from(svg.matchAll(pattern), (m) => m.slice(1, 5).map(Number))

properties.push({
  name: 'photo-slice render: grid clips sit on their exact cells, homes are blanked exactly, and never on the photo ground',
  fix: 'fix(photo-slice): clip grid cells at their exact bounds; keep the photo under gliding grid cells',
  check: async () => {
    const { prepareTools, tool, option, stop, sampleKey, toolSeed } = await import('./harness-tools')
    const { buildToolRequest } = await import('../../src/tools/request')
    await prepareTools()
    const slice = tool('photo-slice')
    const request = fc.record({
      seed: toolSeed,
      subject: sampleKey,
      ground: option(slice, 'slice.ground'),
      count: stop(slice, 'slice.count'),
      // Any Shift, not only slider stops: a keyed Shift glides cells mid-swap.
      shift: fc.oneof(
        stop(slice, 'slice.shift'),
        fc.tuple(fc.integer({ min: 0, max: 19 }), fc.double({ min: 0.25, max: 0.75, noNaN: true })).map(([step, t]) => (step + t) / 20),
      ),
      protect: stop(slice, 'slice.protect'),
    })
    holds(request, 40, (r) => {
      const req = buildToolRequest(slice, {
        seed: r.seed,
        inputs: { subject: r.subject },
        parameters: {
          'slice.cut': 'grid',
          'slice.ground': r.ground,
          'slice.count': r.count,
          'slice.shift': r.shift,
          'slice.protect': r.protect,
        },
      })
      const svg = slice.run(req).svg
      const clips = rects(svg, /<clipPath id="ps-c\d+"><rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.-]+)" height="([\d.-]+)" \/>/g)
      for (const [x, y, w, h] of clips) assert([x, y, w, h].every(Number.isInteger) && w === h, `clip ${x},${y} ${w}×${h} is not a whole-pixel cell`)
      const blanks = /<g fill="[^"]+">((?:<rect x="[\d.-]+" y="[\d.-]+" width="[\d.-]+" height="[\d.-]+" \/>)+)<\/g>/.exec(svg)
      if (r.ground === 'photo') assert(!blanks, "the photo ground blanked a moving cell's home")
      else if (clips.length) {
        assert(blanks, 'a moving cell left its home unblanked')
        const homes = rects(blanks[1], /<rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.-]+)" height="([\d.-]+)" \/>/g)
        assert(JSON.stringify(homes) === JSON.stringify(clips), 'a blank does not match its cell exactly')
      }
    })
  },
})

properties.push({
  name: 'photo-slice render: strips and rings that did not move apart are one, and each runs on under the next',
  fix: 'hairlines of the ground between the strips of a page shown small, down to a photo with Shift at 0',
  check: async () => {
    const { prepareTools, tool, option, stop, sampleKey, toolSeed } = await import('./harness-tools')
    const { buildToolRequest } = await import('../../src/tools/request')
    await prepareTools()
    const slice = tool('photo-slice')
    const request = fc.record({ seed: toolSeed, subject: sampleKey, cut: fc.constantFrom('rows', 'cols'), ground: option(slice, 'slice.ground'), count: stop(slice, 'slice.count'), shift: stop(slice, 'slice.shift'), protect: stop(slice, 'slice.protect') })
    holds(request, 40, (r) => {
      const { svg } = slice.run(buildToolRequest(slice, { seed: r.seed, inputs: { subject: r.subject }, parameters: { 'slice.cut': r.cut, 'slice.ground': r.ground, 'slice.count': r.count, 'slice.shift': r.shift, 'slice.protect': r.protect } }))
      const strips = rects(svg, /<clipPath id="ps-c\d+"><rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.-]+)" height="([\d.-]+)" \/>/g).map(([x, y, w, h]) => (r.cut === 'rows' ? [y, y + h] : [x, x + w]))
      if (r.shift === 0) assert(strips.length === 1, `${strips.length} strips where nothing moved`)
      const least = r.ground === 'echo' ? 0.5 : 3.9
      strips.slice(1).forEach(([from], i) => assert(strips[i][1] - from >= least, `strip ${i} ends ${strips[i][1] - from} px past the next one's start`))
      if (r.ground === 'photo') assert(/\n<use href="#ps-src" \/><g clip-path/.test(svg), 'no photo behind the strips')
    })
  },
})
