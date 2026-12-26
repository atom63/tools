import { downscale, type RasterImage } from '../../src/tools/image/raster'
import { ANALYSIS_MAX_SIDE, getToolImage, SAMPLE_IMAGES, SAMPLE_SIZE } from '../../src/tools/image/store'
import { resolveSubject } from '../../src/tools/mask'
import { defringe } from '../../src/tools/mask/defringe'
import { DEFAULT_MASK_OPTIONS, extractSubjectMask, type SubjectMask } from '../../src/tools/mask/extract'
import { DEFAULT_MASK_CHOKE, DEFAULT_MASK_DEFRINGE, maskToleranceKey } from '../../src/tools/request'
import { assert, fc, holds, type Property } from './harness'
import { prepareTools } from './harness-tools'

/*
 * Subject Mask on synthetic photos: a flat subject colour on a light studio backdrop (with a soft
 * vertical gradient), drawn with anti-aliased edges, so where the subject is is known exactly.
 */

type Rgb = [number, number, number]
const rgb = (lo: number, hi: number) => fc.tuple(fc.integer({ min: lo, max: hi }), fc.integer({ min: lo, max: hi }), fc.integer({ min: lo, max: hi })) as fc.Arbitrary<Rgb>

function paint(width: number, height: number, backdrop: Rgb, grade: number, subject: Rgb, cover: (x: number, y: number) => number): RasterImage {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const a = cover(x + 0.5, y + 0.5)
      const shade = 1 - grade * (y / height)
      const o = (y * width + x) * 4
      for (let c = 0; c < 3; c += 1) data[o + c] = Math.round(a * subject[c] + (1 - a) * backdrop[c] * shade)
      data[o + 3] = 255
    }
  }
  return { width, height, data }
}

/**
 * The most backdrop a shown pixel may carry. Before the fix the cut-out's edge was pure backdrop (1); photos
 * just over the 640 px analysis size still kept up to 0.97, and photos just under 1280 px up to 0.85, until
 * the defringe band was widened for them (both found by this property; the second is pinned in `RIM_CASES`).
 * A soft diagonal edge on a large photo still keeps up to about 0.7, as the band fades out before the blend
 * ends, so the bound is 0.75: it catches a rim coming back, not that remainder.
 */
const RIM = 0.75

function backdropShare(shown: ArrayLike<number>, subject: Rgb, backdrop: Rgb, shade: number) {
  const ground = backdrop.map((v) => v * shade)
  const line = ground.map((v, c) => v - subject[c])
  const len = line.reduce((sum, v) => sum + v * v, 0)
  return len > 0 ? line.reduce((sum, v, c) => sum + v * (shown[c] - subject[c]), 0) / len : 0
}

/** The mask alpha at a full-size pixel centre, bilinear, as the silhouette path and defringe read it. */
function alphaAt(mask: SubjectMask, scale: number, x: number, y: number) {
  const mx = Math.min(mask.width - 1, Math.max(0, (x + 0.5) / scale - 0.5))
  const my = Math.min(mask.height - 1, Math.max(0, (y + 0.5) / scale - 0.5))
  const x0 = Math.floor(mx)
  const y0 = Math.floor(my)
  const x1 = Math.min(mask.width - 1, x0 + 1)
  const y1 = Math.min(mask.height - 1, y0 + 1)
  const at = (px: number, py: number) => mask.alpha[py * mask.width + px]
  return (at(x0, y0) * (1 - (mx - x0)) + at(x1, y0) * (mx - x0)) * (1 - (my - y0)) + (at(x0, y1) * (1 - (mx - x0)) + at(x1, y1) * (mx - x0)) * (my - y0)
}

interface RimCase {
  size: number
  backdrop: Rgb
  grade: number
  subject: Rgb
  rx: number
  ry: number
  soft: number
}

/**
 * Counterexamples the generator found, checked on every run. 1251 px (scale 1.95, the widest scale a 5 px
 * band served): the flood stopped about six full-size pixels short of this high-contrast diagonal edge,
 * past the band, and kept 85% backdrop.
 */
const RIM_CASES: RimCase[] = [{ size: 1251, backdrop: [230, 208, 249], grade: 0, subject: [30, 52, 15], rx: 0.38, ry: 0.2772, soft: 1 }]

