/** The pages to start from, by the id their address names. What is on them is in `layout-editor/samples.ts`. */
export const PAGE_SAMPLES = ['lamp', 'folded', 'sheets'] as const
export type PageSample = (typeof PAGE_SAMPLES)[number]

export const isPageSample = (id: unknown): id is PageSample => PAGE_SAMPLES.some((sample) => sample === id)
