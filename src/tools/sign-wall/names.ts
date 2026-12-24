import type { GlyphFont } from '../glyph-fill/font'

/**
 * Shop-name grammar for the Sign Wall. Names are built from the subject word (what is in
 * the photo, or the first word the user types) and a few category words, through small
 * templates such as prefix + subject + shop suffix. Everything is local and deterministic:
 * no model, no network. The vocabulary is generic street-signage Chinese.
 */

const PREFIX_2 = ['老街', '巷口', '城南', '城北', '东门', '西关', '夜市', '中古', '复古', '正宗', '好运', '光明', '万家', '实惠', '平价', '古早', '新潮', '二手', '便民', '金牌']
const PREFIX_1 = ['老', '新', '鑫', '福', '好', '大']
const SURNAME = ['王', '张', '李', '陈', '刘', '黄', '周', '吴', '何', '林']
const SUFFIX_1 = ['店', '铺', '坊', '屋', '行', '馆', '摊', '社', '庄', '号', '城', '部']
const SUFFIX_2 = ['专卖', '批发', '维修', '小铺', '工坊', '商行', '总汇', '小馆', '世家', '超市']
const SUFFIX_3 = ['专营店', '大世界', '回收站', '小卖部', '批发部', '维修部', '便民店', '旗舰店', '老字号']

/** Category words by a character of the subject word. */
const CATEGORIES: { match: RegExp; words: string[] }[] = [
  { match: /[灯笼烛]/, words: ['灯饰', '灯具', '照明', '电器', '五金', '光源'] },
  { match: /[椅凳桌几柜床榻架沙]/, words: ['家具', '家私', '木器', '桌椅', '藤器', '软装'] },
  { match: /[杯碗盘壶瓶]/, words: ['瓷器', '餐具', '茶具', '杂货', '日用'] },
  { match: /[花果豆米糖饼茶]/, words: ['炒货', '干货', '零食', '土产', '杂粮'] },
]
const GENERIC = ['杂货', '百货', '精品', '工艺', '日用', '小商品']

const STREETS = ['解放路', '人民路', '中山路', '建设路', '和平街', '胜利街', '新华路', '东风路', '跃进巷', '朝阳街', '工农路', '幸福里']

export type SubLine = 'none' | 'hours' | 'address' | 'phone'

export interface NameBook {
  subject: string
  /** Candidate names by length in characters. */
  byLength: Map<number, string[]>
}

function usable(font: GlyphFont, word: string) {
  return Array.from(word).every((char) => font.has(char))
}

/** Splits the words input: the first word is the subject, the rest are category words. */
export function parseWords(value: string) {
  return value
    .split(/[\s,，、;；/]+/)
    .map((word) => word.trim())
    .filter(Boolean)
}

/**
 * Every name the templates can make for a subject, grouped by length. Order is fixed, so a
 * draw in [0, 1) maps to the same name on every machine.
 */
export function buildNameBook(font: GlyphFont, subjectWord: string, extraWords: string[]): NameBook {
  const subject = Array.from(subjectWord).filter((char) => font.has(char)).slice(0, 4).join('') || '杂货'
  const categories = extraWords.length > 0 ? extraWords : (CATEGORIES.find((entry) => entry.match.test(subject))?.words ?? GENERIC)
  const cats = categories.map((word) => Array.from(word).slice(0, 4).join('')).filter((word) => word && word !== subject && usable(font, word))
  const words = cats.length > 0 ? cats : GENERIC

  const names = new Set<string>()
  const add = (name: string) => {
    if (usable(font, name)) names.add(name)
  }
  for (const f1 of SUFFIX_1) {
    add(subject + f1)
    for (const p2 of PREFIX_2) add(p2 + subject + f1)
    for (const p1 of PREFIX_1) add(p1 + subject + f1)
    for (const c of words) {
      add(c + f1)
      for (const p2 of PREFIX_2) add(p2 + c + f1)
      for (const s of SURNAME) add(`${s}记${c}${f1}`)
    }
  }
  for (const f2 of SUFFIX_2) {
    add(subject + f2)
    for (const p2 of PREFIX_2) add(p2 + subject + f2)
    for (const c of words) {
      add(c + f2)
      for (const p2 of PREFIX_2) add(p2 + c + f2)
      add(subject + c + f2)
    }
  }
  for (const f3 of SUFFIX_3) {
    add(subject + f3)
    for (const p2 of PREFIX_2) add(p2 + subject + f3)
    for (const c of words) add(c + f3)
  }
  for (const s of SURNAME) {
    add(`${s}记${subject}`)
    add(`${s}记${subject}${SUFFIX_1[0]}`)
  }

  const byLength = new Map<number, string[]>()
  for (const name of names) {
    const length = Array.from(name).length
    const list = byLength.get(length)
    if (list) list.push(name)
    else byLength.set(length, [name])
  }
  return { subject, byLength }
}

/**
 * Picks a name of `length` with draw `u`. A name already on the wall steps to the next one in
 * the list, so a repeat only nudges this board and the draw keeps its meaning for the rest.
 */
export function pickName(book: NameBook, length: number, u: number, used: Set<string>) {
  const list = book.byLength.get(length)
  if (!list || list.length === 0) return undefined
  const start = Math.min(list.length - 1, Math.floor(u * list.length))
  for (let step = 0; step < list.length; step += 1) {
    const name = list[(start + step) % list.length]
    if (!used.has(name)) return name
  }
  return list[start]
}

function digits(u: number, count: number) {
  // Spread one draw over several digits; good enough for decoration and stable per draw.
  let value = Math.floor(u * 10 ** count)
  let out = ''
  for (let i = 0; i < count; i += 1) {
    out = String(value % 10) + out
    value = Math.floor(value / 10)
  }
  return out
}

/**
 * The small line under a name. Phone numbers are always masked in the middle
 * (`TEL 138-****-2716`), so the wall never prints a callable number.
 */
export function subLineText(kind: SubLine, a: number, b: number) {
  if (kind === 'hours') {
    const open = 6 + Math.floor(a * 5)
    const close = 18 + Math.floor(b * 6)
    return `营业 ${String(open).padStart(2, '0')}:${a > 0.5 ? '30' : '00'}-${close}:00`
  }
  if (kind === 'address') {
    return `${STREETS[Math.floor(a * STREETS.length)]} ${1 + Math.floor(b * 288)} 号`
  }
  if (kind === 'phone') {
    const head = ['13', '15', '18', '17', '19'][Math.floor(a * 5)] + String(Math.floor(b * 10))
    return `TEL ${head}-****-${digits((a * 7.31 + b * 3.17) % 1, 4)}`
  }
  return ''
}
