// What the sync page shows for a status: which step, and on the status card which tone, sentences
// and action. Pure, so every state is pinned by a test without rendering anything. Keys are in the
// Sync namespace.

import type { SyncPause, SyncSignInError, SyncStatus } from "./types"

/** One sentence. `plural` picks the One or Many key by `count`; `time` fills `{0}` with a relative time. */
export interface SyncCopy {
  key: string
  plural?: { one: string; many: string; count: number }
  params?: Record<string, string | number>
  time?: { at: string; direction: "past" | "future" }
}

export type SyncAction =
  | "syncNow"
  | "retry"
  | "resume"
  | "becomeNewDevice"
  | "connectGoogle"

/** The colour and glyph of the status card: up to date, working, waiting, failing, or asking. */
export type SyncTone = "ok" | "busy" | "off" | "err" | "conf" | "paused"

export interface SyncCard {
  tone: SyncTone
  title: SyncCopy
  detail: SyncCopy[]
  /** The one action the card carries beside its text. */
  action?: SyncAction
  /** A run is under way. */
  progress?: boolean
}

/** What the page asks for under the card: a passphrase, or a choice too long to sit beside a long sentence. */
export type SyncBelow = "unlock" | "addToLibrary" | "confirmDeletes"

export type SyncView =
  | { step: "message"; notice: SyncCopy }
  | { step: "choose"; notices: SyncCopy[] }
  | { step: "signingIn" }
  | { step: "create" }
  | { step: "join" }
  | { step: "cloudUnknown" }
  | {
      step: "on"
      card: SyncCard
      below?: SyncBelow
      /** The add to library choice counts the items it would add. */
      addItems?: number
      /** Devices whose changes could not be read. */
      quarantined: number
      /** Paused by the user, so the page offers Resume on the card and no Pause row. */
      userPaused: boolean
      /** Held by the host for a reason the user has to settle first, so there is no Pause row either. */
      held: boolean
    }

const SIGN_IN_ERROR_KEYS: Record<SyncSignInError, string> = {
  declined: "SignInDeclined",
  timedOut: "SignInTimedOut",
  scopeMissing: "SignInScopeMissing",
  failed: "SignInFailed",
}

/** True while sync is turned on for this library, whether it is running, paused or waiting to retry. */
export function syncTurnedOn(status: SyncStatus | null): boolean {
  return status !== null && ["idle", "syncing", "paused", "retrying"].includes(status.state)
}

/** True when the status leaves the page anything to show. */
export function syncAvailable(status: SyncStatus | null): boolean {
  return status !== null && status.availability !== "unsupported"
}

export function describeSync(status: SyncStatus): SyncView {
  if (status.availability === "notConfigured" || status.availability === "unsupported")
    return { step: "message", notice: { key: "NotConfigured" } }
  if (status.availability === "otherInstance") return { step: "message", notice: { key: "OtherInstance" } }

  switch (status.state) {
    case "signingIn":
      return { step: "signingIn" }
    case "off":
    case "needsSignIn":
      return {
        step: "choose",
        notices: [...(status.turnedOffReason === "restored" ? [{ key: "TurnedOffRestored" }] : []), ...signInError(status)],
      }
    case "needsLibrary":
      return status.cloud === "empty" ? { step: "create" } : status.cloud === "hasLibrary" ? { step: "join" } : { step: "cloudUnknown" }
    default:
      return onView(status)
  }
}

function signInError(status: SyncStatus): SyncCopy[] {
  return status.signInError ? [{ key: SIGN_IN_ERROR_KEYS[status.signInError] }] : []
}

function onView(status: SyncStatus): SyncView {
  const held = status.state === "paused" && status.pause != null
  const base = { step: "on" as const, quarantined: status.quarantinedDevices, userPaused: status.userPaused, held }
  if (status.state === "paused" && status.pause) {
    const { card, below, addItems } = pauseCard(status, status.pause)
    return { ...base, card, below, addItems }
  }
  return { ...base, card: runningCard(status) }
}

function lastSynced(status: SyncStatus): SyncCopy {
  return status.lastSyncedAt ? { key: "LastSynced", time: { at: status.lastSyncedAt, direction: "past" } } : { key: "NeverSynced" }
}

