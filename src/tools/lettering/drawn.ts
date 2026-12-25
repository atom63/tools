import type { Drawn } from './character'
import { disc, isClosed, outlineOf, polygon, type Cut, type Outline, type Point, type Turn } from './pen'
import type { Letter } from './word'

/*
 * Words drawn stroke by stroke. A stroke is its middle line as points; `~220` after a point rounds it by that outer
 * radius. After `@` come its ends (`h` level, `v` upright, `hv` the first and the last) and its own weight (`w120`).
 * `o x,y,r` is a disc, `d x,y,r` the upper half of one, `p` a polygon.
 */

interface DrawnWord {
  upright: number
  level: number
  gap: number
  /** Each character: how wide it is, and its strokes. */
  characters: [width: number, strokes: string][]
  /** Strokes in the second colour, from the first character's corner. */
  accent?: string
  /** Two characters a row, each row this high. */
  rows?: number
  cap?: number
  inner?: number
  /** How far the word leans, and how far it climbs. */
  lean?: number
  climb?: number
}

const DRAWN: Record<string, DrawnWord> = {
  大排档: {
    upright: 185, level: 154, gap: 44,
    characters: [
      [1000, '0,300 1000,300;500,0 500,817~430 0,817;500,0 500,817~430 1000,817'],
      [980, '0,270 350,270;0,545 350,545;205,0 205,817~185 30,817;545,0 545,900;765,0 765,900;385,180 545,180;385,450 545,450;385,720 545,720;765,180 980,180;765,450 980,450;765,720 980,720'],
      [1130, '0,270 410,270;205,0 205,900;190,320 58,592 @h w120;220,320 352,592 @h w120;800,0 800,325;530,40 595,295 @h w150;1070,40 1005,295 @h w150;460,430 1035,430~250 1035,823~250 460,823;460,626 1035,626'],
    ],
  },
  晚点再说: {
    upright: 110, level: 110, gap: 120, cap: 54, inner: 16,
    characters: [
      [870, '55,55~170 255,55~170 255,945~170 55,945~170 55,55~170;55,500 255,500;540,20 440,235;530,135 745,135~110 700,290;415,300~150 815,300~150 815,580~150 415,580~150 415,300~150;615,300 615,690~200 385,930;690,580 690,945~150 870,945~110 870,800'],
      [850, '425,0 425,320;425,165 740,165;70,320~190 780,320~190 780,640~190 70,640~190 70,320~190;o 70,900,72;o 307,900,72;o 543,900,72;o 780,900,72'],
      [850, '0,55 850,55;135,1000 135,270~230 715,270~230 715,945~130 560,945;425,55 425,740;135,500 715,500;0,740 850,740'],
      [900, 'o 95,90,72;0,310 150,310~110 150,945~120 290,945;470,0 540,210;790,0 720,210;400,275~160 860,275~160 860,550~160 400,550~160 400,275~160;545,550 545,720~180 340,930;715,550 715,945~150 905,945~110 905,800'],
    ],
  },
  山雨欲来: {
    upright: 150, level: 130, gap: 64,
    characters: [
      [900, '75,300 75,935 825,935 825,300;450,0 450,935'],
      [900, '0,65 900,65;75,1000 75,290 825,290 825,1000;450,65 450,1000'],
      [1010, '150,0 75,215 @h;350,0 425,215 @h;250,262 78,560 @h;250,262 422,560 @h;75,678 425,678 425,935 75,935 75,678;690,0 600,330 @h;660,200 935,200 895,420 @h;775,330 775,560 595,1000 @h;775,560 935,1000 @h'],
      [940, '0,225 940,225;200,320 290,480 @h w120;740,320 650,480 @h w120;0,575 940,575;470,0 470,1000;470,560 110,1000 @h;470,560 830,1000 @h'],
    ],
    accent: '1268,410 1184,575 @h w100;1644,410 1560,575 @h w100;1268,650 1184,815 @h w100;1644,650 1560,815 @h w100',
  },
  今晚不睡: {
    upright: 120, level: 110, gap: 70,
    characters: [
      [700, '350,0 65,680 @h;350,0 635,680 @h;225,560 475,560;60,830 610,830 330,1500 @h'],
      [830, '60,55 260,55 260,1445 60,1445 60,55;60,750 260,750;560,0 432,400 @h;520,190 750,190 710,400 @h;430,455 770,455 770,860 430,860 430,455;600,455 600,860 420,1500 @h;690,860 690,1445 830,1445'],
      [700, '0,55 700,55;430,55 60,900 @h;p 410,192 410,1500 290,1500 290,340;340,350 640,900 @h'],
      [900, '60,55 260,55 260,1445 60,1445 60,55;60,518 260,518;60,982 260,982;430,55 850,55;640,55 640,1445;370,330 910,330;370,705 910,705;370,1080 910,1080;480,200 480,1080;800,200 800,1080;430,1445 850,1445'],
    ],
  },
  临时起意: {
    upright: 146, level: 104, gap: 66, lean: 0.28,
    characters: [
      [1000, '75,95 75,860;255,0 255,1000;545,0 420,340 @h;470,190 1000,190;700,295 700,420;450,560 925,560 925,948 450,948 450,560;687,560 687,948'],
      [970, '75,52 345,52 345,948 75,948 75,52;75,500 345,500;460,270 970,270;815,0 815,948 620,948;580,430 580,600'],
      [1190, '70,150 540,150;305,0 305,365;0,365 590,365;335,365 335,948;335,610 560,610;105,480 105,948 1190,948;650,52 1110,52 1110,385 725,385 725,740 1115,740 1115,560'],
      [1080, '540,0 540,100;100,100 980,100;345,140 345,220;735,140 735,220;0,248 1080,248;225,392 855,392 855,668 225,668 225,392;225,530 855,530;75,770 75,1000;305,770 305,948 800,948 800,860;540,770 540,868;945,770 945,948'],
    ],
  },
  逆流而上: {
    upright: 140, level: 122, gap: 74, climb: 0.2,
    characters: [
      [1000, '60,40 150,200 @h;0,330 130,330 130,889;430,0 480,180 @h;850,0 800,180 @h;260,235 1000,235;330,330 330,530 945,530 945,330;640,235 640,530 500,775 @h'],
      [1000, '70,0 150,150 @h;50,250 130,400 @h;170,480 60,775 @h;640,0 640,185;270,185 1000,185;560,185 400,420 860,420 @h;760,280 900,480 @h w120;420,540 420,650 330,775 @h;640,540 640,775;850,540 850,714 1000,714'],
      [980, '0,60 980,60;490,60 490,280;70,775 70,280~230 910,280 910,775;350,280 350,775;630,280 630,775'],
      [700, '190,0 190,889;190,400 640,400;-3202,889 698,889'],
    ],
  },
  夏日限定: {
    upright: 125, level: 104, gap: 60, rows: 1210,
    characters: [
      [950, '0,55 950,55;475,55 475,200;190,225 760,225 760,630 190,630 190,225;190,360 760,360;190,495 760,495;420,640 60,880 @hv;300,790 860,790;690,790 30,1088 @hv;390,790 930,1088 @hv'],
      [950, '62,55 888,55~330 888,1095 62,1095 62,55;62,640 888,640'],
      [950, '62,0 62,1150;0,52 300,52 200,400 330,400 330,770 62,770;512,0 512,1095 700,1095;512,52 880,52~230 880,575 512,575;512,315 880,315;640,575 885,1150 @h;940,690 770,850 @v'],
      [950, '475,0 475,165;62,360 62,165 888,165~230 888,360;190,470 770,470;520,470 520,1095;520,740 840,740;250,620 60,1150 @h;200,830 330,1095 950,1095'],
    ],
    accent: 'd 1485,563,215',
  },
  慢半拍: {
    upright: 138, level: 96, gap: 64,
    characters: [
      [970, '180,0 180,1000;0,330 85,330;275,330 360,330;530,48 880,48 880,300 530,300 530,48;530,174 880,174;478,422 932,422 932,556 478,556 478,422;632,422 632,556 @w66;778,422 778,556 @w66;440,684 940,684;840,684 450,938 @hv;540,684 930,938 @hv'],
      [900, '170,40 250,290 @h;730,40 650,290 @h;50,350 850,350;450,0 450,488;0,640 900,640;519,515 519,1000'],
      [960, '0,250 390,250;0,600 390,600;235,0 235,948 50,948;710,0 670,230 @h;515,232 885,232 885,948 515,948 515,232;515,590 885,590'],
    ],
  },
}

