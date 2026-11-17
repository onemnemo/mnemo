import { describe, expect, it } from "vitest"

import { agoLabel, badgeOf, describeItem, splitByRead } from "./model"
import type { InboxItem } from "./types"

const t = (ns: string, key: string, params?: Record<string, string | number>) =>
  `${ns}.${key}${params ? JSON.stringify(params) : ""}`

const item = (over: Partial<InboxItem> & { kind: string }): InboxItem => ({
  id: over.kind,
  title: "Fallback",
  detail: null,
  action: null,
  actionArg: null,
  createdAt: "2026-11-16T10:00:00.0000000Z",
  readAt: null,
  archivedAt: null,
  ...over,
})

describe("describeItem", () => {
  it("words a waiting update with its version and a restart button", () => {
    const row = describeItem(item({ kind: "update-ready", detail: "0.9.0", action: "restart", actionArg: "0.9.0" }), t)
    expect(row).toEqual({
      icon: "download",
      title: 'Inbox.TitleUpdateReady{"0":"0.9.0"}',
      detail: "Inbox.DetailUpdateReady",
      button: { label: "Inbox.Restart" },
      needsAction: false,
    })
  })

  it("words a failed backup or import in one short line and offers no button", () => {
    const backup = describeItem(item({ kind: "backup-failed", detail: "C:\\Users\\x\\disk full" }), t)
    expect(backup).toMatchObject({ icon: "circle-alert", title: "Inbox.TitleBackupFailed", detail: "Inbox.DetailBackupFailed", button: null, needsAction: true })
    expect(describeItem(item({ kind: "import-failed", detail: "1" }), t)).toMatchObject({ title: "Inbox.TitleImportFailed", detail: "Inbox.DetailImportFailedOne" })
    expect(describeItem(item({ kind: "import-failed", detail: "3" }), t).detail).toBe('Inbox.DetailImportFailedMany{"0":3}')
  })

  it("words a failed update by its code and a reported row by what the web sent", () => {
    expect(describeItem(item({ kind: "update-failed", detail: "download_failed", action: "open-updates" }), t)).toMatchObject({
      title: "Inbox.TitleUpdateFailed",
      detail: "Inbox.DetailUpdateFailedDownload",
      button: { label: "Inbox.ViewUpdate" },
    })
    expect(describeItem(item({ kind: "update-failed", detail: "check_failed" }), t).detail).toBe("Inbox.DetailUpdateFailedCheck")
    expect(describeItem(item({ kind: "error", title: "Could not save", detail: "ApiError" }), t)).toMatchObject({
      icon: "circle-alert",
      title: "Could not save",
      detail: "ApiError",
      needsAction: true,
    })
  })

  it("words a lost save from its verdict and names no note", () => {
    expect(describeItem(item({ kind: "save-lost", title: "A note was not saved", detail: "conflict" }), t)).toMatchObject({
      title: "Inbox.TitleSaveLost",
      detail: "Notes.SaveLostConflictDescription",
    })
    expect(describeItem(item({ kind: "save-lost", detail: "incomplete" }), t).detail).toBe("Notes.SaveLostIncompleteDescription")
    expect(describeItem(item({ kind: "save-lost", detail: "failed" }), t).detail).toBe("Notes.SaveLostFailedDescription")
  })

  it("words an offered update with a button to the updates page", () => {
    const row = describeItem(item({ kind: "update-available", detail: "0.9.0", action: "open-updates" }), t)
    expect(row).toMatchObject({ icon: "download", title: 'Inbox.TitleUpdateAvailable{"0":"0.9.0"}', button: { label: "Inbox.ViewUpdate" }, needsAction: false })
  })

  it("falls back to the host's own title for a kind it does not know and shows no raw detail", () => {
    const row = describeItem(item({ kind: "future-kind", title: "Something", detail: "More" }), t)
    expect(row).toMatchObject({ icon: "info", title: "Something", detail: null })
  })

  it("leaves the button off an update with no action", () => {
    expect(describeItem(item({ kind: "update-ready", detail: "1" }), t).button).toBeNull()
  })
})

describe("badgeOf", () => {
  it("counts unread items that need action", () => {
    expect(badgeOf([item({ kind: "backup-failed" }), item({ kind: "import-failed", id: "2" })])).toEqual({ count: 2, dot: false })
  })

  it("shows only a dot when an update is all that waits", () => {
    expect(badgeOf([item({ kind: "update-ready" })])).toEqual({ count: 0, dot: true })
    expect(badgeOf([item({ kind: "update-available" })])).toEqual({ count: 0, dot: true })
  })

  it("prefers the count over the dot", () => {
    expect(badgeOf([item({ kind: "update-ready" }), item({ kind: "backup-failed", id: "2" })])).toEqual({ count: 1, dot: false })
  })

  it("ignores items that are read or archived", () => {
    const readAt = "2026-11-16T11:00:00Z"
    expect(badgeOf([item({ kind: "backup-failed", readAt }), item({ kind: "update-ready", id: "2", archivedAt: readAt })])).toEqual({
      count: 0,
      dot: false,
    })
  })

  it("is empty for an empty inbox", () => {
    expect(badgeOf([])).toEqual({ count: 0, dot: false })
  })
})

describe("splitByRead", () => {
  it("keeps the order inside each group", () => {
    const a = item({ kind: "a" })
    const b = item({ kind: "b", readAt: "2026-11-16T11:00:00Z" })
    const c = item({ kind: "c" })
    const d = item({ kind: "d", readAt: "2026-11-16T11:00:00Z" })
    const { unread, read } = splitByRead([a, b, c, d])
    expect(unread.map((i) => i.kind)).toEqual(["a", "c"])
    expect(read.map((i) => i.kind)).toEqual(["b", "d"])
  })
})

describe("agoLabel", () => {
  const now = Date.parse("2026-11-16T12:00:00Z")

  it("says now under a minute and counts up from there, in the language's units", () => {
    expect(agoLabel(now - 30_000, now, t)).toBe("Topbar.AgoNow")
    expect(agoLabel(now - 5 * 60_000, now, t)).toBe('Inbox.AgoMinutes{"0":5}')
    expect(agoLabel(now - 3 * 3_600_000, now, t)).toBe('Inbox.AgoHours{"0":3}')
    expect(agoLabel(now - 2 * 86_400_000, now, t)).toBe('Inbox.AgoDays{"0":2}')
  })

  it("never reads a future time as negative", () => {
    expect(agoLabel(now + 60_000, now, t)).toBe("Topbar.AgoNow")
  })
})
