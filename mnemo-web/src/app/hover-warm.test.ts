// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const warm = vi.hoisted(() => ({ warmTabRoute: vi.fn(), warmTabData: vi.fn() }))
vi.mock("@/app/prefetch", () => warm)

const { createHoverWarm, resetPointerForTests, WARM_ON_HOVER_MS } = await import("./hover-warm")

function movePointer(): void {
  window.dispatchEvent(new Event("pointermove"))
}

beforeEach(() => {
  vi.useFakeTimers()
  resetPointerForTests()
})

afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe("warming the page behind a link", () => {
  it("warms nothing on hover before the pointer has moved, as when a page is drawn under it at launch", () => {
    const link = createHoverWarm(() => "notes/n1")

    link.enter()
    vi.advanceTimersByTime(WARM_ON_HOVER_MS * 2)
    expect(warm.warmTabData).not.toHaveBeenCalled()

    link.press()
    expect(warm.warmTabRoute).toHaveBeenCalledExactlyOnceWith("notes/n1")
  })

  it("warms only the data once the pointer has rested", () => {
    const link = createHoverWarm(() => "notes/n1")
    movePointer()

    link.enter()
    vi.advanceTimersByTime(WARM_ON_HOVER_MS - 1)
    expect(warm.warmTabData).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)

    expect(warm.warmTabData).toHaveBeenCalledExactlyOnceWith("notes/n1")
    expect(warm.warmTabRoute).not.toHaveBeenCalled()
  })

  it("warms nothing for a pointer that passes over", () => {
    const link = createHoverWarm(() => "notes/n1")
    movePointer()

    link.enter()
    link.leave()
    vi.advanceTimersByTime(WARM_ON_HOVER_MS * 2)

    expect(warm.warmTabData).not.toHaveBeenCalled()
  })

  it("warms code and data at once on a press, and not again when the rest ends", () => {
    const link = createHoverWarm(() => "notes/n1")
    movePointer()

    link.enter()
    link.press()
    vi.advanceTimersByTime(WARM_ON_HOVER_MS * 2)

    expect(warm.warmTabRoute).toHaveBeenCalledExactlyOnceWith("notes/n1")
    expect(warm.warmTabData).not.toHaveBeenCalled()
  })

  it("reads the route when it fires, so a link that changed target warms the new one", () => {
    let route = "notes/a"
    const link = createHoverWarm(() => route)

    route = "notes/b"
    link.press()

    expect(warm.warmTabRoute).toHaveBeenCalledWith("notes/b")
  })

  it("warms nothing without a route", () => {
    const link = createHoverWarm(() => null)

    link.enter()
    link.press()
    vi.advanceTimersByTime(WARM_ON_HOVER_MS * 2)

    expect(warm.warmTabData).not.toHaveBeenCalled()
    expect(warm.warmTabRoute).not.toHaveBeenCalled()
  })

  it("drops a pending warm when disposed", () => {
    const link = createHoverWarm(() => "notes/n1")
    movePointer()

    link.enter()
    link.dispose()
    vi.advanceTimersByTime(WARM_ON_HOVER_MS * 2)

    expect(warm.warmTabData).not.toHaveBeenCalled()
  })
})
