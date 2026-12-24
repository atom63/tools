import { upgradeLegacyHash } from './routes'

/*
 * Links from before the router (`#tools/<id>`, `#posters`, `#index`) open the same page in the
 * router's form. Imported first in main.tsx, so this listener runs before the router's own: a
 * fragment change fires popstate, and the router then reads the upgraded address.
 */
function upgrade() {
  const next = upgradeLegacyHash(window.location.hash)
  if (next) window.history.replaceState(window.history.state, '', `#${next}`)
}

upgrade()
window.addEventListener('popstate', upgrade)
