// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { swapQuietly } from "./swap-quietly"

const root = document.documentElement

beforeEach(() => vi.useFakeTimers())

afterEach(() => {
  vi.runAllTimers()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe("swapQuietly", () => {
  it("marks the document while the change applies and clears it after a frame", () => {
    let seen: string | null = null
    swapQuietly(() => {
      seen = root.getAttribute("data-swapping")
    })
    expect(seen).toBe("")
    expect(root.hasAttribute("data-swapping")).toBe(true)

    vi.advanceTimersByTime(100)
    expect(root.hasAttribute("data-swapping")).toBe(false)
  })

  it("clears on the timer when no frame ever runs", () => {
    vi.spyOn(window, "requestAnimationFrame").mockReturnValue(0)
    swapQuietly(() => {})
    vi.advanceTimersByTime(300)
    expect(root.hasAttribute("data-swapping")).toBe(false)
  })

  it("keeps the mark through back to back swaps and clears once", () => {
    swapQuietly(() => {})
    vi.advanceTimersByTime(10)
    swapQuietly(() => {})
    expect(root.hasAttribute("data-swapping")).toBe(true)
    vi.advanceTimersByTime(300)
    expect(root.hasAttribute("data-swapping")).toBe(false)
  })
})
