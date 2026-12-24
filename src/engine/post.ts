import type { PostAxis } from './types'

/**
 * Post-processing layer the tools draw over their art (film grain).
 * Returns SVG fragments: `defs` goes inside <defs>, `overlay` is drawn last.
 */
export function renderPost(post: Pick<PostAxis, 'strategy' | 'params'>, filterId: string, seed: number) {
  if (post.strategy !== 'grain') return { defs: '', overlay: '' }
  return {
    defs: `<filter id="${filterId}"><feTurbulence type="fractalNoise" baseFrequency="0.72" numOctaves="2" seed="${seed}" /><feColorMatrix type="saturate" values="0" /><feComponentTransfer><feFuncA type="table" tableValues="0 ${(post.params.intensity * 0.42).toFixed(3)}" /></feComponentTransfer></filter>`,
    overlay: `<rect width="100%" height="100%" filter="url(#${filterId})" opacity="1" style="mix-blend-mode:multiply" />`,
  }
}
