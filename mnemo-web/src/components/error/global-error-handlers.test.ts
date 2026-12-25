// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest"

const reportError = vi.hoisted(() => vi.fn())
vi.mock("@/stores/report-error", () => ({ reportError, errorText: () => "TypeError" }))

import { installGlobalErrorHandlers } from "./global-error-handlers"

describe("the global error handlers", () => {
  beforeEach(() => {
    reportError.mockClear()
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    vi.useFakeTimers()
    vi.setSystemTime(Date.now() + 60_000)
  })

  it("reports an unhandled error and throttles the next one", () => {
    installGlobalErrorHandlers()

    window.dispatchEvent(new ErrorEvent("error", { error: new TypeError("x") }))
    window.dispatchEvent(new ErrorEvent("error", { error: new TypeError("y") }))

    expect(reportError).toHaveBeenCalledTimes(1)
    expect(reportError).toHaveBeenCalledWith("error", expect.any(String), { detail: "TypeError" })
  })

  it("leaves out the browser's note about a resize measured a frame late", () => {
    installGlobalErrorHandlers()
    window.dispatchEvent(new ErrorEvent("error", { message: "ResizeObserver loop completed with undelivered notifications." }))
    expect(reportError).not.toHaveBeenCalled()
  })

  it("reports an unhandled rejection", () => {
    installGlobalErrorHandlers()
    vi.setSystemTime(Date.now() + 60_000)

    const event = new Event("unhandledrejection") as Event & { reason: unknown }
    event.reason = new TypeError("z")
    window.dispatchEvent(event)

    expect(reportError).toHaveBeenCalledWith("error", expect.any(String), { detail: "TypeError" })
  })
})
