import type { RasterImage } from './raster'

/**
 * Baseline JPEG encoder that writes the same bytes as jpeg-js's `encode` (4:4:4, no comments, no
 * EXIF), ported from it (Adobe's as3corelib encoder by way of Andreas Ritter and jpeg-js; BSD
 * licence, copyright 2008 Adobe Systems Incorporated) and arranged for the one job it has here:
 * encoding a cut-out that differs from its photo only near the subject's edge.
 *
 * Each 8×8 block's quantised coefficients are a function of that block's pixels alone, so they
 * are kept per base image. Encoding a variant of the base reuses every block whose pixels are
 * unchanged and runs the colour transform and the DCT only for the blocks that changed; the
 * entropy coding runs for every block as before. The output is byte-for-byte what jpeg-js gives
 * for the same pixels and quality (`scripts/verify-render-worker.ts` checks it).
 */

const ZIG_ZAG = [
  0, 1, 5, 6, 14, 15, 27, 28, 2, 4, 7, 13, 16, 26, 29, 42, 3, 8, 12, 17, 25, 30, 41, 43, 9, 11, 18, 24, 31, 40, 44, 53, 10, 19, 23, 32, 39, 45, 52, 54, 20, 22, 33, 38, 46, 51, 55, 60, 21, 34, 37,
  47, 50, 56, 59, 61, 35, 36, 48, 49, 57, 58, 62, 63,
]

const DC_LUMINANCE_CODES = [0, 0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0]
const DC_LUMINANCE_VALUES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
const AC_LUMINANCE_CODES = [0, 0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d]
const AC_LUMINANCE_VALUES = [
  0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07, 0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xa1, 0x08, 0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0,
  0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0a, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28, 0x29, 0x2a, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49,
  0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89,
  0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5,
  0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
  0xf9, 0xfa,
]
const DC_CHROMINANCE_CODES = [0, 0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0]
const DC_CHROMINANCE_VALUES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
const AC_CHROMINANCE_CODES = [0, 0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77]
const AC_CHROMINANCE_VALUES = [
  0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21, 0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71, 0x13, 0x22, 0x32, 0x81, 0x08, 0x14, 0x42, 0x91, 0xa1, 0xb1, 0xc1, 0x09, 0x23, 0x33, 0x52, 0xf0,
  0x15, 0x62, 0x72, 0xd1, 0x0a, 0x16, 0x24, 0x34, 0xe1, 0x25, 0xf1, 0x17, 0x18, 0x19, 0x1a, 0x26, 0x27, 0x28, 0x29, 0x2a, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48,
  0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87,
  0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3,
  0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
  0xf9, 0xfa,
]

const Y_QUANT = [
  16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92,
  49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99,
]
const UV_QUANT = [
  17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
]
const AASF = [1.0, 1.387039845, 1.306562965, 1.175875602, 1.0, 0.785694958, 0.5411961, 0.275899379]

/** Huffman table: code and length per symbol, flat (code at 2s, length at 2s + 1). */
function huffmanTable(codes: number[], values: number[]) {
  const table = new Int32Array(512)
  let code = 0
  let at = 0
  for (let k = 1; k <= 16; k += 1) {
    for (let j = 1; j <= codes[k]; j += 1) {
      table[values[at] * 2] = code
      table[values[at] * 2 + 1] = k
      at += 1
      code += 1
    }
    code *= 2
  }
  return table
}

const Y_DC = huffmanTable(DC_LUMINANCE_CODES, DC_LUMINANCE_VALUES)
const UV_DC = huffmanTable(DC_CHROMINANCE_CODES, DC_CHROMINANCE_VALUES)
const Y_AC = huffmanTable(AC_LUMINANCE_CODES, AC_LUMINANCE_VALUES)
const UV_AC = huffmanTable(AC_CHROMINANCE_CODES, AC_CHROMINANCE_VALUES)

