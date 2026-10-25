// What the sync page shows for a status: which panel, which sentences and which buttons. Pure, so
// every state is pinned by a test without rendering anything. Keys are in the Sync namespace.

import type { SyncPause, SyncSignInError, SyncStatus } from "./types"

/** One sentence. `plural` picks the One or Many key by `count`; `time` fills `{0}` with a relative time. */
export interface SyncCopy {
  key: string
  plural?: { one: string; many: string; count: number }
  params?: Record<string, string | number>
  time?: { at: string; direction: "past" | "future" }
}

export type SyncAction =
  | "connectGoogle"
  | "cancelSignIn"
  | "probe"
  | "syncNow"
  | "pause"
  | "resume"
  | "disconnectGoogle"
  | "turnOff"
  | "confirmDeletes"
  | "addToLibrary"
  | "disconnect"
  | "becomeNewDevice"
  | "retryQuarantined"
  | "forgotPassphrase"

/** A passphrase form the panel carries, if any. */
export type SyncForm = "create" | "join" | "unlock"

export type SyncPanelView = "message" | "setup" | "status" | "attention"

export interface SyncPanel {
  view: SyncPanelView
  title?: string
  body: SyncCopy[]
  actions: SyncAction[]
  form?: SyncForm
  /** Shown under the main panel while sync is linked: devices whose changes could not be read. */
  quarantined?: number
  /** The add to library choice counts the items it would add. */
  addItems?: number
  /** A run is under way. */
  spinning?: boolean
}

const SIGN_IN_ERROR_KEYS: Record<SyncSignInError, string> = {
  declined: "SignInDeclined",
  timedOut: "SignInTimedOut",
  scopeMissing: "SignInScopeMissing",
  failed: "SignInFailed",
}

/** True when the status leaves the page anything to show. */
export function syncAvailable(status: SyncStatus | null): boolean {
  return status !== null && status.availability !== "unsupported"
}

export function describeSync(status: SyncStatus): SyncPanel {
  if (status.availability === "notConfigured" || status.availability === "unsupported")
    return message("NotConfigured")
  if (status.availability === "otherInstance") return message("OtherInstance")

  switch (status.state) {
    case "signingIn":
      return { view: "setup", body: [{ key: "SigningIn" }], actions: ["cancelSignIn"] }
    case "off":
    case "needsSignIn":
      return offPanel(status)
    case "needsLibrary":
      return libraryPanel(status)
    case "paused":
      if (status.pause) return withQuarantine(status, pausePanel(status, status.pause))
      return withQuarantine(status, runningPanel(status))
    default:
      return withQuarantine(status, runningPanel(status))
  }
}

function message(key: string): SyncPanel {
  return { view: "message", body: [{ key }], actions: [] }
}

function signInError(status: SyncStatus): SyncCopy[] {
  return status.signInError ? [{ key: SIGN_IN_ERROR_KEYS[status.signInError] }] : []
}

function offPanel(status: SyncStatus): SyncPanel {
  const restored = status.turnedOffReason === "restored" ? [{ key: "TurnedOffRestored" }] : []
  return {
    view: "setup",
    title: "OffTitle",
    body: [{ key: "OffBody" }, ...restored, ...signInError(status)],
    actions: ["connectGoogle"],
  }
}

function libraryPanel(status: SyncStatus): SyncPanel {
  switch (status.cloud) {
    case "empty":
      return {
        view: "setup",
        title: "CreateTitle",
        body: [{ key: "PassphraseWarning" }],
        actions: ["disconnectGoogle"],
        form: "create",
      }
    case "hasLibrary":
      return {
        view: "setup",
        title: "JoinTitle",
        body: [{ key: "JoinBody" }],
        actions: ["forgotPassphrase", "disconnectGoogle"],
        form: "join",
      }
    default:
      return { view: "setup", body: [{ key: "CloudUnknown" }], actions: ["probe", "disconnectGoogle"] }
  }
}

function pausePanel(status: SyncStatus, pause: SyncPause): SyncPanel {
  const attention = (body: SyncCopy[], actions: SyncAction[], extra: Partial<SyncPanel> = {}): SyncPanel => ({
    view: "attention",
    body,
    actions,
    ...extra,
  })

  switch (pause.reason) {
    case "bulkDelete":
      return attention(
        [
          {
            key: "BulkDeleteBody",
            plural: { one: "BulkDeleteBodyOne", many: "BulkDeleteBodyMany", count: pause.count ?? 0 },
            params: { total: pause.total ?? pause.count ?? 0 },
          },
        ],
        ["confirmDeletes"],
        { title: "BulkDeleteTitle" },
      )
    case "libraryChanged":
    case "libraryMissing":
      return attention(
        [{ key: pause.reason === "libraryChanged" ? "LibraryChangedBody" : "LibraryMissingBody" }],
        ["addToLibrary", "disconnect"],
        { addItems: localItemTotal(pause.localItems) },
      )
    case "deviceIdentityConflict":
      return attention([{ key: "CopiedDeviceBody" }], ["becomeNewDevice"])
    case "storageFull":
      return attention([{ key: "StorageFullBody" }], ["syncNow"])
    case "changesTooLarge":
      return attention([{ key: "ChangesTooLargeBody" }], ["syncNow"])
    case "signedOut":
      return attention([{ key: "SignedOutBody" }, ...signInError(status)], ["connectGoogle"])
    case "passphraseNeeded":
      return attention([{ key: "PassphraseNeededBody" }], ["forgotPassphrase", "turnOff"], { form: "unlock" })
    case "cloudDamaged":
      return attention([{ key: "CloudDamagedBody" }], ["syncNow", "turnOff"])
  }
}

function localItemTotal(items: SyncPause["localItems"]): number {
  if (typeof items === "number") return items
  if (!items) return 0
  return Object.values(items).reduce((sum, count) => sum + count, 0)
}

function runningPanel(status: SyncStatus): SyncPanel {
  if (status.userPaused) return { view: "status", body: [{ key: "UserPaused" }], actions: ["resume", "turnOff"] }

  if (status.state === "syncing") return { view: "status", body: [{ key: "Syncing" }], actions: ["pause"], spinning: true }

  if (status.state === "retrying") {
    const code = status.error?.code
    if (code === "offline") return { view: "status", body: [{ key: "RetryOffline" }], actions: ["syncNow"] }
    const internal = code === "internal"
    const body: SyncCopy = status.nextRetryAt
      ? { key: internal ? "RetryInternal" : "RetryLater", time: { at: status.nextRetryAt, direction: "future" } }
      : { key: internal ? "RetryInternalSoon" : "RetryLaterSoon" }
    return { view: "status", body: [body], actions: ["syncNow"] }
  }

  const synced: SyncCopy = status.lastSyncedAt
    ? { key: "LastSynced", time: { at: status.lastSyncedAt, direction: "past" } }
    : { key: "NeverSynced" }
  return { view: "status", body: [synced], actions: ["syncNow", "pause", "disconnectGoogle", "turnOff"] }
}

/** The host refuses a shorter one. No composition rules: length is what makes a passphrase strong. */
export const MIN_PASSPHRASE_LENGTH = 10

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

function withQuarantine(status: SyncStatus, panel: SyncPanel): SyncPanel {
  return status.quarantinedDevices > 0 ? { ...panel, quarantined: status.quarantinedDevices } : panel
}
