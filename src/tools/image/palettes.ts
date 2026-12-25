import { atom63Palettes } from '../ds/palettes'
import type { ToolPalettePreset } from '../types'

/**
 * Schemes measured on layout references (k-means in OKLab). The largest area is the ground, the colour of
 * the type is the ink, a second measured colour is the accent. Only schemes whose ink stands 4.5:1 on the
 * ground are here (the layout bench holds every palette to it); the references also use weaker pairs.
 */
export const referencePalettes: ToolPalettePreset[] = [
  { id: 'ref-black-white', label: '黑底 · 白字 Black & White', roles: { background: '#000000', ink: '#e8e8e8', accent: '#d6d020', secondary: '#be99bc' } },
  { id: 'ref-forest-lemon', label: '墨绿底 · 柠檬黄字 Forest & Lemon', roles: { background: '#071601', ink: '#efe314', accent: '#e8e8e8', secondary: '#aec684' } },
  { id: 'ref-lemon-black', label: '柠檬黄底 · 黑字 Lemon & Black', roles: { background: '#fcf012', ink: '#090805', accent: '#090805', secondary: '#514d46' } },
  { id: 'ref-pink-black', label: '粉底 · 黑字 Pink & Black', roles: { background: '#fa53c6', ink: '#010101', accent: '#010101', secondary: '#f5e0f5' } },
  { id: 'ref-royal-white', label: '宝蓝底 · 白字 Royal Blue & White', roles: { background: '#0616e4', ink: '#fafafb', accent: '#fafafb', secondary: '#6c9eee' } },
  { id: 'ref-green-black', label: '绿底 · 黑字 Green & Black', roles: { background: '#03b83b', ink: '#251d1e', accent: '#251d1e', secondary: '#fcf210' } },
  { id: 'ref-violet-white', label: '紫底 · 白字 Violet & White', roles: { background: '#6836d6', ink: '#e1eeef', accent: '#e1eeef', secondary: '#0c9351' } },
  { id: 'ref-black-pink', label: '黑底 · 粉字 Black & Pink', roles: { background: '#000000', ink: '#e54688', accent: '#e54688', secondary: '#e8e8e8' } },
  { id: 'ref-black-yellow-orange', label: '黑底 · 黄字 · 橙 Black, Yellow & Orange', roles: { background: '#000000', ink: '#fbdf4d', accent: '#e76409', secondary: '#d1dcec' } },
  { id: 'ref-white-red', label: '白底 · 红字 White & Red', roles: { background: '#fdfdfd', ink: '#e40516', accent: '#e40516', secondary: '#241615' } },
  { id: 'ref-cream-blue', label: '米底 · 蓝字 Cream & Blue', roles: { background: '#ede8d7', ink: '#134097', accent: '#134097', secondary: '#e55830' } },
  { id: 'ref-white-violet-pink', label: '白底 · 紫字 · 粉红 White, Violet & Pink', roles: { background: '#fefefe', ink: '#7b41bc', accent: '#fa4670', secondary: '#1077c5' } },
  { id: 'ref-grey-black', label: '浅灰底 · 黑字 Grey & Black', roles: { background: '#e7e7e7', ink: '#3c3537', accent: '#cc63a2', secondary: '#4997b0' } },
  // Display schemes: the ink reads at 3:1 to 4.5:1 on the ground (large type); the layout layer sets small
  // text in readableInk(), the same hue taken to 4.5:1.
  { id: 'ref-rose-cream', label: '玫红底 · 米白字 Rose & Cream', roles: { background: '#ef3795', ink: '#f1e7dc', accent: '#241615', secondary: '#f1e7dc' } },
  { id: 'ref-magenta-black', label: '洋红底 · 黑字 Magenta & Black', roles: { background: '#e7175d', ink: '#241615', accent: '#f1e7dc', secondary: '#241615' } },
  { id: 'ref-green-yellow', label: '绿底 · 黄字 Green & Yellow', roles: { background: '#0a845d', ink: '#fcf210', accent: '#fefefe', secondary: '#fcf210' } },
  { id: 'ref-orange-black', label: '橙红底 · 黑字 Orange & Black', roles: { background: '#e55830', ink: '#11231e', accent: '#fefefe', secondary: '#11231e' } },
  { id: 'ref-grey-red', label: '浅灰底 · 红字 Grey & Red', roles: { background: '#e6e4e1', ink: '#de3232', accent: '#3c3537', secondary: '#de3232' } },
  { id: 'ref-grey-blue', label: '浅灰底 · 蓝字 Grey & Blue', roles: { background: '#e5e7e7', ink: '#406eb3', accent: '#3c3537', secondary: '#406eb3' } },
  // The small text's wine red is the ink, the magenta of its title the accent
  { id: 'ref-grey-wine-magenta', label: '灰底 · 酒红字 · 洋红 Grey, Wine & Magenta', roles: { background: '#c7c9c4', ink: '#641d31', accent: '#d72c60', secondary: '#641d31' } },
]

/**
 * Palettes for photo tools. The subject keeps its own colours, so these only set the
 * ground, the ink used for overlays, and an accent for labels.
 */
export const photoPalettes: ToolPalettePreset[] = [
  {
    id: 'signal-green',
    label: '荧光绿 · 黑 Signal Green',
    roles: { background: '#16E04A', ink: '#050505', accent: '#050505', secondary: '#FFFFFF' },
  },
  {
    id: 'plain-black',
    label: '白底 · 黑字 Plain Black',
    roles: { background: '#FFFFFF', ink: '#050505', accent: '#050505', secondary: '#16E04A' },
  },
  {
    id: 'black-signal',
    label: '黑底 · 荧光绿 Black & Signal Green',
    roles: { background: '#050505', ink: '#16E04A', accent: '#16E04A', secondary: '#FFFFFF' },
  },
  {
    id: 'studio-white',
    label: '白底 Studio White',
    roles: { background: '#F7F6F2', ink: '#16181B', accent: '#E0482B', secondary: '#9AA0A6' },
  },
  {
    id: 'paper-moss',
    label: '纸本 · 苔绿 Paper Moss',
    roles: { background: '#EEE6D6', ink: '#1F3326', accent: '#C8892B', secondary: '#7C8F6A' },
  },
  {
    id: 'night-brass',
    label: '夜墨 · 黄铜 Night Brass',
    roles: { background: '#15181C', ink: '#E9E1CF', accent: '#D6A63E', secondary: '#5F6B73' },
  },
  {
    id: 'signal-blue',
    label: '信号蓝 Signal Blue',
    roles: { background: '#2B4BD8', ink: '#F4F1EA', accent: '#FFB23F', secondary: '#9DB0F5' },
  },
  ...referencePalettes,
  ...atom63Palettes,
]