/** Magnitude category and its bits for every value in -32767..32767 (index value + 32767). */
const CATEGORY = new Int32Array(65535)
const BITCODE = new Int32Array(65535)
{
  let lower = 1
  let upper = 2
  for (let cat = 1; cat <= 15; cat += 1) {
    for (let nr = lower; nr < upper; nr += 1) {
      CATEGORY[32767 + nr] = cat
      BITCODE[32767 + nr] = nr
    }
    for (let nr = -(upper - 1); nr <= -lower; nr += 1) {
      CATEGORY[32767 + nr] = cat
      BITCODE[32767 + nr] = upper - 1 + nr
    }
    lower <<= 1
    upper <<= 1
  }
}

const RGB_YUV = new Int32Array(2048)
for (let i = 0; i < 256; i += 1) {
  RGB_YUV[i] = 19595 * i
  RGB_YUV[i + 256] = 38470 * i
  RGB_YUV[i + 512] = 7471 * i + 0x8000
  RGB_YUV[i + 768] = -11059 * i
  RGB_YUV[i + 1024] = -21709 * i
  RGB_YUV[i + 1280] = 32768 * i + 0x807fff
  RGB_YUV[i + 1536] = -27439 * i
  RGB_YUV[i + 1792] = -5329 * i
}

interface Quality {
  yTable: number[]
  uvTable: number[]
  yScale: Float64Array
  uvScale: Float64Array
}

const qualities = new Map<number, Quality>()

function qualityTables(input: number): Quality {
  const quality = input <= 0 ? 1 : input > 100 ? 100 : input
  const known = qualities.get(quality)
  if (known) return known
  const sf = quality < 50 ? Math.floor(5000 / quality) : Math.floor(200 - quality * 2)
  const yTable = new Array<number>(64)
  const uvTable = new Array<number>(64)
  for (let i = 0; i < 64; i += 1) {
    const t = Math.floor((Y_QUANT[i] * sf + 50) / 100)
    yTable[ZIG_ZAG[i]] = t < 1 ? 1 : t > 255 ? 255 : t
    const u = Math.floor((UV_QUANT[i] * sf + 50) / 100)
    uvTable[ZIG_ZAG[i]] = u < 1 ? 1 : u > 255 ? 255 : u
  }
  const yScale = new Float64Array(64)
  const uvScale = new Float64Array(64)
  let k = 0
  for (let row = 0; row < 8; row += 1) {
    for (let col = 0; col < 8; col += 1) {
      yScale[k] = 1.0 / (yTable[ZIG_ZAG[k]] * AASF[row] * AASF[col] * 8.0)
      uvScale[k] = 1.0 / (uvTable[ZIG_ZAG[k]] * AASF[row] * AASF[col] * 8.0)
      k += 1
    }
  }
  const tables = { yTable, uvTable, yScale, uvScale }
  qualities.set(quality, tables)
  return tables
}

