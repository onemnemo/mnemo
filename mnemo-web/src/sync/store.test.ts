// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { notifySubscribers, resetSubscribersForTests } from "@/events/subscribers"

import type { SyncStatus } from "./types"

const api = vi.hoisted(() => ({
  fetchSyncStatus: vi.fn(),
  requestGoogleCancel: vi.fn(),
  requestGoogleConnect: vi.fn(),
  requestGoogleDisconnect: vi.fn(),
  requestSyncEnable: vi.fn(),
  requestSyncNow: vi.fn(),
  requestSyncOff: vi.fn(),
  requestSyncPaused: vi.fn(),
  requestSyncProbe: vi.fn(),
  requestSyncResolve: vi.fn(),
  sendSyncNudge: vi.fn(),
}))
vi.mock("./api", () => api)

const applied = vi.hoisted(() => ({ refreshAppliedChanges: vi.fn() }))
vi.mock("./applied", () => applied)

const settings = vi.hoisted(() => ({ load: vi.fn(() => Promise.resolve()) }))
vi.mock("@/settings/store", () => ({ useSettingsStore: { getState: () => settings } }))

const { queryClient } = await import("@/app/query-client")
const { FIRST_READ_DELAYS_MS, NUDGE_INTERVAL_MS, nudgeSync, resetSyncNudgeForTests, startSyncWatch, useSyncStore, VISIBLE_REPEAT_MS } =
  await import("./store")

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

beforeEach(() => {
  resetSyncNudgeForTests()
  useSyncStore.setState({ status: null, busy: false })
  api.fetchSyncStatus.mockResolvedValue(status())
  api.sendSyncNudge.mockResolvedValue(undefined)
})

afterEach(() => {
  resetSubscribersForTests()
  vi.clearAllMocks()
})

describe("useSyncStore", () => {
  it("takes every pushed status whole", () => {
    useSyncStore.getState().receive(status({ state: "syncing" }))
    useSyncStore.getState().receive(status({ state: "idle", lastSyncedAt: "2026-10-25T10:00:00Z" }))
    expect(useSyncStore.getState().status).toEqual(status({ lastSyncedAt: "2026-10-25T10:00:00Z" }))
  })

  it("keeps the last status when a read fails", async () => {
    useSyncStore.setState({ status: status({ state: "syncing" }) })
    api.fetchSyncStatus.mockRejectedValue(new Error("offline"))
    await useSyncStore.getState().refresh()
    expect(useSyncStore.getState().status?.state).toBe("syncing")
  })

  it("hands a refusal back to the caller and clears busy", async () => {
    api.requestSyncEnable.mockRejectedValue(new Error("refused"))
    await expect(useSyncStore.getState().enable("join", "secret passphrase")).rejects.toThrow("refused")
    expect(useSyncStore.getState().busy).toBe(false)
  })

  it("does not keep the passphrase it sent", async () => {
    api.requestSyncEnable.mockResolvedValue(status())
    await useSyncStore.getState().enable("create", "a passphrase to forget")
    expect(api.requestSyncEnable).toHaveBeenCalledWith("create", "a passphrase to forget")
    expect(JSON.stringify(useSyncStore.getState())).not.toContain("a passphrase to forget")
  })
})

