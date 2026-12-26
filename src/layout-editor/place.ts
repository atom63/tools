import type { CSSProperties } from 'react'

/** Where something is along the loop, and how much of it it takes, as the custom properties its style reads. */
export const placeAt = (share: number, size?: number) => ({ '--at': `${share * 100}%`, ...(size === undefined ? {} : { '--size': `${size * 100}%` }) }) as CSSProperties