/** Forward DCT and quantisation of one 8×8 block (in place over `data`), zig-zag ordered into `out` at `offset`. */
function dctQuantise(data: Float64Array, scale: Float64Array, out: Int16Array, offset: number) {
  let at = 0
  for (let i = 0; i < 8; i += 1) {
    const d0 = data[at]
    const d1 = data[at + 1]
    const d2 = data[at + 2]
    const d3 = data[at + 3]
    const d4 = data[at + 4]
    const d5 = data[at + 5]
    const d6 = data[at + 6]
    const d7 = data[at + 7]
    const tmp0 = d0 + d7
    const tmp7 = d0 - d7
    const tmp1 = d1 + d6
    const tmp6 = d1 - d6
    const tmp2 = d2 + d5
    const tmp5 = d2 - d5
    const tmp3 = d3 + d4
    const tmp4 = d3 - d4
    let tmp10 = tmp0 + tmp3
    const tmp13 = tmp0 - tmp3
    let tmp11 = tmp1 + tmp2
    let tmp12 = tmp1 - tmp2
    data[at] = tmp10 + tmp11
    data[at + 4] = tmp10 - tmp11
    const z1 = (tmp12 + tmp13) * 0.707106781
    data[at + 2] = tmp13 + z1
    data[at + 6] = tmp13 - z1
    tmp10 = tmp4 + tmp5
    tmp11 = tmp5 + tmp6
    tmp12 = tmp6 + tmp7
    const z5 = (tmp10 - tmp12) * 0.382683433
    const z2 = 0.5411961 * tmp10 + z5
    const z4 = 1.306562965 * tmp12 + z5
    const z3 = tmp11 * 0.707106781
    const z11 = tmp7 + z3
    const z13 = tmp7 - z3
    data[at + 5] = z13 + z2
    data[at + 3] = z13 - z2
    data[at + 1] = z11 + z4
    data[at + 7] = z11 - z4
    at += 8
  }
  at = 0
  for (let i = 0; i < 8; i += 1) {
    const d0 = data[at]
    const d1 = data[at + 8]
    const d2 = data[at + 16]
    const d3 = data[at + 24]
    const d4 = data[at + 32]
    const d5 = data[at + 40]
    const d6 = data[at + 48]
    const d7 = data[at + 56]
    const tmp0 = d0 + d7
    const tmp7 = d0 - d7
    const tmp1 = d1 + d6
    const tmp6 = d1 - d6
    const tmp2 = d2 + d5
    const tmp5 = d2 - d5
    const tmp3 = d3 + d4
    const tmp4 = d3 - d4
    let tmp10 = tmp0 + tmp3
    const tmp13 = tmp0 - tmp3
    let tmp11 = tmp1 + tmp2
    let tmp12 = tmp1 - tmp2
    data[at] = tmp10 + tmp11
    data[at + 32] = tmp10 - tmp11
    const z1 = (tmp12 + tmp13) * 0.707106781
    data[at + 16] = tmp13 + z1
    data[at + 48] = tmp13 - z1
    tmp10 = tmp4 + tmp5
    tmp11 = tmp5 + tmp6
    tmp12 = tmp6 + tmp7
    const z5 = (tmp10 - tmp12) * 0.382683433
    const z2 = 0.5411961 * tmp10 + z5
    const z4 = 1.306562965 * tmp12 + z5
    const z3 = tmp11 * 0.707106781
    const z11 = tmp7 + z3
    const z13 = tmp7 - z3
    data[at + 40] = z13 + z2
    data[at + 24] = z13 - z2
    data[at + 8] = z11 + z4
    data[at + 56] = z11 - z4
    at += 1
  }
  for (let i = 0; i < 64; i += 1) {
    const q = data[i] * scale[i]
    out[offset + ZIG_ZAG[i]] = q > 0.0 ? (q + 0.5) | 0 : (q - 0.5) | 0
  }
}

const Y_BLOCK = new Float64Array(64)
const U_BLOCK = new Float64Array(64)
const V_BLOCK = new Float64Array(64)

/** Colour transform and DCT of the block at block column bx, block row by, into `out` (192 values: Y, U, V). */
function transformBlock(image: RasterImage, bx: number, by: number, tables: Quality, out: Int16Array, offset: number) {
  const { width, height, data } = image
  const quadWidth = width * 4
  const x = bx * 32
  const y = by * 8
  const start = quadWidth * y + x
  for (let pos = 0; pos < 64; pos += 1) {
    const row = pos >> 3
    const col = (pos & 7) * 4
    let p = start + row * quadWidth + col
    // Past the bottom or right edge the last row or column repeats.
    if (y + row >= height) p -= quadWidth * (y + 1 + row - height)
    if (x + col >= quadWidth) p -= x + col - quadWidth + 4
    const r = data[p]
    const g = data[p + 1]
    const b = data[p + 2]
    Y_BLOCK[pos] = ((RGB_YUV[r] + RGB_YUV[g + 256] + RGB_YUV[b + 512]) >> 16) - 128
    U_BLOCK[pos] = ((RGB_YUV[r + 768] + RGB_YUV[g + 1024] + RGB_YUV[b + 1280]) >> 16) - 128
    V_BLOCK[pos] = ((RGB_YUV[r + 1280] + RGB_YUV[g + 1536] + RGB_YUV[b + 1792]) >> 16) - 128
  }
  dctQuantise(Y_BLOCK, tables.yScale, out, offset)
  dctQuantise(U_BLOCK, tables.uvScale, out, offset + 64)
  dctQuantise(V_BLOCK, tables.uvScale, out, offset + 128)
}

/**
 * Every block's coefficients for the last few base images (about 11 MB for a 1200 × 1500 photo):
 * the mask sliders move on one photo at a time.
 */