describe("status ordering", () => {
  it("drops a push older than the status it holds", () => {
    useSyncStore.getState().receive(status({ revision: 5, state: "syncing" }))
    useSyncStore.getState().receive(status({ revision: 4, state: "idle" }))
    expect(useSyncStore.getState().status).toMatchObject({ revision: 5, state: "syncing" })
    useSyncStore.getState().receive(status({ revision: 6, state: "idle" }))
    expect(useSyncStore.getState().status).toMatchObject({ revision: 6, state: "idle" })
  })

  it("keeps a push that overtook the command's own answer", async () => {
    let answer!: (value: SyncStatus) => void
    api.requestSyncNow.mockReturnValue(new Promise<SyncStatus>((resolve) => (answer = resolve)))
    useSyncStore.setState({ status: status({ revision: 1 }) })

    const pending = useSyncStore.getState().syncNow()
    useSyncStore.getState().receive(status({ revision: 3, state: "idle", lastSyncedAt: "2026-10-25T10:00:00Z" }))
    answer(status({ revision: 2, state: "syncing" }))
    await pending

    expect(useSyncStore.getState().status).toMatchObject({ revision: 3, state: "idle" })
  })

  it("does not let a slow startup read replace a newer push", async () => {
    let answer!: (value: SyncStatus) => void
    api.fetchSyncStatus.mockReturnValue(new Promise<SyncStatus>((resolve) => (answer = resolve)))

    const read = useSyncStore.getState().refresh()
    useSyncStore.getState().receive(status({ revision: 9, state: "syncing" }))
    answer(status({ revision: 8, state: "idle" }))
    await read

    expect(useSyncStore.getState().status).toMatchObject({ revision: 9, state: "syncing" })
  })
})

describe("nudgeSync", () => {
  it("asks at most once per interval", () => {
    useSyncStore.setState({ status: status() })
    expect(nudgeSync("focus", 1_000)).toBe(true)
    expect(nudgeSync("online", 1_000 + NUDGE_INTERVAL_MS - 1)).toBe(false)
    expect(nudgeSync("online", 1_000 + NUDGE_INTERVAL_MS)).toBe(true)
    expect(api.sendSyncNudge.mock.calls).toEqual([["focus"], ["online"]])
  })

  it("only nudges a settled sync", () => {
    for (const patch of [
      { state: "syncing" },
      { state: "paused" },
      { state: "off" },
      { state: "needsLibrary" },
      { userPaused: true },
      { availability: "otherInstance" },
    ] as Partial<SyncStatus>[]) {
      useSyncStore.setState({ status: status(patch) })
      expect(nudgeSync("focus", 0), JSON.stringify(patch)).toBe(false)
    }
    useSyncStore.setState({ status: status({ state: "retrying" }) })
    expect(nudgeSync("focus", 0)).toBe(true)
  })
})

