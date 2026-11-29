import { useSyncExternalStore } from "react"

import { fontEpoch } from "./fonts"

export function useFontEpoch(): number {
  return useSyncExternalStore(fontEpoch.subscribe, fontEpoch.current)
}
