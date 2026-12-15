import { describe, expect, it } from "vitest"

import { describeSync, formatUntil, passphraseProblem, syncAvailable, syncTurnedOn, type SyncView } from "./presentation"
import type { SyncPauseReason, SyncStatus } from "./types"

function status(patch: Partial<SyncStatus> = {}): SyncStatus {
  return {
    revision: 1,
    availability: "ready",
    state: "idle",
    account: { connected: true },
    cloud: "hasLibrary",
    userPaused: false,
    quarantinedDevices: 0,
    ...patch,
  }
}

function on(s: SyncStatus): Extract<SyncView, { step: "on" }> {
  const view = describeSync(s)
  if (view.step !== "on") throw new Error(`expected the on step, got ${view.step}`)
  return view
}

const detail = (s: SyncStatus) => on(s).card.detail.map((copy) => copy.key)

describe("describeSync", () => {
  it.each([
    ["notConfigured", "NotConfigured"],
    ["unsupported", "NotConfigured"],
    ["otherInstance", "OtherInstance"],
  ] as const)("gives %s one line with nothing to press", (availability, key) => {
    expect(describeSync(status({ availability }))).toEqual({ step: "message", notice: { key } })
  })

  it.each(["off", "needsSignIn"] as const)("starts from the choice when sync is %s", (state) => {
    expect(describeSync(status({ state, account: { connected: false } }))).toEqual({ step: "choose", notices: [] })
  })

  it("says why sync went off after a restore", () => {
    expect(describeSync(status({ state: "off", turnedOffReason: "restored" }))).toEqual({
      step: "choose",
      notices: [{ key: "TurnedOffRestored" }],
    })
  })

  it.each([
    ["declined", "SignInDeclined"],
    ["timedOut", "SignInTimedOut"],
    ["scopeMissing", "SignInScopeMissing"],
    ["failed", "SignInFailed"],
  ] as const)("names a %s sign-in on the choice", (signInError, key) => {
    expect(describeSync(status({ state: "off", signInError }))).toEqual({ step: "choose", notices: [{ key }] })
  })

  it("has a step of its own while the browser sign-in is open", () => {
    expect(describeSync(status({ state: "signingIn" }))).toEqual({ step: "signingIn" })
  })

  it.each([
    ["empty", "create"],
    ["hasLibrary", "join"],
    ["unknown", "cloudUnknown"],
  ] as const)("picks the library step for a Drive that is %s", (cloud, step) => {
    expect(describeSync(status({ state: "needsLibrary", cloud }))).toEqual({ step })
  })

  it("is up to date with Sync now, reading the last sync time or that there was none", () => {
    expect(on(status({ lastSyncedAt: "2026-10-25T10:00:00Z" })).card).toEqual({
      tone: "ok",
      title: { key: "StatusUpToDate" },
      detail: [{ key: "LastSynced", time: { at: "2026-10-25T10:00:00Z", direction: "past" } }],
      action: "syncNow",
    })
    expect(detail(status())).toEqual(["NeverSynced"])
  })

  it("shows a run in progress with an open-ended bar and no action", () => {
    const card = on(status({ state: "syncing" })).card
    expect(card).toMatchObject({ tone: "busy", title: { key: "Syncing" }, progress: true })
    expect(card.action).toBeUndefined()
  })

  it("offers Resume while the user has paused, whatever the run state", () => {
    for (const state of ["idle", "retrying", "syncing"] as const) {
      const view = on(status({ state, userPaused: true }))
      expect(view.card).toEqual({ tone: "paused", title: { key: "StatusPaused" }, detail: [{ key: "PausedDetail" }], action: "resume" })
      expect(view.userPaused).toBe(true)
    }
  })

  it("waits quietly while offline", () => {
    expect(on(status({ state: "retrying", error: { code: "offline" } })).card).toEqual({
      tone: "off",
      title: { key: "StatusOffline" },
      detail: [{ key: "OfflineDetail" }],
    })
  })

  it.each([
    ["transient", "StatusUnreachable"],
    ["rateLimited", "StatusUnreachable"],
    ["internal", "StatusProblem"],
  ] as const)("words a %s retry with its time and Try again", (code, title) => {
    const card = on(status({ state: "retrying", error: { code }, nextRetryAt: "2026-10-25T10:05:00Z" })).card
    expect(card).toEqual({
      tone: "err",
      title: { key: title },
      detail: [{ key: "RetryAt", time: { at: "2026-10-25T10:05:00Z", direction: "future" } }],
      action: "retry",
    })
  })

  it("does not promise a time it was not given", () => {
    expect(detail(status({ state: "retrying", error: { code: "transient" } }))).toEqual(["RetrySoon"])
  })

  it("counts a bulk delete by what is gone, and carries the total", () => {
    const card = on(status({ state: "paused", pause: { reason: "bulkDelete", count: 40, total: 300 } })).card
    expect(card).toMatchObject({ tone: "conf", title: { key: "BulkDeleteTitle" } })
    expect(card.action).toBeUndefined()
    expect(on(status({ state: "paused", pause: { reason: "bulkDelete", count: 40, total: 300 } })).below).toBe("confirmDeletes")
    expect(card.detail[0]).toEqual({
      key: "BulkDeleteBody",
      plural: { one: "BulkDeleteBodyOne", many: "BulkDeleteBodyMany", count: 40 },
      params: { total: 300 },
    })
  })

  it.each([
    ["libraryChanged", "LibraryChangedTitle"],
    ["libraryMissing", "LibraryMissingTitle"],
  ] as const)("offers to add this device's items for %s, counting them", (reason, title) => {
    const view = on(status({ state: "paused", pause: { reason, localItems: { note: 12, mindmap: 3 } } }))
    expect(view.card.title).toEqual({ key: title })
    expect(view.card.action).toBeUndefined()
    expect(view.below).toBe("addToLibrary")
    expect(view.addItems).toBe(15)
    expect(on(status({ state: "paused", pause: { reason, localItems: 7 } })).addItems).toBe(7)
  })

  it.each([
    ["deviceIdentityConflict", "CopiedDeviceTitle", "becomeNewDevice"],
    ["storageFull", "StorageFullTitle", "retry"],
    ["changesTooLarge", "ChangesTooLargeTitle", "retry"],
    ["signedOut", "SignedOutTitle", "connectGoogle"],
    ["cloudDamaged", "CloudDamagedTitle", "retry"],
    ["databasesExist", "DatabasesExistTitle", "retry"],
  ] as const)("maps the %s pause to its card and action", (reason: SyncPauseReason, title, action) => {
    const view = on(status({ state: "paused", pause: { reason } }))
    expect(view.card.title).toEqual({ key: title })
    expect(view.card.action).toBe(action)
    expect(view.below).toBeUndefined()
  })

  it("explains the databases pause in one line and keeps the card to that", () => {
    expect(detail(status({ state: "paused", pause: { reason: "databasesExist" } }))).toEqual(["DatabasesExistDetail"])
  })

  it("asks for the passphrase to unlock under the card", () => {
    const view = on(status({ state: "paused", pause: { reason: "passphraseNeeded" } }))
    expect(view.card).toMatchObject({ title: { key: "PassphraseNeededTitle" }, action: undefined })
    expect(view.below).toBe("unlock")
  })

  it("says why the sign-in failed on the signed out pause too", () => {
    expect(detail(status({ state: "paused", pause: { reason: "signedOut" }, signInError: "scopeMissing" }))).toEqual([
      "SignedOutBody",
      "SignInScopeMissing",
    ])
  })

  it("carries the quarantine count while linked, paused included", () => {
    expect(on(status({ quarantinedDevices: 2 })).quarantined).toBe(2)
    expect(on(status({ state: "paused", pause: { reason: "storageFull" }, quarantinedDevices: 1 })).quarantined).toBe(1)
    expect(on(status()).quarantined).toBe(0)
  })
})

