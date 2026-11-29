import { needsOnboarding } from "@/onboarding/first-run"
import { useSettingsStore } from "@/settings/store"
import type { SettingValue } from "@/settings/types"
import { UpdateChannel, type UpdateChannelName } from "@/updates/types"

// Stores the exact running version so each build shows the notice once.
export const BETA_NOTICE_SEEN_VERSION_KEY = "App.BetaNoticeSeenVersion"

interface SettingsSnapshot {
  values: Record<string, SettingValue>
  loaded: boolean
  failed: boolean
}

export interface RunningBuild {
  version: string
  runningChannel: UpdateChannelName
}

// The running build decides, not the track the user picked.
export function needsBetaNotice(settings: SettingsSnapshot, build: RunningBuild | null): boolean {
  if (!settings.loaded || settings.failed || needsOnboarding(settings)) return false
  if (!build || !build.version || build.runningChannel !== UpdateChannel.Beta) return false
  return settings.values[BETA_NOTICE_SEEN_VERSION_KEY] !== build.version
}

// The write is optimistic and rolls back on failure.
export function acknowledgeBetaNotice(version: string): Promise<void> {
  return useSettingsStore.getState().setValue(BETA_NOTICE_SEEN_VERSION_KEY, version)
}
