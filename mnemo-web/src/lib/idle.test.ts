import { afterEach, describe, expect, it, vi } from "vitest"

import { whenIdle } from "./idle"

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe("whenIdle", () => {
  it("falls back to a timer when the engine has no idle callback", () => {
    vi.useFakeTimers()
    vi.stubGlobal("requestIdleCallback", undefined)
    const run = vi.fn()
    whenIdle(run)
    vi.advanceTimersByTime(1999)
    expect(run).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(run).toHaveBeenCalledOnce()
  })

  it("cancels a run that has not happened yet", () => {
    vi.useFakeTimers()
    vi.stubGlobal("requestIdleCallback", undefined)
    const run = vi.fn()
    whenIdle(run)()
    vi.advanceTimersByTime(5000)
    expect(run).not.toHaveBeenCalled()
  })

  it("takes its own timeout and fallback delay", () => {
    vi.useFakeTimers()
    vi.stubGlobal("requestIdleCallback", undefined)
    const run = vi.fn()
    whenIdle(run, { timeoutMs: 1000, fallbackMs: 0 })
    vi.advanceTimersByTime(0)
    expect(run).toHaveBeenCalledOnce()
  })

  it("hands the run to the idle callback with the grace period as its timeout", () => {
    const request = vi.fn(() => 7)
    const cancel = vi.fn()
    vi.stubGlobal("requestIdleCallback", request)
    vi.stubGlobal("cancelIdleCallback", cancel)
    const run = vi.fn()
    whenIdle(run)()
    expect(request).toHaveBeenCalledWith(run, { timeout: 2000 })
    expect(cancel).toHaveBeenCalledWith(7)
  })
})
