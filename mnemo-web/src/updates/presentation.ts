import type { UpdateStatus } from "./types"

export type UpdateActionKind = "check" | "download" | "apply" | "open-releases"

export interface UpdateAction {
  kind: UpdateActionKind
  label: string
}

export interface UpdateNote {
  key: string
  params?: Record<string, string>
}

// Only one action applies at a time.
export function nextUpdateAction(status: UpdateStatus | null): UpdateAction {
  const check: UpdateAction = { kind: "check", label: "CheckNow" }
  if (!status) return check

  if (status.stage === "Ready") return { kind: "apply", label: "RestartToUpdate" }

  if (status.stage === "Available") {
    // Portable builds cannot install so they get the releases page instead of a failing button.
    return status.supportsInAppApply
      ? { kind: "download", label: "DownloadUpdate" }
      : { kind: "open-releases", label: "ViewOnGitHub" }
  }

  return check
}

// Stays shown once skipped so the choice reads back.
export function offersSkip(status: UpdateStatus | null): boolean {
  return status?.stage === "Available" && Boolean(status.availableVersion)
}

export function updateNote(status: UpdateStatus | null): UpdateNote | null {
  if (!status) return null

  switch (status.stage) {
    case "Available":
      return status.supportsInAppApply
        ? { key: "UpdateAvailableVersionFormat", params: { 0: status.availableVersion ?? "" } }
        : { key: "UpdateManualDownloadHint" }
    case "Downloading":
      return { key: "UpdateDownloadingFormat", params: { 0: String(status.downloadProgress) } }
    case "Ready":
      return { key: "UpdateReadyToInstall" }
    case "Failed":
      return { key: failureNote(status.error) }
  }

  // Failed, downloading and staged states take precedence over the channel note.
  if (status.awaitingChannelCatchUp) return { key: "UpdateChannelCatchUpNotice" }

  return status.stage === "UpToDate" ? { key: "UpdatesUpToDate" } : null
}

// The stage alone only says that something broke.
function failureNote(error: string | null): string {
  switch (error) {
    case "download_failed":
      return "UpdateDownloadFailed"
    case "apply_failed":
      return "UpdateApplyFailed"
    default:
      return "UpdateCheckFailed"
  }
}

// Stages also cover host work this window did not start. A download after a reload is one case.
export function isUpdateWorking(status: UpdateStatus | null, busy: boolean): boolean {
  return busy || status?.stage === "Checking" || status?.stage === "Downloading"
}
