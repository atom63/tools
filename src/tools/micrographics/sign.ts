import type { Block, ModuleContext } from './modules'
import { union, type Box } from './text'

/**
 * Signboards in the manner of a neon-lit night street: Chinese characters stacked or in a row,
 * a katakana line beside them and a small Latin tag, built as a vertical sign, a banner, a set of
 * tiles or two signs hung one under the other. The HUD flavour lights them as neon (the accent,
 * with a soft glow); the label flavour prints them solid. Every word is set from the label faces,
 * so the vocabulary keeps to characters they carry (simplified Chinese and kana, no long-vowel mark).
 */

function fmt(value: number) {
  return Number(value.toFixed(2)).toString()
}

const clamp01 = (t: number) => Math.min(1, Math.max(0, t))
const shown = (n: number, p: number) => Math.ceil(n * clamp01(p))

export const SIGN_WORDS = [
  '电子', '机械', '维修', '营业中', '高速', '无限', '回路', '信号', '数据', '实验室', '研究所', '未来', '都市', '夜市',
  '拉面', '酒场', '药局', '霓虹', '电脑', '网络', '终端', '机器人', '能源', '光学', '精密', '制造所', '零件', '冷却',
  '加速', '解析', '入口', '禁止', '警告', '自动', '同步', '第九区', '改造', '义体', '黑市', '情报', '通信', '夜行',
]
export const SIGN_KANA = ['ネオン', 'デンキ', 'ロボット', 'シティ', 'ラジオ', 'カメラ', 'テクノ', 'メカ', 'ハイテク', 'ネット', 'システム', 'アンドロイド', 'エンジン', 'マシン', 'ロジック', 'ライト', 'ナイト', 'でんき', 'ようこそ', 'よるのまち']
export const SIGN_TAGS = ['OPEN 24H', 'NO.09', 'SECTOR 7', 'HOTEL', 'BAR', 'LIVE', 'B1F', 'EXIT', 'NIGHT', 'AUTO', 'REPAIR', 'DATA']
/** Shop words joined to the subject's own name ("台灯" + "屋"). */
const SHOP = ['屋', '堂', '店', '专卖', '工房', '商会']

export const SIGN_STYLES = ['vertical', 'banner', 'tiles', 'hanging'] as const
export type SignStyle = (typeof SIGN_STYLES)[number]

