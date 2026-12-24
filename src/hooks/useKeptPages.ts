import { useSyncExternalStore } from 'react'
import { keptPages, onPagesChange, type KeptPage } from '../lib/keptPages'

/** The pages this browser keeps, newest first, as they change. */
export function useKeptPages(): KeptPage[] {
  return useSyncExternalStore(onPagesChange, keptPages)
}