const coefficientCache = new Map<Uint8ClampedArray, Map<number, Int16Array>>()
const COEFFICIENT_LIMIT = 2

function blockGrid(image: RasterImage) {
  return { cols: Math.ceil(image.width / 8), rows: Math.ceil(image.height / 8) }
}

function baseCoefficients(base: RasterImage, quality: number, tables: Quality) {
  let byQuality = coefficientCache.get(base.data)
  if (byQuality) coefficientCache.delete(base.data)
  else {
    byQuality = new Map()
    if (coefficientCache.size >= COEFFICIENT_LIMIT) coefficientCache.delete(coefficientCache.keys().next().value as Uint8ClampedArray)
  }
  coefficientCache.set(base.data, byQuality)
  const known = byQuality.get(quality)
  if (known) return known
  const { cols, rows } = blockGrid(base)
  const all = new Int16Array(cols * rows * 192)
  for (let by = 0; by < rows; by += 1) for (let bx = 0; bx < cols; bx += 1) transformBlock(base, bx, by, tables, all, (by * cols + bx) * 192)
  byQuality.set(quality, all)
  return all
}

/** Whether a block's pixels (with the edge repeat, which follows from the pixels) are the same in both images. */
function blockUnchanged(a: Uint32Array, b: Uint32Array, image: RasterImage, bx: number, by: number) {
  const x0 = bx * 8
  const x1 = Math.min(image.width, x0 + 8)
  const y1 = Math.min(image.height, by * 8 + 8)
  for (let y = by * 8; y < y1; y += 1) {
    const row = y * image.width
    for (let i = row + x0; i < row + x1; i += 1) if (a[i] !== b[i]) return false
  }
  return true
}

/** The pixels as one word each (alpha included, so a block only counts as unchanged when every byte is). */
function words(image: RasterImage) {
  const { data } = image
  return data.byteOffset % 4 === 0 ? new Uint32Array(data.buffer, data.byteOffset, image.width * image.height) : new Uint32Array(Uint8Array.from(data).buffer)
}

class ByteWriter {
  bytes = new Uint8Array(1 << 16)
  length = 0
  /** Bits not yet written, and how many (always under 8 between calls). */
  private pending = 0
  private pendingBits = 0

  byte(value: number) {
    if (this.length === this.bytes.length) {
      const grown = new Uint8Array(this.bytes.length * 2)
      grown.set(this.bytes)
      this.bytes = grown
    }
    this.bytes[this.length++] = value
  }

  word(value: number) {
    this.byte((value >> 8) & 0xff)
    this.byte(value & 0xff)
  }

  /** Writes the low `length` bits (at most 16) of `value`, most significant first, stuffing a 0 after every 0xFF. */
  bits(value: number, length: number) {
    this.pending = (this.pending << length) | (value & ((1 << length) - 1))
    this.pendingBits += length
    while (this.pendingBits >= 8) {
      this.pendingBits -= 8
      const next = (this.pending >>> this.pendingBits) & 0xff
      this.byte(next)
      if (next === 0xff) this.byte(0)
    }
    this.pending &= (1 << this.pendingBits) - 1
  }

  resetBits() {
    this.pending = 0
    this.pendingBits = 0
  }

  /** Pads the last byte with ones, as the encoder this follows does: a whole 0xFF byte when already aligned. */
  flushBits() {
    const pad = 8 - this.pendingBits
    this.bits((1 << pad) - 1, pad)
  }

  result() {
    return this.bytes.subarray(0, this.length)
  }
}

