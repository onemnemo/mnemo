import { describe, expect, it } from "vitest"

import { describeSync, formatUntil, passphraseProblem, syncAvailable } from "./presentation"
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

const keys = (s: SyncStatus) => describeSync(s).body.map((copy) => copy.key)

describe("describeSync", () => {
  it.each([
    ["notConfigured", "NotConfigured"],
    ["unsupported", "NotConfigured"],
    ["otherInstance", "OtherInstance"],
  ] as const)("gives %s a bare message with nothing to press", (availability, key) => {
    const panel = describeSync(status({ availability }))
    expect(panel.view).toBe("message")
    expect(panel.body.map((copy) => copy.key)).toEqual([key])
    expect(panel.actions).toEqual([])
  })

  it("offers to connect when sync is off", () => {
    const panel = describeSync(status({ state: "off", account: { connected: false } }))
    expect(panel).toMatchObject({ view: "setup", title: "OffTitle", actions: ["connectGoogle"] })
    expect(keys(status({ state: "off" }))).toEqual(["OffBody"])
  })

  it("says why sync went off after a restore", () => {
    expect(keys(status({ state: "off", turnedOffReason: "restored" }))).toEqual(["OffBody", "TurnedOffRestored"])
  })

  it.each([
    ["declined", "SignInDeclined"],
    ["timedOut", "SignInTimedOut"],
    ["scopeMissing", "SignInScopeMissing"],
    ["failed", "SignInFailed"],
  ] as const)("names a %s sign-in", (signInError, key) => {
    expect(keys(status({ state: "needsSignIn", signInError }))).toEqual(["OffBody", key])
    expect(describeSync(status({ state: "needsSignIn", signInError })).actions).toEqual(["connectGoogle"])
  })

  it("lets a sign-in in the browser be cancelled", () => {
    expect(describeSync(status({ state: "signingIn" }))).toMatchObject({
      body: [{ key: "SigningIn" }],
      actions: ["cancelSignIn"],
    })
  })

  it("asks for a new passphrase when the Drive is empty", () => {
    const panel = describeSync(status({ state: "needsLibrary", cloud: "empty" }))
    expect(panel).toMatchObject({ form: "create", title: "CreateTitle", body: [{ key: "PassphraseWarning" }] })
  })

  it("asks for the existing passphrase when the Drive has a library, with the way out", () => {
    const panel = describeSync(status({ state: "needsLibrary", cloud: "hasLibrary" }))
    expect(panel).toMatchObject({ form: "join", title: "JoinTitle", body: [{ key: "JoinBody" }] })
    expect(panel.actions).toContain("forgotPassphrase")
  })

  it("offers another look when the Drive could not be read", () => {
    const panel = describeSync(status({ state: "needsLibrary", cloud: "unknown" }))
    expect(panel.form).toBeUndefined()
    expect(panel).toMatchObject({ body: [{ key: "CloudUnknown" }] })
    expect(panel.actions).toContain("probe")
  })

  it("reads the last sync time, or that there was none", () => {
    expect(describeSync(status({ lastSyncedAt: "2026-10-25T10:00:00Z" })).body).toEqual([
      { key: "LastSynced", time: { at: "2026-10-25T10:00:00Z", direction: "past" } },
    ])
    expect(describeSync(status()).body).toEqual([{ key: "NeverSynced" }])
    expect(describeSync(status()).actions).toEqual(["syncNow", "pause", "disconnectGoogle", "turnOff"])
  })

  it("hides Sync now while the user has paused", () => {
    for (const state of ["idle", "retrying"] as const) {
      const panel = describeSync(status({ state, userPaused: true }))
      expect(panel.body).toEqual([{ key: "UserPaused" }])
      expect(panel.actions).toEqual(["resume", "turnOff"])
    }
  })

  it("lets a run in progress be paused", () => {
    expect(describeSync(status({ state: "syncing" }))).toMatchObject({
      body: [{ key: "Syncing" }],
      actions: ["pause"],
      spinning: true,
    })
  })

  it.each([
    ["offline", "RetryOffline", undefined],
    ["transient", "RetryLater", "future"],
    ["rateLimited", "RetryLater", "future"],
    ["internal", "RetryInternal", "future"],
  ] as const)("words a %s retry", (code, key, direction) => {
    const panel = describeSync(status({ state: "retrying", error: { code }, nextRetryAt: "2026-10-25T10:05:00Z" }))
    expect(panel.body[0].key).toBe(key)
    expect(panel.body[0].time?.direction).toBe(direction)
    expect(panel.actions).toEqual(["syncNow"])
  })

  it("does not promise a time it was not given", () => {
    expect(keys(status({ state: "retrying", error: { code: "transient" } }))).toEqual(["RetryLaterSoon"])
    expect(keys(status({ state: "retrying", error: { code: "internal" } }))).toEqual(["RetryInternalSoon"])
  })

  it("counts a bulk delete by what is gone, and carries the total", () => {
    const panel = describeSync(status({ state: "paused", pause: { reason: "bulkDelete", count: 40, total: 300 } }))
    expect(panel).toMatchObject({ view: "attention", title: "BulkDeleteTitle", actions: ["confirmDeletes"] })
    expect(panel.body[0]).toEqual({
      key: "BulkDeleteBody",
      plural: { one: "BulkDeleteBodyOne", many: "BulkDeleteBodyMany", count: 40 },
      params: { total: 300 },
    })
  })

  it.each(["libraryChanged", "libraryMissing"] as const)("offers add or disconnect for %s, counting this device's items", (reason) => {
    const panel = describeSync(
      status({ state: "paused", pause: { reason, localItems: { note: 12, mindmap: 3 } } }),
    )
    expect(panel.actions).toEqual(["addToLibrary", "disconnect"])
    expect(panel.addItems).toBe(15)
    expect(keys(status({ state: "paused", pause: { reason, localItems: 7 } }))).toEqual([
      reason === "libraryChanged" ? "LibraryChangedBody" : "LibraryMissingBody",
    ])
  })

  it.each([
    ["deviceIdentityConflict", "CopiedDeviceBody", ["becomeNewDevice"]],
    ["storageFull", "StorageFullBody", ["syncNow"]],
    ["changesTooLarge", "ChangesTooLargeBody", ["syncNow"]],
    ["signedOut", "SignedOutBody", ["connectGoogle"]],
    ["passphraseNeeded", "PassphraseNeededBody", ["forgotPassphrase", "turnOff"]],
    ["cloudDamaged", "CloudDamagedBody", ["syncNow", "turnOff"]],
  ] as const)("maps the %s pause", (reason: SyncPauseReason, key, actions) => {
    const panel = describeSync(status({ state: "paused", pause: { reason } }))
    expect(panel.view).toBe("attention")
    expect(panel.body.map((copy) => copy.key)).toEqual([key])
    expect(panel.actions).toEqual(actions)
  })

  it("asks for the passphrase to unlock", () => {
    expect(describeSync(status({ state: "paused", pause: { reason: "passphraseNeeded" } })).form).toBe("unlock")
  })

  it("says why the sign-in failed on the signed out pause too", () => {
    expect(keys(status({ state: "paused", pause: { reason: "signedOut" }, signInError: "scopeMissing" }))).toEqual([
      "SignedOutBody",
      "SignInScopeMissing",
    ])
  })

  it("offers the replace flow and turning off when the passphrase is needed", () => {
    const panel = describeSync(status({ state: "paused", pause: { reason: "passphraseNeeded" } }))
    expect(panel.actions).toContain("forgotPassphrase")
    expect(panel.actions).toContain("turnOff")
  })

  it("adds the quarantine notice while linked, paused included", () => {
    expect(describeSync(status({ quarantinedDevices: 2 })).quarantined).toBe(2)
    expect(
      describeSync(status({ state: "paused", pause: { reason: "storageFull" }, quarantinedDevices: 1 })).quarantined,
    ).toBe(1)
    expect(describeSync(status({ quarantinedDevices: 0 })).quarantined).toBeUndefined()
    expect(describeSync(status({ state: "off", quarantinedDevices: 2 })).quarantined).toBeUndefined()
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
