/** The colours a tool paints with: one role per use. */
export interface PaletteAxis {
  roles: {
    background: string
    ink: string
    accent: string
    secondary?: string
  }
}

/** The post-processing pass drawn over a tool's art (film grain or nothing). */
export interface PostAxis {
  strategy: 'none' | 'grain' | 'duotone'
  params: {
    intensity: number
  }
}