export function sign(ctx: ModuleContext, pinned?: SignStyle): Block {
  const { u, text, rng } = ctx
  const style = pinned ?? rng.pick(SIGN_STYLES)
  const has = (word: string) => Array.from(word).every((char) => text.width(char, 10, { bold: true }) > 0)
  const nameChars = Array.from(ctx.info.nameZh).filter((char) => has(char))
  // Now and then the sign is the subject's own shop: its name and a shop word, four characters at most.
  const shops = SHOP.filter((word) => nameChars.length + word.length <= 4)
  const ownName = nameChars.length > 0 && shops.length > 0 && rng.chance(0.35)
  const main = Array.from(ownName ? nameChars.join('') + rng.pick(shops) : rng.pick(SIGN_WORDS.filter(has)))
  const kana = rng.pick(SIGN_KANA.filter(has))
  const tag = rng.pick(SIGN_TAGS)
  const neon = ctx.flavor === 'hud'
  const hair = Math.max(1, u * (neon ? 0.9 : 1))
  const inkMain = neon ? ctx.accent : undefined

  /** Text lit as neon: a wide, faint stroke in the accent under the letters. */
  const lit = (svg: string, size: number) =>
    neon ? `<g fill="none" stroke="${ctx.accent}" stroke-opacity="0.22" stroke-width="${fmt((size * 0.12) / text.unitScale(size))}" stroke-linejoin="round">${svg}</g>${svg}` : svg
  const glowRect = (x: number, y: number, w: number, h: number, r: number) =>
    neon ? `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(r)}" fill="none" stroke="${ctx.accent}" stroke-opacity="0.2" stroke-width="${fmt(hair * 5)}" />` : ''
  /** A sign's board: a neon outline in the HUD, a solid board on a label. */
  const board = (x: number, y: number, w: number, h: number, r: number) =>
    neon
      ? glowRect(x, y, w, h, r) + `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(r)}" fill="none" stroke="${ctx.accent}" stroke-width="${fmt(hair * 1.4)}" />`
      : `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(r)}" />`
  /** Fill for letters on a board: the accent in the HUD, knocked out of the board on a label. */
  const onBoard = neon ? inkMain : ctx.background
  const kanaSize = 9 * u
  const tagSize = 7.5 * u

  /** Characters stacked in equal cells down a column; the group's ink is recorded against the board area it sits in. */
  const column = (chars: string[], x: number, y: number, cellW: number, cell: number, size: number, fill: string | undefined, area: Box, what: string, p: number) => {
    const boxes = chars.map((_, i) => ({ x, y: y + i * cell, w: cellW, h: cell }))
    text.record(what, area, union(chars.map((char, i) => text.fitBox(char, boxes[i], size, { bold: true }))))
    return chars
      .slice(0, shown(chars.length, p))
      .map((char, i) => lit(text.fit(char, boxes[i], size, { bold: true, fill }), size))
      .join('')
  }

  switch (style) {
    case 'vertical': {
      // Board: a column of characters, a rule, and a katakana strip; the same inset all round.
      const size = (main.length > 3 ? 30 : 36) * u
      const inset = 10 * u
      const cell = size * 1.14
      const strip = kanaSize * 2.2
      const divX = inset * 2 + size
      const w = divX + strip
      const capH = 16 * u
      const capGap = 4 * u
      const h = capH + inset * 2 + main.length * cell
      const kanaChars = Array.from(kana)
      const kanaCell = kanaSize * 1.2
      const tagBox = { x: w * 0.2, y: 0, w: w * 0.6, h: capH - capGap }
      const tagSize2 = Math.min(tagSize, ((tagBox.w - 6 * u) / Math.max(1, text.width(tag, tagSize))) * tagSize)
      return {
        kind: 'sign',
        w,
        h,
        draw: (p) => {
          if (p <= 0) return ''
          let out = board(0, capH, w, h - capH, 3 * u)
          out += `<rect x="${fmt(tagBox.x)}" y="0.5" width="${fmt(tagBox.w)}" height="${fmt(tagBox.h - 0.5)}" fill="none" stroke="currentColor" stroke-width="${fmt(hair)}" />`
          out += text.fit(tag, tagBox, tagSize2, { light: true, what: 'sign.vertical.tag' })
          out += column(main, inset, capH + inset, size, cell, size, onBoard, { x: 0, y: capH, w: divX, h: h - capH }, 'sign.vertical.characters', p * 1.4)
          out += `<path d="M${fmt(divX)} ${fmt(capH + inset)}V${fmt(h - inset)}" stroke="${neon ? ctx.accent : ctx.background}" stroke-width="${fmt(hair)}" />`
          // Katakana run down the strip from the top inset, centred across it.
          if (p > 0.5) {
            out += kanaChars
              .slice(0, shown(kanaChars.length, p * 2 - 1))
              .map((char, i) => text.fit(char, { x: divX, y: capH + inset + i * kanaCell, w: strip, h: kanaCell }, kanaSize, { bold: true, fill: neon ? ctx.ink : ctx.background }))
              .join('')
          }
          return out
        },
      }
    }
    case 'banner': {
      // A square badge with a number, a board with the word centred in it, and a line under the board: katakana at its left edge, the tag at its right.
      const size = 30 * u
      const inset = 12 * u
      const badge = size + inset
      const gap = 6 * u
      const mainW = text.ink(main.join(''), 0, 0, size, { bold: true, tracking: 0.06 }).w
      const underGap = 12 * u
      const under = text.width(kana, kanaSize, { bold: true, tracking: 0.3 }) + text.width(tag, tagSize) + underGap * 2
      const boardW = Math.max(mainW + inset * 2, under)
      const w = badge + gap + boardW
      const lineH = kanaSize * 2
      const h = badge + lineH
      const number = String(Math.abs(Math.trunc(ctx.info.seed)) % 100).padStart(2, '0')
      return {
        kind: 'sign',
        w,
        h,
        draw: (p) => {
          if (p <= 0) return ''
          const badgeBox = { x: 0, y: 0, w: badge, h: badge }
          let out = neon
            ? `<rect x="0.5" y="0.5" width="${fmt(badge - 1)}" height="${fmt(badge - 1)}" fill="none" stroke="currentColor" stroke-width="${fmt(hair)}" />` + text.fit(number, badgeBox, size * 0.8, { bold: true, what: 'sign.banner.badge' })
            : `<rect width="${fmt(badge)}" height="${fmt(badge)}" />` + text.fit(number, badgeBox, size * 0.8, { bold: true, fill: ctx.background, what: 'sign.banner.badge' })
          const bx = badge + gap
          const boardBox = { x: bx, y: 0, w: boardW, h: badge }
          out += board(bx, 0, boardW, badge, 2 * u)
          out += lit(text.fit(main.join(''), boardBox, size, { bold: true, tracking: 0.06, fill: onBoard, progress: p * 1.4, what: 'sign.banner.word' }), size)
          if (p > 0.5) {
            const line = { x: bx, y: badge, w: boardW, h: lineH }
            out += text.fit(kana, line, kanaSize, { bold: true, tracking: 0.3, progress: p * 2 - 1, align: 'start', what: 'sign.banner.kana' })
            out += text.fit(tag, line, tagSize, { light: true, progress: p * 2 - 1, align: 'end', what: 'sign.banner.tag' })
          }
          return out
        },
      }
    }
    case 'tiles': {
      // One character per tile, tiles alternating solid and outline, then a katakana band as wide as the tiles.
      const size = 28 * u
      const tile = size * 1.32
      const gap = 3 * u
      const cols = main.length === 4 ? 2 : main.length
      const rows = Math.ceil(main.length / cols)
      const w = cols * tile + (cols - 1) * gap
      const band = kanaSize * 2.1
      const h = rows * tile + (rows - 1) * gap + gap + band
      const solidFirst = rng.chance(0.5)
      return {
        kind: 'sign',
        w,
        h,
        draw: (p) => {
          if (p <= 0) return ''
          let out = ''
          main.slice(0, shown(main.length, p * 1.4)).forEach((char, i) => {
            const x = (i % cols) * (tile + gap)
            const y = Math.floor(i / cols) * (tile + gap)
            const box = { x, y, w: tile, h: tile }
            const solid = (i % 2 === 0) === solidFirst
            const colour = neon ? ctx.accent : undefined
            out += solid
              ? `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(tile)}" height="${fmt(tile)}"${colour ? ` fill="${colour}"` : ''} />` + text.fit(char, box, size, { bold: true, fill: ctx.background, what: 'sign.tiles.tile' })
              : glowRect(x, y, tile, tile, 0) + `<rect x="${fmt(x + 0.5)}" y="${fmt(y + 0.5)}" width="${fmt(tile - 1)}" height="${fmt(tile - 1)}" fill="none" stroke="${colour ?? 'currentColor'}" stroke-width="${fmt(hair * 1.2)}" />` + lit(text.fit(char, box, size, { bold: true, fill: inkMain, what: 'sign.tiles.tile' }), size)
          })
          if (p > 0.5) {
            const by = rows * tile + (rows - 1) * gap + gap
            const bandBox = { x: 0, y: by, w, h: band }
            out += `<rect x="0" y="${fmt(by)}" width="${fmt(w)}" height="${fmt(band)}" />`
            out += text.fit(kana, bandBox, kanaSize, { fill: ctx.background, progress: p * 2 - 1, align: 'start', inset: (band - kanaSize) / 2 + 2 * u, what: 'sign.tiles.band' })
          }
          return out
        },
      }
    }
    case 'hanging': {
      // A wide board with the katakana at its left and the tag at its right, and a vertical sign hung under it on two wires.
      const size = 26 * u
      const inset = 9 * u
      const kanaSize2 = kanaSize * 1.3
      const kanaW = text.width(kana, kanaSize2, { bold: true, tracking: 0.1 })
      const topW = Math.max(kanaW + text.width(tag, tagSize) + inset * 4, size * 3)
      const topH = kanaSize2 + inset * 1.8
      const cell = size * 1.14
      const colW = size + inset * 2
      const wire = 10 * u
      const colH = main.length * cell + inset * 2
      const offset = rng.pick([0.18, 0.5, 0.82]) * (topW - colW)
      const w = topW
      const h = topH + wire + colH
      return {
        kind: 'sign',
        w,
        h,
        draw: (p) => {
          if (p <= 0) return ''
          const top = { x: 0, y: 0, w: topW, h: topH }
          let out = board(0, 0, topW, topH, 2 * u)
          out += text.fit(kana, top, kanaSize2, { bold: true, tracking: 0.1, fill: onBoard, progress: p * 1.6, align: 'start', inset, what: 'sign.hanging.kana' })
          out += text.fit(tag, top, tagSize, { light: true, fill: neon ? ctx.ink : ctx.background, align: 'end', inset, what: 'sign.hanging.tag' })
          if (p > 0.3) {
            const x0 = offset
            const y0 = topH + wire
            out += `<path d="M${fmt(x0 + colW * 0.2)} ${fmt(topH)}v${fmt(wire)}M${fmt(x0 + colW * 0.8)} ${fmt(topH)}v${fmt(wire)}" stroke="currentColor" stroke-width="${fmt(hair)}" />`
            out += board(x0, y0, colW, colH, 2 * u)
            out += column(main, x0 + inset, y0 + inset, size, cell, size, onBoard, { x: x0, y: y0, w: colW, h: colH }, 'sign.hanging.characters', (p - 0.3) * 1.6)
          }
          return out
        },
      }
    }
  }
}