export const properties: Property[] = [
  {
    name: 'subject mask: a cut-out shows no backdrop rim (choke and defringe at their defaults)',
    fix: 'fix(mask): choke and defringe cut-out edges so no light halo shows on dark grounds',
    check: () =>
      holds(
        fc.record({
          size: fc.integer({ min: 120, max: 1300 }),
          backdrop: rgb(205, 250),
          grade: fc.double({ min: 0, max: 0.06, noNaN: true }),
          subject: rgb(10, 110),
          rx: fc.double({ min: 0.18, max: 0.38, noNaN: true }),
          ry: fc.double({ min: 0.18, max: 0.38, noNaN: true }),
          // The lens blend, in analysis pixels.
          soft: fc.double({ min: 1, max: 3, noNaN: true }),
        }),
        12,
        (s) => {
          const { size } = s
          const blend = s.soft * Math.max(1, size / ANALYSIS_MAX_SIDE)
          // An ellipse whose edge ramps over `blend` px, as a lens draws it.
          const image = paint(size, size, s.backdrop, s.grade, s.subject, (x, y) => {
            const d = (Math.hypot((x - size / 2) / (s.rx * size), (y - size / 2) / (s.ry * size)) - 1) * Math.min(s.rx, s.ry) * size
            return Math.min(1, Math.max(0, 0.5 - d / blend))
          })
          // As resolveSubject does: the mask on the analysis copy, the photo cleaned at full size.
          const mask = extractSubjectMask(downscale(image, ANALYSIS_MAX_SIDE), { ...DEFAULT_MASK_OPTIONS, choke: DEFAULT_MASK_CHOKE })
          const scale = size / mask.width
          const cleaned = defringe(image, mask, { strength: DEFAULT_MASK_DEFRINGE / 100, scale })
          for (let y = 0; y < size; y += 1) {
            for (let x = 0; x < size; x += 1) {
              // Inside the silhouette path (traced at alpha 0.5): the pixel shows.
              if (alphaAt(mask, scale, x, y) < 0.5) continue
              const shown = cleaned.data.subarray((y * size + x) * 4, (y * size + x) * 4 + 3)
              // Its share of backdrop, along the subject→backdrop line; the rim before the fix was pure backdrop (1).
              const share = backdropShare(shown, s.subject, s.backdrop, 1 - s.grade * ((y + 0.5) / size))
              assert(share <= RIM, `pixel ${x},${y} of ${size}² shows ${Array.from(shown)}: ${(share * 100).toFixed(0)}% backdrop ${s.backdrop} on subject ${s.subject}`)
            }
          }
        },
        { examples: RIM_CASES },
      ),
  },
  {
    name: 'subject mask: small windows of backdrop seen through the subject are cut out',
    fix: 'fix(mask): cut out backdrop seen through the subject in small pockets',
    check: () =>
      holds(
        fc.record({
          size: fc.integer({ min: 240, max: 300 }),
          backdrop: rgb(205, 250),
          grade: fc.double({ min: 0, max: 0.06, noNaN: true }),
          subject: rgb(10, 110),
          // Windows of 144..225 px, a stretcher's gaps: under the old pixel floor (0.4% of the frame).
          window: fc.integer({ min: 12, max: 15 }),
          bar: fc.integer({ min: 5, max: 9 }),
          count: fc.integer({ min: 1, max: 3 }),
        }),
        25,
        (s) => {
          const { size, window, bar } = s
          // A lattice: a solid frame of bars around `count` × `count` windows, centred.
          const span = s.count * window + (s.count + 1) * bar
          const x0 = Math.round((size - span) / 2)
          const inWindow = (x: number, y: number) => {
            const u = x - x0 - bar
            const v = y - x0 - bar
            if (u < 0 || v < 0) return false
            const cu = Math.floor(u / (window + bar))
            const cv = Math.floor(v / (window + bar))
            return cu < s.count && cv < s.count && u - cu * (window + bar) < window && v - cv * (window + bar) < window
          }
          const image = paint(size, size, s.backdrop, s.grade, s.subject, (x, y) => (x >= x0 && y >= x0 && x < x0 + span && y < x0 + span && !inWindow(x, y) ? 1 : 0))
          const mask = extractSubjectMask(image, DEFAULT_MASK_OPTIONS)
          for (let cu = 0; cu < s.count; cu += 1) {
            for (let cv = 0; cv < s.count; cv += 1) {
              const cx = Math.floor(x0 + bar + cu * (window + bar) + window / 2)
              const cy = Math.floor(x0 + bar + cv * (window + bar) + window / 2)
              assert(mask.alpha[cy * size + cx] < 0.5, `window ${cu},${cv} (${window}×${window} px of ${size}²) stays in the cut-out`)
            }
          }
          // The bars themselves stay subject.
          assert(mask.alpha[(x0 + 1) * size + x0 + Math.floor(span / 2)] >= 0.5, 'the frame itself was cut away')
        },
      ),
  },
  {
    name: 'subject mask: a subject that is partly as pale as the backdrop keeps its pale parts at the automatic tolerance',
    fix: 'fix(mask): the automatic tolerance no longer eats the pale parts of a subject (a white koi with red marks on white)',
    check: () =>
      holds(
        fc.record({
          size: fc.integer({ min: 240, max: 300 }),
          backdrop: fc.integer({ min: 236, max: 250 }),
          // The body is a cream a little off the backdrop: 8 to 16 Lab units away (a grey step would read as shade).
          pale: fc.integer({ min: 8, max: 12 }),
          mark: fc.constantFrom<Rgb>([225, 40, 20], [20, 60, 200], [20, 20, 24]),
          stripe: fc.integer({ min: 14, max: 22 }),
        }),
        25,
        (s) => {
          const { size } = s
          const [c, r] = [size / 2, size * 0.36]
          // A clear core, a flat pale body around it, and a soft rim (as a photo's edge is) that fades into the backdrop.
          const [core, rim] = [r * 0.45, s.stripe]
          const cream: Rgb = [s.backdrop, s.backdrop - s.pale, s.backdrop - 3 * s.pale]
          const data = new Uint8ClampedArray(size * size * 4)
          for (let y = 0; y < size; y += 1) {
            for (let x = 0; x < size; x += 1) {
              const d = Math.hypot(x + 0.5 - c, y + 0.5 - c)
              const a = Math.min(1, Math.max(0, (r - d) / rim))
              const colour = d < core ? s.mark : cream.map((v) => Math.round(a * v + (1 - a) * s.backdrop))
              data.set([...colour, 255], (y * size + x) * 4)
            }
          }
          const mask = extractSubjectMask({ width: size, height: size, data }, DEFAULT_MASK_OPTIONS)
          let [pale, kept] = [0, 0]
          for (let y = 0; y < size; y += 1) {
            for (let x = 0; x < size; x += 1) {
              // The flat pale body, clear of the core's edge and of the soft rim.
              const d = Math.hypot(x + 0.5 - c, y + 0.5 - c)
              if (d < core + 4 || d > r - rim - 4) continue
              pale += 1
              if (mask.alpha[y * size + x] >= 0.5) kept += 1
            }
          }
          assert(kept >= pale * 0.95, `${kept} of ${pale} pale pixels of the subject are kept (tolerance ${mask.tolerance})`)
        },
      ),
  },
  {
    name: 'mask: a sample photo shows the cut-out made for it',
    fix: 'the live cut left white specks, wavy edges and missing parts on the sample photos',
    check: async () => {
      await prepareTools()
      // A closed set, so every one is checked.
      for (const { key } of SAMPLE_IMAGES.filter((item) => !item.scene)) {
        const image = getToolImage(key)!
        const { mask, path } = resolveSubject({ subject: key }, 'subject')!
        // Tools look the photo's colours up at the mask's own pixels.
        assert(mask.width === image.analysis.width && mask.height === image.analysis.height, `${key}: the mask is ${mask.width} x ${mask.height}`)
        const { data } = image.cutout!
        const box = { left: Infinity, top: Infinity, right: 0, bottom: 0 }
        let made = 0
        for (let i = 0; i < data.length; i += 4) {
          made += data[i] / 255
          if (data[i] < 128) continue
          const x = (i / 4) % SAMPLE_SIZE.width
          const y = Math.floor(i / 4 / SAMPLE_SIZE.width)
          box.left = Math.min(box.left, x)
          box.right = Math.max(box.right, x + 1)
          box.top = Math.min(box.top, y)
          box.bottom = Math.max(box.bottom, y + 1)
        }
        const share = made / (data.length / 4)
        assert(Math.abs(mask.area - share) <= share * 0.01, `${key}: ${mask.area} of the frame shown, ${share} in the cut-out`)
        const numbers = path.match(/-?[\d.]+/g)!.map(Number)
        const xs = numbers.filter((_, i) => i % 2 === 0)
        const ys = numbers.filter((_, i) => i % 2 === 1)
        const off = Math.max(...[Math.min(...xs) - box.left, Math.max(...xs) - box.right, Math.min(...ys) - box.top, Math.max(...ys) - box.bottom].map(Math.abs))
        assert(off <= 4, `${key}: the silhouette ends ${off} px from the cut-out's edge`)
      }
      const auto = resolveSubject({ subject: 'sample:chair' }, 'subject')!
      const live = resolveSubject({ subject: 'sample:chair', [maskToleranceKey('subject')]: '20' }, 'subject')!
      assert(live.path !== auto.path, 'a tolerance set by hand cuts the photo live')
    },
  },
]
