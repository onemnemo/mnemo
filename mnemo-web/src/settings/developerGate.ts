import { useRef } from "react"

import { useSettingsStore } from "./store"

const TAPS_REQUIRED = 7
const TAP_WINDOW_MS = 2000

export function useDeveloperGateTap(): () => void {
  const taps = useRef(0)
  const last = useRef(0)
  const setValue = useSettingsStore((s) => s.setValue)
  const unlocked = useSettingsStore((s) => s.values["App.DeveloperModeGateUnlocked"] === true)

  return () => {
    if (unlocked) return

    const now = Date.now()
    taps.current = now - last.current > TAP_WINDOW_MS ? 1 : taps.current + 1
    last.current = now

    if (taps.current < TAPS_REQUIRED) return

    taps.current = 0
    void setValue("App.DeveloperModeGateUnlocked", true)
  }
}
