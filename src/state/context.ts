import { createContext, useContext } from 'react'
import type { AppStateAPI } from './appState'

export const AppStateContext = createContext<AppStateAPI | null>(null)

export function useAppState(): AppStateAPI {
  const ctx = useContext(AppStateContext)
  if (!ctx) {
    throw new Error('useAppState must be used within AppStateProvider')
  }
  return ctx
}
