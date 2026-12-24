import { COMPACT_QUERY } from '../hooks/useCompact'

/*
 * Menus, sheets and dialogs open outside the screen's AppView, so the document says too that this is a phone:
 * they then take the design system's phone sizes like the screen under them.
 */
const compact = window.matchMedia(COMPACT_QUERY)

function follow() {
  if (compact.matches) document.documentElement.dataset.a63FormFactor = 'phone'
  else delete document.documentElement.dataset.a63FormFactor
}

follow()
compact.addEventListener('change', follow)