function runningCard(status: SyncStatus): SyncCard {
  if (status.userPaused) return { tone: "paused", title: { key: "StatusPaused" }, detail: [{ key: "PausedDetail" }], action: "resume" }

  if (status.state === "syncing") return { tone: "busy", title: { key: "Syncing" }, detail: [lastSynced(status)], progress: true }

  if (status.state === "retrying") {
    const code = status.error?.code
    if (code === "offline") return { tone: "off", title: { key: "StatusOffline" }, detail: [{ key: "OfflineDetail" }] }
    const when: SyncCopy = status.nextRetryAt
      ? { key: "RetryAt", time: { at: status.nextRetryAt, direction: "future" } }
      : { key: "RetrySoon" }
    return {
      tone: "err",
      title: { key: code === "internal" ? "StatusProblem" : "StatusUnreachable" },
      detail: [when],
      action: "retry",
    }
  }

  return { tone: "ok", title: { key: "StatusUpToDate" }, detail: [lastSynced(status)], action: "syncNow" }
}

function pauseCard(status: SyncStatus, pause: SyncPause): { card: SyncCard; below?: SyncBelow; addItems?: number } {
  const conf = (title: string, detail: SyncCopy[], action?: SyncAction): SyncCard => ({
    tone: "conf",
    title: { key: title },
    detail,
    action,
  })

  switch (pause.reason) {
    case "bulkDelete":
      return {
        card: conf("BulkDeleteTitle", [
          {
            key: "BulkDeleteBody",
            plural: { one: "BulkDeleteBodyOne", many: "BulkDeleteBodyMany", count: pause.count ?? 0 },
            params: { total: pause.total ?? pause.count ?? 0 },
          },
        ]),
        below: "confirmDeletes",
      }
    case "libraryChanged":
      return { card: conf("LibraryChangedTitle", [{ key: "LibraryChangedBody" }]), below: "addToLibrary", addItems: localItemTotal(pause.localItems) }
    case "libraryMissing":
      return { card: conf("LibraryMissingTitle", [{ key: "LibraryMissingBody" }]), below: "addToLibrary", addItems: localItemTotal(pause.localItems) }
    case "deviceIdentityConflict":
      return { card: conf("CopiedDeviceTitle", [{ key: "CopiedDeviceDetail" }], "becomeNewDevice") }
    case "storageFull":
      return { card: conf("StorageFullTitle", [{ key: "StorageFullDetail" }], "retry") }
    case "changesTooLarge":
      return { card: conf("ChangesTooLargeTitle", [{ key: "ChangesTooLargeDetail" }], "retry") }
    case "signedOut":
      return { card: conf("SignedOutTitle", [{ key: "SignedOutBody" }, ...signInError(status)], "connectGoogle") }
    case "passphraseNeeded":
      return { card: conf("PassphraseNeededTitle", [{ key: "PassphraseNeededBody" }]), below: "unlock" }
    case "cloudDamaged":
      return { card: { tone: "err", title: { key: "CloudDamagedTitle" }, detail: [{ key: "CloudDamagedDetail" }], action: "retry" } }
    case "databasesExist":
      return { card: conf("DatabasesExistTitle", [{ key: "DatabasesExistDetail" }], "retry") }
  }
}

function localItemTotal(items: SyncPause["localItems"]): number {
  if (typeof items === "number") return items
  if (!items) return 0
  return Object.values(items).reduce((sum, count) => sum + count, 0)
}

/** The host refuses a shorter one. No composition rules: length is what makes a passphrase strong. */
export const MIN_PASSPHRASE_LENGTH = 10

/** What a passphrase form's submit answers when the user backed out before anything was sent. */
export const NOT_SENT = Symbol("not sent")

/** The key of what is wrong with a new passphrase, or null when it can be sent. */
export function passphraseProblem(first: string, second: string): string | null {
  if (first.length < MIN_PASSPHRASE_LENGTH) return "PassphraseTooShort"
  if (first !== second) return "PassphraseMismatch"
  return null
}

/** "in 5 minutes", in the app language. A time already past reads as the smallest step ahead. */
export function formatUntil(at: string, now: number, locale: string): string {
  const seconds = Math.max(1, Math.round((new Date(at).getTime() - now) / 1000))
  let format: Intl.RelativeTimeFormat
  try {
    format = new Intl.RelativeTimeFormat(locale, { numeric: "auto" })
  } catch {
    format = new Intl.RelativeTimeFormat("en", { numeric: "auto" })
  }
  if (seconds < 60) return format.format(seconds, "second")
  if (seconds < 3600) return format.format(Math.round(seconds / 60), "minute")
  return format.format(Math.round(seconds / 3600), "hour")
}