describe("syncTurnedOn", () => {
  it("is true while sync runs, waits or is paused, and false before it is turned on", () => {
    expect(syncTurnedOn(null)).toBe(false)
    for (const state of ["idle", "syncing", "paused", "retrying"] as const) expect(syncTurnedOn(status({ state }))).toBe(true)
    for (const state of ["off", "signingIn", "needsSignIn", "needsLibrary"] as const) expect(syncTurnedOn(status({ state }))).toBe(false)
  })
})

describe("syncAvailable", () => {
  it("hides sync until the host has answered, and where it cannot run", () => {
    expect(syncAvailable(null)).toBe(false)
    expect(syncAvailable(status({ availability: "unsupported" }))).toBe(false)
    expect(syncAvailable(status({ availability: "notConfigured" }))).toBe(true)
    expect(syncAvailable(status({ availability: "otherInstance" }))).toBe(true)
  })
})

describe("passphraseProblem", () => {
  it("wants ten characters, typed the same twice", () => {
    expect(passphraseProblem("short", "short")).toBe("PassphraseTooShort")
    expect(passphraseProblem("long enough one", "long enough two")).toBe("PassphraseMismatch")
    expect(passphraseProblem("tenletters", "tenletters")).toBeNull()
  })
})

describe("formatUntil", () => {
  const now = Date.parse("2026-10-25T10:00:00Z")

  it("counts forward in the app language", () => {
    expect(formatUntil("2026-10-25T10:05:00Z", now, "en")).toBe("in 5 minutes")
    expect(formatUntil("2026-10-25T10:00:30Z", now, "en")).toBe("in 30 seconds")
    expect(formatUntil("2026-10-25T12:00:00Z", now, "en")).toBe("in 2 hours")
  })

  it("never reads a time already past as backwards", () => {
    expect(formatUntil("2026-10-25T09:00:00Z", now, "en")).toBe("in 1 second")
  })
})
