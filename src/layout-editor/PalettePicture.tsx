import type { CSSProperties } from 'react'
import type { ToolPalettePreset } from '../tools/types'

/** A palette on its own ground: ink, accent and secondary. */
export function PalettePicture({ roles: { background, ink, accent, secondary } }: Pick<ToolPalettePreset, 'roles'>) {
  return (
    // eslint-disable-next-line atom63/no-inline-style -- an artwork colour, as a custom property
    <span className="library-palette__ground" style={{ '--swatch': background } as CSSProperties}>
      {[ink, accent, secondary].map((color, index) => (
        // eslint-disable-next-line atom63/no-inline-style -- an artwork colour, as a custom property
        <span key={index} className="library-palette__ink" style={{ '--swatch': color } as CSSProperties} />
      ))}
    </span>
  )
}

/** A palette in a line of text: its ground, ink and accent. */
export function PaletteSwatch({ roles: { background, ink, accent } }: Pick<ToolPalettePreset, 'roles'>) {
  return (
    <span className="studio-swatch" aria-hidden>
      {[background, ink, accent].map((color, index) => (
        // eslint-disable-next-line atom63/no-inline-style -- an artwork colour, as a custom property
        <span key={index} style={{ '--swatch': color } as CSSProperties} />
      ))}
    </span>
  )
}
