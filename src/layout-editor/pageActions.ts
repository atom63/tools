/** What can be done with the pages themselves, by id. */
export interface PageActions {
  create: () => void
  show: (id: string) => void
  rename: (id: string) => void
  copy: (id: string) => void
  remove: (id: string) => void
}
