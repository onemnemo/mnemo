import type { SettingValue } from "@/settings/types"
import { UpdateChannel, type UpdateChannelName } from "@/updates/types"

import { baseVersion } from "./highlights"

/** The base version whose dialog has been closed on this machine. */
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
  /** Setup was still to run when the settings first loaded, so this is a new install. */
  freshInstall: boolean
  /** The beta notice is due on this launch and goes first. */
  betaNoticeDue: boolean
}

/**
 * What this launch does about the dialog.
 *
 * "wait" means the inputs are not in yet. "defer" leaves the version unseen without opening
 * anything, so the beta notice can have this launch and the dialog the next. "record" marks the
 * version seen with nothing to show.
 */
export type LaunchDecision = "wait" | "defer" | "skip" | "record" | "show"

export function decideWhatsNew({ settings, build, hasHighlights, freshInstall, betaNoticeDue }: LaunchInput): LaunchDecision {
  if (!settings.loaded || settings.failed || !build || !build.version) return "wait"

  const seen = settings.values[WHATS_NEW_SEEN_VERSION_KEY]
  const current = baseVersion(build.version)
  // Going back to an older build and forward again must not repeat a dialog already seen.
  if (typeof seen === "string" && seen !== "" && compareVersions(current, seen) <= 0) return "skip"

  // A new install has nothing to compare against. A profile that finished setup but has no marker
  // predates the setting, and is an update.
  if (freshInstall) return "record"
  if (build.runningChannel === UpdateChannel.Nightly) return "record"
  if (betaNoticeDue) return "defer"
  if (settings.values[SHOW_WHATS_NEW_KEY] === false) return "record"
  return hasHighlights ? "show" : "record"
}

/** Orders two base versions by their numeric parts. A part that is not a number counts as zero. */
export function compareVersions(a: string, b: string): number {
  const left = a.split(".").map((n) => Number.parseInt(n, 10) || 0)
  const right = b.split(".").map((n) => Number.parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0)
    if (diff !== 0) return Math.sign(diff)
  }
  return 0
}
