import { useEffect, useLayoutEffect, useRef } from 'react'

export interface StudioShortcuts {
  /** Space */
  playToggle: () => void
  /** Shift+K: key every animated track at the playhead. */
  keyAll: () => void
  /** I / O: loop range start / end at the playhead. */
  loopMark: (edge: 'start' | 'end') => void
}

/** Elements that use the key themselves: typing, menus, sliders, buttons (Space presses them). */
const OWNS_KEYS = 'input, textarea, select, button, a[href], [contenteditable=""], [contenteditable="true"], [role="slider"], [role="combobox"], [role="listbox"], [role="menu"], [role="option"], [role="tab"], [role="dialog"] *'

/**
 * The editor's keyboard shortcuts, as in a timeline editor: Space plays and pauses, Shift+K keys
 * the animated tracks at the playhead, I and O set the loop range.
 * A key goes to the focused control first: shortcuts fire only when nothing that takes the key
 * has focus, and never with Ctrl, Cmd or Alt held.
 */
export function useStudioShortcuts(enabled: boolean, shortcuts: StudioShortcuts) {
  const ref = useRef(shortcuts)
  useLayoutEffect(() => {
    ref.current = shortcuts
  })

  useEffect(() => {
    if (!enabled) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return
      const target = event.target instanceof Element ? event.target : undefined
      if (target?.closest(OWNS_KEYS)) return
      const actions = ref.current
      const key = event.key.toLowerCase()
      const run =
        event.key === ' '
          ? actions.playToggle
          : key === 'k' && event.shiftKey
            ? actions.keyAll
            : key === 'i' && !event.shiftKey
              ? () => actions.loopMark('start')
              : key === 'o' && !event.shiftKey
                ? () => actions.loopMark('end')
                : undefined
      if (!run) return
      event.preventDefault()
      run()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [enabled])
}
