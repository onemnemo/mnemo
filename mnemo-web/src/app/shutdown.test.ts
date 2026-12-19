// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { saveOnLeave } from "@/lib/leaving"

import {
  allowNextControlledShutdown,
  cancelControlledShutdown,
  completeShutdown,
  isAnythingDirty,
  onDirtyCheck,
  onShutdown,
  onShutdownGuard,
  resetShutdownForTests,
  runShutdown,
  runShutdownGuards,
  waitForControlledShutdownStart,
} from "./shutdown"

function paths(fetchMock: ReturnType<typeof vi.fn>): string[] {
  return fetchMock.mock.calls.map((call) => call[0] as string)
}

function stubFetch(): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })))
  vi.stubGlobal("fetch", fetchMock)
  return fetchMock
}

function deferred(): { participant: () => Promise<void>; started: () => boolean; finish: () => void } {
  let started = false
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  return {
    participant: async () => {
      started = true
      await gate
    },
    started: () => started,
    finish: () => {
      release()
    },
  }
}

beforeEach(() => {
  resetShutdownForTests()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("runShutdown", () => {
  it("saves an open editor before the participants run", async () => {
    const order: string[] = []
    const forget = saveOnLeave(() => order.push("editor"))
    onShutdown(async () => {
      order.push("participant")
    })

    await runShutdown()

    expect(order).toEqual(["editor", "participant"])
    forget()
  })

  it("waits for the participant of a field that closes as it is saved", async () => {
    let written = false
    const forget = saveOnLeave(() => leave())
    const leave = onShutdown(async () => {
      await Promise.resolve()
      written = true
    })

    await runShutdown()

    expect(written).toBe(true)
    forget()
  })

  it("waits for every participant", async () => {
    const done: string[] = []
    onShutdown(async () => {
      done.push("a")
    })
    onShutdown(async () => {
      done.push("b")
    })

    await runShutdown()
    expect(done.toSorted()).toEqual(["a", "b"])
  })

  it("starts them all before waiting for any", async () => {
    const slow = deferred()
    const fast = deferred()
    onShutdown(slow.participant)
    onShutdown(fast.participant)

    const running = runShutdown()
    await Promise.resolve()
    expect(fast.started()).toBe(true)

    slow.finish()
    fast.finish()
    await running
  })

  it("still waits for the others when one fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    let survived = false
    onShutdown(() => Promise.reject(new Error("disk full")))
    onShutdown(async () => {
      survived = true
    })

    await expect(runShutdown()).resolves.toBeUndefined()
    expect(survived).toBe(true)
  })

  it("ignores a participant that has unregistered", async () => {
    const participant = vi.fn(() => Promise.resolve())
    onShutdown(participant)()

    await runShutdown()
    expect(participant).not.toHaveBeenCalled()
  })
})

describe("runShutdownGuards", () => {
  it("allows one confirmed controlled restart without raising registered guards", async () => {
    const guard = vi.fn(() => Promise.resolve(false))
    onShutdownGuard(guard)
    allowNextControlledShutdown()

    await expect(runShutdownGuards()).resolves.toBe(true)
    expect(guard).not.toHaveBeenCalled()
    await expect(runShutdownGuards()).resolves.toBe(false)
    expect(guard).toHaveBeenCalledOnce()
  })

  it("restores normal guarding when a controlled restart request fails", async () => {
    const guard = vi.fn(() => Promise.resolve(false))
    onShutdownGuard(guard)
    allowNextControlledShutdown()
    cancelControlledShutdown()

    await expect(runShutdownGuards()).resolves.toBe(false)
    expect(guard).toHaveBeenCalledOnce()
  })

  it("reports when an armed controlled shutdown actually starts", async () => {
    allowNextControlledShutdown()
    const started = waitForControlledShutdownStart()

    await runShutdownGuards()

    await expect(started).resolves.toBe(true)
  })

  it("stops waiting when no controlled shutdown event arrives", async () => {
    vi.useFakeTimers()
    allowNextControlledShutdown()
    const started = waitForControlledShutdownStart()

    await vi.advanceTimersByTimeAsync(1_000)

    await expect(started).resolves.toBe(false)
  })

  it("stops at the first objection", async () => {
    const later = vi.fn(() => Promise.resolve(true))
    onShutdownGuard(() => Promise.resolve(false))
    onShutdownGuard(later)

    await expect(runShutdownGuards()).resolves.toBe(false)
    expect(later).not.toHaveBeenCalled()
  })

  it("treats a broken guard as no objection", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    onShutdownGuard(() => Promise.reject(new Error("boom")))

    await expect(runShutdownGuards()).resolves.toBe(true)
  })

  it("allows the exit when nothing is registered", async () => {
    await expect(runShutdownGuards()).resolves.toBe(true)
  })
})

