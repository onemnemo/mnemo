import type { SettingValue } from "@/settings/types"
import { UpdateChannel, type UpdateChannelName } from "@/updates/types"

import { baseVersion } from "./changelog"

export const WHATS_NEW_SEEN_VERSION_KEY = "App.WhatsNewSeenVersion"
export const SHOW_WHATS_NEW_KEY = "Updates.ShowWhatsNew"

interface SettingsSnapshot {
  values: Record<string, SettingValue>
  loaded: boolean
  failed: boolean
}

export interface LaunchInput {
  settings: SettingsSnapshot
  build: { version: string; runningChannel: UpdateChannelName } | null
  hasHighlights: boolean
  freshInstall: boolean
  betaNoticeDue: boolean
}

// Defer leaves the version unseen so the beta notice can go first.
export type LaunchDecision = "wait" | "defer" | "skip" | "record" | "show"

export function decideWhatsNew({ settings, build, hasHighlights, freshInstall, betaNoticeDue }: LaunchInput): LaunchDecision {
  if (!settings.loaded || settings.failed || !build || !build.version) return "wait"

  const seen = settings.values[WHATS_NEW_SEEN_VERSION_KEY]
  const current = baseVersion(build.version)
  // Going back to an older build and forward again must not repeat a dialog already seen.
  if (typeof seen === "string" && seen !== "" && compareVersions(current, seen) <= 0) return "skip"

  // A profile with setup done but no marker predates the setting so it is an update.
  if (freshInstall) return "record"
  if (build.runningChannel === UpdateChannel.Nightly) return "record"
  if (betaNoticeDue) return "defer"
  if (settings.values[SHOW_WHATS_NEW_KEY] === false) return "record"
  return hasHighlights ? "show" : "record"
}

export function compareVersions(a: string, b: string): number {
  const left = a.split(".").map((n) => Number.parseInt(n, 10) || 0)
  const right = b.split(".").map((n) => Number.parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0)
    if (diff !== 0) return Math.sign(diff)
  }
  return 0
}
