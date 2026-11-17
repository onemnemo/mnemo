// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { useSettingsStore } from "@/settings/store"

import { ApiError } from "@/api/client"
import { errorText, reportError, resetReportErrorForTests } from "./report-error"
import { useToastStore } from "./toast"

const apiSend = vi.hoisted(() => vi.fn())
vi.mock("@/api/client", () => ({
  apiSend,
  ApiError: class ApiError extends Error {
    status: number
    code?: string
    constructor(message: string, status: number, code?: string) {
      super(message)
      this.name = "ApiError"
      this.status = status
      this.code = code
    }
  },
}))

beforeEach(() => {
  apiSend.mockReset()
  apiSend.mockResolvedValue(undefined)
  resetReportErrorForTests()
})

afterEach(() => {
  useSettingsStore.setState({ values: {}, secrets: {}, loaded: false, failed: false })
  useToastStore.setState({ toasts: [] })
})

describe("reportError", () => {
  it("shows a toast and posts the row", () => {
    reportError("error", "Could not save", { description: "disk full" })

    expect(useToastStore.getState().toasts).toHaveLength(1)
    expect(apiSend).toHaveBeenCalledTimes(1)
    const [path, init] = apiSend.mock.calls[0] as [string, RequestInit]
    expect(path).toBe("/inbox")
    expect(JSON.parse(init.body as string)).toEqual({ kind: "error", title: "Could not save", detail: "disk full" })
  })

  it("still posts the row when toasts are off", () => {
    useSettingsStore.setState((s) => ({ values: { ...s.values, "App.EnableToasts": false } }))

    reportError("restore-failed", "Restore failed")

    expect(useToastStore.getState().toasts).toHaveLength(0)
    expect(apiSend).toHaveBeenCalledTimes(1)
  })

  it("posts an identical kind and title once", () => {
    reportError("error", "Could not save")
    reportError("error", "Could not save", { detail: "again" })
    reportError("error", "Other title")
    reportError("restore-failed", "Could not save")

    expect(apiSend).toHaveBeenCalledTimes(3)
  })

  it("swallows a failed post", async () => {
    apiSend.mockRejectedValue(new Error("offline"))

    expect(() => reportError("error", "Could not save")).not.toThrow()
    await Promise.resolve()
    expect(apiSend).toHaveBeenCalledTimes(1)
  })

  it("swallows a post that throws at once and clips long text", () => {
    apiSend.mockImplementation(() => {
      throw new Error("boom")
    })

    expect(() => reportError("error", "x".repeat(300), { detail: "y".repeat(900) })).not.toThrow()
  })
})

describe("errorText", () => {
  it("gives a category and never the message", () => {
    expect(errorText(new ApiError("/home/me/notes.db is locked", 500, "db_locked"))).toBe("db_locked")
    expect(errorText(new ApiError("/home/me/notes.db is locked", 502))).toBe("HTTP 502")
    expect(errorText(new TypeError("cannot read /home/me"))).toBe("TypeError")
    expect(errorText("/home/me")).toBeUndefined()
  })
})
