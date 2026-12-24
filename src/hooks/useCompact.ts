import { useMediaQuery } from './useMediaQuery'

/** Phone widths get the app-style shell; wider windows keep the desktop columns. */
export const COMPACT_QUERY = '(max-width: 760px)'

/** True on a phone-width window; follows rotation and window resizes. */
export function useCompact() {
  return useMediaQuery(COMPACT_QUERY)
}