describe("isAnythingDirty", () => {
  it("reports what the sources say, not what is registered", () => {
    onShutdownGuard(async () => true)
    onShutdown(async () => undefined)
    expect(isAnythingDirty()).toBe(false)

    onDirtyCheck(() => true)
    expect(isAnythingDirty()).toBe(true)
  })

  it("reads a probe that throws as unsaved", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    onDirtyCheck(() => {
      throw new Error("probe is broken")
    })

    expect(isAnythingDirty()).toBe(true)
  })

  it("forgets a probe that unregisters", () => {
    onDirtyCheck(() => true)()
    expect(isAnythingDirty()).toBe(false)
  })
})

describe("completeShutdown", () => {
  it("reports ready only after the participants have finished", async () => {
    const fetchMock = stubFetch()
    const saving = deferred()
    onShutdown(saving.participant)

    const handshake = completeShutdown()
    await Promise.resolve()
    expect(paths(fetchMock)).not.toContain("/api/app/shutdown-ready")

    saving.finish()
    await handshake
    expect(paths(fetchMock)).toEqual(["/api/app/shutdown-hold", "/api/app/shutdown-ready"])
    expect((fetchMock.mock.calls[1][1] as RequestInit).method).toBe("POST")
  })

  it("holds the clock for a save, not only for a question", async () => {
    const fetchMock = stubFetch()
    onShutdown(() => Promise.resolve())

    await completeShutdown()

    expect(paths(fetchMock)).toEqual(["/api/app/shutdown-hold", "/api/app/shutdown-ready"])
  })

  it("stops waiting for a participant that never finishes", async () => {
    vi.useFakeTimers()
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    const fetchMock = stubFetch()
    onShutdown(() => new Promise<void>(() => undefined))

    const handshake = completeShutdown()
    await vi.advanceTimersByTimeAsync(10_000)
    await handshake

    expect(paths(fetchMock)).toEqual(["/api/app/shutdown-hold", "/api/app/shutdown-ready"])
  })

  it("runs once however many times the host asks", async () => {
    const fetchMock = stubFetch()
    const participant = vi.fn(() => Promise.resolve())
    onShutdown(participant)

    await Promise.all([completeShutdown(), completeShutdown()])
    expect(participant).toHaveBeenCalledOnce()
    expect(paths(fetchMock)).toEqual(["/api/app/shutdown-hold", "/api/app/shutdown-ready"])
  })

  it("reports ready even when saving failed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    const fetchMock = stubFetch()
    onShutdown(() => Promise.reject(new Error("nope")))

    await completeShutdown()
    expect(paths(fetchMock)).toEqual(["/api/app/shutdown-hold", "/api/app/shutdown-ready"])
  })

  it("holds the clock before asking, then saves and reports ready", async () => {
    const fetchMock = stubFetch()
    const participant = vi.fn(() => Promise.resolve())
    onShutdown(participant)
    onShutdownGuard(() => Promise.resolve(true))

    await completeShutdown()

    expect(paths(fetchMock)).toEqual(["/api/app/shutdown-hold", "/api/app/shutdown-ready"])
    expect(participant).toHaveBeenCalledOnce()
  })

  it("cancels without saving when a guard objects", async () => {
    const fetchMock = stubFetch()
    const participant = vi.fn(() => Promise.resolve())
    onShutdown(participant)
    onShutdownGuard(() => Promise.resolve(false))

    await completeShutdown()

    expect(paths(fetchMock)).toEqual(["/api/app/shutdown-hold", "/api/app/shutdown-cancel"])
    expect(participant).not.toHaveBeenCalled()
  })

  it("asks again on the close after a cancelled one", async () => {
    const fetchMock = stubFetch()
    const guard = vi.fn(() => Promise.resolve(false))
    onShutdownGuard(guard)

    await completeShutdown()
    await completeShutdown()

    expect(guard).toHaveBeenCalledTimes(2)
    expect(paths(fetchMock).filter((p) => p.endsWith("shutdown-cancel"))).toHaveLength(2)
  })

  it("does not hold the clock when nothing can object", async () => {
    const fetchMock = stubFetch()

    await completeShutdown()

    expect(paths(fetchMock)).toEqual(["/api/app/shutdown-ready"])
  })

  it("resolves even when the host cannot be reached", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("connection refused"))),
    )

    await expect(completeShutdown()).resolves.toBeUndefined()
  })
})