describe("startSyncWatch", () => {
  it("reads the status once and follows pushes", async () => {
    const stop = startSyncWatch()
    await vi.waitFor(() => expect(useSyncStore.getState().status).toEqual(status()))
    notifySubscribers({ type: "sync-status", data: status({ state: "syncing" }) })
    expect(useSyncStore.getState().status?.state).toBe("syncing")
    stop()
  })

  it("refreshes what a run applied through the app's query client and the settings store", async () => {
    const stop = startSyncWatch()
    const event = { kinds: ["setting"], ids: {} }
    notifySubscribers({ type: "sync-applied", data: event })
    expect(applied.refreshAppliedChanges).toHaveBeenCalledWith(event, queryClient, expect.any(Function))
    await applied.refreshAppliedChanges.mock.calls[0][2]()
    expect(settings.load).toHaveBeenCalledOnce()
    stop()
  })

  it("keeps asking for the first status until the host answers", async () => {
    vi.useFakeTimers()
    try {
      api.fetchSyncStatus.mockRejectedValueOnce(new Error("down")).mockRejectedValueOnce(new Error("down"))
      const stop = startSyncWatch()
      await vi.advanceTimersByTimeAsync(0)
      expect(api.fetchSyncStatus).toHaveBeenCalledTimes(1)
      expect(useSyncStore.getState().status).toBeNull()

      await vi.advanceTimersByTimeAsync(FIRST_READ_DELAYS_MS[0])
      expect(api.fetchSyncStatus).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(FIRST_READ_DELAYS_MS[1])
      expect(api.fetchSyncStatus).toHaveBeenCalledTimes(3)
      expect(useSyncStore.getState().status).toEqual(status())

      // No more reads after a response.
      await vi.advanceTimersByTimeAsync(60_000)
      expect(api.fetchSyncStatus).toHaveBeenCalledTimes(3)
      stop()
    } finally {
      vi.useRealTimers()
    }
  })

  it("waits no longer than the last delay between attempts, and stops when unmounted", async () => {
    vi.useFakeTimers()
    try {
      api.fetchSyncStatus.mockRejectedValue(new Error("down"))
      const stop = startSyncWatch()
      const longest = FIRST_READ_DELAYS_MS[FIRST_READ_DELAYS_MS.length - 1]
      await vi.advanceTimersByTimeAsync(FIRST_READ_DELAYS_MS.reduce((sum, delay) => sum + delay, 0))
      const before = api.fetchSyncStatus.mock.calls.length
      await vi.advanceTimersByTimeAsync(longest)
      expect(api.fetchSyncStatus.mock.calls.length).toBe(before + 1)

      stop()
      await vi.advanceTimersByTimeAsync(longest * 3)
      expect(api.fetchSyncStatus.mock.calls.length).toBe(before + 1)
    } finally {
      vi.useRealTimers()
    }
  })

  it("asks again at once when the host sends a sync event before any status", async () => {
    vi.useFakeTimers()
    try {
      api.fetchSyncStatus.mockRejectedValueOnce(new Error("down"))
      const stop = startSyncWatch()
      await vi.advanceTimersByTimeAsync(0)
      expect(useSyncStore.getState().status).toBeNull()

      notifySubscribers({ type: "sync-applied", data: { kinds: [], ids: {} } })
      await vi.advanceTimersByTimeAsync(0)
      expect(api.fetchSyncStatus).toHaveBeenCalledTimes(2)
      expect(useSyncStore.getState().status).toEqual(status())
      stop()
    } finally {
      vi.useRealTimers()
    }
  })

  it("nudges on focus and on the network coming back, and stops when unmounted", async () => {
    const stop = startSyncWatch()
    await vi.waitFor(() => expect(useSyncStore.getState().status).not.toBeNull())
    window.dispatchEvent(new Event("focus"))
    expect(api.sendSyncNudge).toHaveBeenCalledWith("focus")

    resetSyncNudgeForTests()
    window.dispatchEvent(new Event("online"))
    expect(api.sendSyncNudge).toHaveBeenLastCalledWith("online")

    stop()
    resetSyncNudgeForTests()
    window.dispatchEvent(new Event("focus"))
    const nudges = api.sendSyncNudge.mock.calls.filter(([reason]) => reason === "focus" || reason === "online")
    expect(nudges).toHaveLength(2)
  })

  it("tells the host whether the window shows, from the start, on every change and again while it shows", async () => {
    vi.useFakeTimers()
    let visibility: DocumentVisibilityState = "visible"
    const spy = vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility)
    const reports = () => api.sendSyncNudge.mock.calls.filter(([reason]) => reason === "visible" || reason === "hidden")
    try {
      const stop = startSyncWatch()
      const [[, windowId]] = reports()
      expect(reports()).toEqual([["visible", windowId]])
      expect(windowId).toEqual(expect.any(String))

      vi.advanceTimersByTime(VISIBLE_REPEAT_MS)
      expect(reports()).toHaveLength(2)

      visibility = "hidden"
      document.dispatchEvent(new Event("visibilitychange"))
      vi.advanceTimersByTime(VISIBLE_REPEAT_MS * 3)
      expect(reports()).toEqual([["visible", windowId], ["visible", windowId], ["hidden", windowId]])

      visibility = "visible"
      stop()
      document.dispatchEvent(new Event("visibilitychange"))
      vi.advanceTimersByTime(VISIBLE_REPEAT_MS)
      expect(reports().at(-1)).toEqual(["hidden", windowId])
      expect(reports()).toHaveLength(4)
    } finally {
      spy.mockRestore()
      vi.useRealTimers()
    }
  })
})
