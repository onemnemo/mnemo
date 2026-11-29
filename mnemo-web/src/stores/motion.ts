import { create } from "zustand"

import { putSettingValue } from "@/settings/api"

// "system" removes data-motion so the media query decides.
export type MotionPreference = "system" | "full" | "reduced"

const SETTING_KEY = "App.ReduceMotion"

// Read by the inline script in index.html before first paint.
const PAINT_HINT_KEY = "mnemo.motion"

export const DEFAULT_MOTION: MotionPreference = "system"

function applyMotion(preference: MotionPreference): void {
  const root = document.documentElement
  if (preference === "system") root.removeAttribute("data-motion")
  else root.setAttribute("data-motion", preference)

  try {
    if (preference === "system") localStorage.removeItem(PAINT_HINT_KEY)
    else localStorage.setItem(PAINT_HINT_KEY, preference)
  } catch {
    // Non-fatal so the preference still applies for this session.
  }
}

export function resolveMotionPreference(value: string | null | undefined): MotionPreference {
  return value === "full" || value === "reduced" ? value : DEFAULT_MOTION
}

interface MotionState {
  preference: MotionPreference
  // Applies without writing back. Used at startup.
  hydrate: (preference: MotionPreference) => void
  set: (preference: MotionPreference) => void
}

export const useMotionStore = create<MotionState>((set) => ({
  preference: DEFAULT_MOTION,
  hydrate: (preference) => {
    applyMotion(preference)
    set({ preference })
  },
  set: (preference) => {
    applyMotion(preference)
    set({ preference })
    // Not awaited since the DOM already shows the change.
    void putSettingValue(SETTING_KEY, preference)
  },
}))
