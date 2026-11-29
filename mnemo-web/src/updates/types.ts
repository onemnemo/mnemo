// Mirrors Mnemo.Host/Updates/UpdateCoordinator.cs.

// Serialized by name so these strings are the contract.
export type UpdateStage =
  | "Idle"
  | "Checking"
  | "UpToDate"
  | "Available"
  | "Downloading"
  | "Ready"
  | "Failed"

export const UpdateChannel = {
  Stable: "stable",
  Beta: "beta",
  Nightly: "nightly",
} as const

export type UpdateChannelName = (typeof UpdateChannel)[keyof typeof UpdateChannel]

// Every endpoint and push answers with the whole state rather than a delta.
export interface UpdateStatus {
  stage: UpdateStage
  version: string
  channel: UpdateChannelName
  runningChannel: UpdateChannelName
  supportsInAppApply: boolean
  // Not the same as being up to date.
  awaitingChannelCatchUp: boolean
  lastCheckedUtc: string | null
  availableVersion: string | null
  releaseNotesMarkdown: string | null
  downloadProgress: number
  // The host decides since the answer is stored outside this window.
  shouldPrompt: boolean
  skipped: boolean
  // A code not a sentence so the UI holds the wording.
  error: string | null
}

export interface UpdateLaunchNotice {
  updatedToVersion: string | null
}
