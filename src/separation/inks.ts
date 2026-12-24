/*
 * Riso inks and papers for spot separation. Ink colours are the published Riso colours as collected on
 * stencil.wiki (also in the `risoinks` R package).
 */

export interface RisoInk {
  id: string
  hex: string
}

export const RISO_INKS: readonly RisoInk[] = [
  { id: 'black', hex: '#000000' },
  { id: 'blue', hex: '#0078BF' },
  { id: 'medium-blue', hex: '#3255A4' },
  { id: 'federal-blue', hex: '#3D5588' },
  { id: 'aqua', hex: '#5EC8E5' },
  { id: 'teal', hex: '#00838A' },
  { id: 'green', hex: '#00A95C' },
  { id: 'hunter-green', hex: '#407060' },
  { id: 'fluorescent-pink', hex: '#FF48B0' },
  { id: 'bright-red', hex: '#F15060' },
  { id: 'red', hex: '#FF665E' },
  { id: 'orange', hex: '#FF6C2F' },
  { id: 'fluorescent-orange', hex: '#FF7477' },
  { id: 'yellow', hex: '#FFE800' },
  { id: 'purple', hex: '#765BA7' },
  { id: 'burgundy', hex: '#914E72' },
  { id: 'flat-gold', hex: '#BB8B41' },
  { id: 'light-gray', hex: '#88898A' },
]

export const PAPERS = [
  { id: 'natural', hex: '#F2EEE3' },
  { id: 'white', hex: '#FFFFFF' },
] as const
