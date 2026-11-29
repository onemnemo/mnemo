import { createContext } from "react"

export interface TabStopStore {
  get: () => string | null | undefined
  set: (key: string | null) => void
  subscribe: (listener: () => void) => () => void
}

export function createTabStopStore(initial: string | null | undefined): TabStopStore {
  let tabKey = initial
  const listeners = new Set<() => void>()
  return {
    get: () => tabKey,
    set: (key) => {
      if (key === tabKey) return
      tabKey = key
      listeners.forEach((listener) => listener())
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

// Outside a tree every row is a Tab stop.
export const TabStopContext = createContext<TabStopStore>(createTabStopStore(undefined))
