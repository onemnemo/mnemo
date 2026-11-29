import { useSettingsStore } from "@/settings/store"
import type { SettingValue } from "@/settings/types"

export const ONBOARDING_COMPLETED_KEY = "Onboarding.Completed"

interface SettingsSnapshot {
  values: Record<string, SettingValue>
  loaded: boolean
  failed: boolean
}

// A snapshot that failed to read is not a fresh install.
export function needsOnboarding(snapshot: SettingsSnapshot): boolean {
  return snapshot.loaded && !snapshot.failed && snapshot.values[ONBOARDING_COMPLETED_KEY] !== true
}

export function useNeedsFirstRun(): boolean {
  return useSettingsStore(needsOnboarding)
}

export function completeOnboarding(): Promise<void> {
  return useSettingsStore.getState().setValue(ONBOARDING_COMPLETED_KEY, true)
}