/** Entropy-codes one block (64 zig-zag coefficients at `offset`); returns its DC for the next block's prediction. */
function codeBlock(out: ByteWriter, du: Int16Array, offset: number, previousDc: number, dc: Int32Array, ac: Int32Array) {
  const dcValue = du[offset]
  const diff = dcValue - previousDc
  if (diff === 0) out.bits(dc[0], dc[1])
  else {
    const pos = 32767 + diff
    out.bits(dc[CATEGORY[pos] * 2], dc[CATEGORY[pos] * 2 + 1])
    out.bits(BITCODE[pos], CATEGORY[pos])
  }
  let end = 63
  while (end > 0 && du[offset + end] === 0) end -= 1
  if (end === 0) {
    out.bits(ac[0], ac[1])
    return dcValue
  }
  let i = 1
  while (i <= end) {
    const start = i
    while (du[offset + i] === 0 && i <= end) i += 1
    let zeroes = i - start
    if (zeroes >= 16) {
      for (let marker = 1; marker <= zeroes >> 4; marker += 1) out.bits(ac[0xf0 * 2], ac[0xf0 * 2 + 1])
      zeroes &= 0xf
    }
    const pos = 32767 + du[offset + i]
    const symbol = (zeroes << 4) + CATEGORY[pos]
    out.bits(ac[symbol * 2], ac[symbol * 2 + 1])
    out.bits(BITCODE[pos], CATEGORY[pos])
    i += 1
  }
  if (end !== 63) out.bits(ac[0], ac[1])
  return dcValue
}

function writeHeaders(out: ByteWriter, width: number, height: number, tables: Quality) {
  out.word(0xffd8)
  // APP0 (JFIF)
  out.word(0xffe0)
  out.word(16)
  for (const value of [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0]) out.byte(value)
  out.word(1)
  out.word(1)
  out.byte(0)
  out.byte(0)
  // DQT
  out.word(0xffdb)
  out.word(132)
  out.byte(0)
  for (let i = 0; i < 64; i += 1) out.byte(tables.yTable[i])
  out.byte(1)
  for (let i = 0; i < 64; i += 1) out.byte(tables.uvTable[i])
  // SOF0
  out.word(0xffc0)
  out.word(17)
  out.byte(8)
  out.word(height)
  out.word(width)
  for (const value of [3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1]) out.byte(value)
  // DHT
  out.word(0xffc4)
  out.word(0x01a2)
  const table = (id: number, codes: number[], values: number[], count: number) => {
    out.byte(id)
    for (let i = 0; i < 16; i += 1) out.byte(codes[i + 1])
    for (let i = 0; i < count; i += 1) out.byte(values[i])
  }
  table(0, DC_LUMINANCE_CODES, DC_LUMINANCE_VALUES, 12)
  table(0x10, AC_LUMINANCE_CODES, AC_LUMINANCE_VALUES, 162)
  table(1, DC_CHROMINANCE_CODES, DC_CHROMINANCE_VALUES, 12)
  table(0x11, AC_CHROMINANCE_CODES, AC_CHROMINANCE_VALUES, 162)
  // SOS
  out.word(0xffda)
  out.word(12)
  for (const value of [3, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3f, 0]) out.byte(value)
}

/**
 * Encodes `image` as a baseline JPEG, the same bytes as jpeg-js's `encode(image, quality)`.
 * When `base` is given (an image of the same size that `image` was derived from), blocks
 * whose pixels match it reuse its cached coefficients.
 */
export function encodeJpeg(image: RasterImage, quality: number, base?: RasterImage): Uint8Array {
  const tables = qualityTables(quality)
  const { cols, rows } = blockGrid(image)
  const reuse = base && base.width === image.width && base.height === image.height ? baseCoefficients(base, quality, tables) : undefined
  const block = new Int16Array(192)
  const imageWords = reuse && base ? words(image) : undefined
  const baseWords = reuse && base ? words(base) : undefined
  const out = new ByteWriter()
  writeHeaders(out, image.width, image.height, tables)
  out.resetBits()
  let dcY = 0
  let dcU = 0
  let dcV = 0
  for (let by = 0; by < rows; by += 1) {
    for (let bx = 0; bx < cols; bx += 1) {
      let du: Int16Array = block
      let offset = 0
      if (reuse && imageWords && baseWords && blockUnchanged(imageWords, baseWords, image, bx, by)) {
        du = reuse
        offset = (by * cols + bx) * 192
      } else transformBlock(image, bx, by, tables, block, 0)
      dcY = codeBlock(out, du, offset, dcY, Y_DC, Y_AC)
      dcU = codeBlock(out, du, offset + 64, dcU, UV_DC, UV_AC)
      dcV = codeBlock(out, du, offset + 128, dcV, UV_DC, UV_AC)
    }
  }
  out.flushBits()
  out.word(0xffd9)
  return out.result()
}
