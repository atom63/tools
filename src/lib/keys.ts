/** ⌘ on Apple keyboards, Ctrl elsewhere: a hint shows the key the reader will press. */
export function modifierLabel() {
  return typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl '
}
