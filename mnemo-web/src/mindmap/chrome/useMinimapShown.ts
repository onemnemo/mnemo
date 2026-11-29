import { useSettingsStore, useSettingValue } from "@/settings/store"

export type MinimapMode = "On" | "Auto" | "Off"

const KEY = "Mindmap.MinimapVisibility"

export const NEXT_MODE: Record<MinimapMode, MinimapMode> = { On: "Auto", Auto: "Off", Off: "On" }

export function useMinimapShown(offScreen: boolean): {
  mode: MinimapMode
  shown: boolean
  setMode: (mode: MinimapMode) => void
} {
  const stored = useSettingValue(KEY, "Auto")
  const setValue = useSettingsStore((state) => state.setValue)
  const mode = modeOf(stored)
  return {
    mode,
    shown: mode === "On" || (mode === "Auto" && offScreen),
    setMode: (next) => void setValue(KEY, next),
  }
}

function modeOf(stored: unknown): MinimapMode {
  return stored === "On" || stored === "Off" ? stored : "Auto"
}

export function stepMinimapMode(): void {
  const { values, setValue } = useSettingsStore.getState()
  void setValue(KEY, NEXT_MODE[modeOf(values[KEY] ?? "Auto")])
}
