// Sync as the host describes it. Mirrors Mnemo.Host/Sync/SyncStatus.cs; the strings are the contract.

export type SyncAvailability = "ready" | "unsupported" | "notConfigured" | "otherInstance"

export type SyncState =
  | "off"
  | "signingIn"
  | "needsSignIn"
  | "needsLibrary"
  | "idle"
  | "syncing"
  | "paused"
  | "retrying"

export type SyncCloud = "unknown" | "empty" | "hasLibrary"

export type SyncSignInError = "declined" | "timedOut" | "scopeMissing" | "failed"

export type SyncPauseReason =
  | "bulkDelete"
  | "libraryChanged"
  | "libraryMissing"
  | "deviceIdentityConflict"
  | "storageFull"
  | "changesTooLarge"
  | "signedOut"
  | "passphraseNeeded"
  | "cloudDamaged"
  | "databasesExist"

export interface SyncPause {
  reason: SyncPauseReason
  kind?: string | null
  count?: number | null
  total?: number | null
  /** This device's item count per kind, for the choice to add them to a different library. */
  localItems?: Record<string, number> | number | null
}

export interface SyncRunCounts {
  emitted: number
  fetched: number
  applied: number
  merged: number
  pending: number
  quarantined: number
  failed: number
  blobsUploaded: number
  blobsDownloaded: number
  blobsWanted: number
}

export type SyncErrorCode = "offline" | "rateLimited" | "transient" | "internal"

/** The whole sync state. Every route and every `sync-status` push carries one of these. */
export interface SyncStatus {
  /**
   * Raised by the host on every change. A route answer and a push can cross on the way here, so
   * the client keeps whichever is newer rather than whichever arrived last.
   */
  revision: number
  availability: SyncAvailability
  state: SyncState
  account: { connected: boolean }
  cloud: SyncCloud
  signInError?: SyncSignInError | null
  lastSyncedAt?: string | null
  nextRetryAt?: string | null
  userPaused: boolean
  turnedOffReason?: "restored" | null
  pause?: SyncPause | null
  lastRun?: SyncRunCounts | null
  error?: { code: SyncErrorCode } | null
  quarantinedDevices: number
}

export type SyncEnableMode = "create" | "join"

export type SyncResolveAction =
  | "confirmDeletes"
  | "unlock"
  | "addToLibrary"
  | "replaceCloudLibrary"
  | "becomeNewDevice"
  | "retryQuarantined"

export interface SyncResolveRequest {
  action: SyncResolveAction
  passphrase?: string
  /** Set only by the destructive confirm button of the replace flow. */
  confirm?: boolean
}

export type SyncNudgeReason = "focus" | "online"

/** Whether the window shows. The host looks for other devices' edits more often while it does. */
export type SyncVisibility = "visible" | "hidden"