/** The words there are drawings of. */
export const DRAWN_WORDS = Object.keys(DRAWN)

/** A drawn word's characters, how far it leans and how far it climbs; undefined when there is no drawing of it. */
export function drawnWord(words: string): { letters: Letter[]; lean: number; climb: number } | undefined {
  const word = DRAWN[words.replace(/\s/g, '')]
  if (!word) return undefined
  let x = 0
  const letters: Letter[] = word.characters.map(([width, strokes], i) => {
    const at: Point = word.rows ? [(i % 2) * (width + word.gap), Math.floor(i / 2) * word.rows] : [x, 0]
    x += width + word.gap
    return { drawn: strokesOf(strokes, word, at) }
  })
  if (word.accent) letters.push({ drawn: strokesOf(word.accent, word, [0, 0]), accent: true })
  return { letters, lean: word.lean ?? 0, climb: word.climb ?? 0 }
}

const numbers = (text: string) => text.split(',').map(Number)

function strokesOf(text: string, { upright, level, cap, inner = 0 }: DrawnWord, [left, top]: Point): Drawn[] {
  return text.split(';').map((item): Drawn => {
    const kind = item[0]
    if (kind === 'o' || kind === 'd') {
      const [x, y, r] = numbers(item.slice(1))
      const round = disc([x + left, y + top], r)
      return { outlines: kind === 'o' ? round : [upperHalf(round[0])] }
    }
    if (kind === 'p') return { outlines: polygon(item.slice(1).trim().split(' ').map((point): Point => [numbers(point)[0] + left, numbers(point)[1] + top])) }
    const [line, how = ''] = item.split('@')
    const turns = new Map<number, Turn>()
    const bone = line.trim().split(' ').map((node, i): Point => {
      const [point, radius] = node.split('~')
      if (radius) turns.set(i, { kind: 'round', radius: Number(radius) })
      const [x, y] = numbers(point)
      return [x + left, y + top]
    })
    // A loop ends where it starts, so the turn there is one.
    const start = turns.get(bone.length - 1)
    if (isClosed(bone) && start) turns.set(0, start)
    const own = /w(\d+)/.exec(how)
    const weight = own ? Number(own[1]) : upright
    const [first = '', last = first] = (/\b[hv]+\b/.exec(how)?.[0] ?? '').split('')
    const cut = (letter: string): Cut => (letter === 'h' ? 'level' : letter === 'v' ? 'upright' : cap ? 'square' : 'axis')
    const stroke = { bone, upright: weight, level: own ? (weight * level) / upright : level, turns, cuts: [cut(first), cut(last)] as [Cut, Cut], reach: [false, false] as [boolean, boolean], inner, cap }
    return { outlines: outlineOf(stroke), stroke }
  })
}

/** A disc's upper half: its last two quarters, closed by a level line. */
const upperHalf = ({ sides }: Outline): Outline => {
  const [, left, ...upper] = sides
  const start = left.points[left.points.length - 1]
  return { start, sides: [...upper, { to: 'L', points: [start] }] }
}
