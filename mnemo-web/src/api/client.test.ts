// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest"

import { getPageOrigin, ORIGIN_HEADER } from "@/events/origin"
import { ApiError, apiFetch, apiFetchExpecting, apiFetchOptional, retryUnlessMissing } from "./client"

function respondWith(status: number, body: unknown): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify(body), {
          status,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    ),
  )
}

function lastRequest(): { url: string; init: RequestInit } {
  const mock = globalThis.fetch as unknown as { mock: { calls: [string, RequestInit][] } }
  const [url, init] = mock.mock.calls[mock.mock.calls.length - 1]
  return { url, init }
}

describe("retryUnlessMissing", () => {
  it("retries a failed read once and a missing one not at all", () => {
    expect(retryUnlessMissing(0, new ApiError("broken", 500))).toBe(true)
    expect(retryUnlessMissing(1, new ApiError("broken", 500))).toBe(false)
    expect(retryUnlessMissing(0, new TypeError("offline"))).toBe(true)
    expect(retryUnlessMissing(0, new ApiError("missing", 404))).toBe(false)
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  delete window.__MNEMO_TOKEN__
})

describe("apiFetchExpecting", () => {
  it("hands back the body of a status the caller expects", async () => {
    respondWith(409, { outcome: "Stale", ver: 12 })
    const result = await apiFetchExpecting<{ outcome: string; ver: number }>("/notes/n/content", [409])
    expect(result).toEqual({ status: 409, data: { outcome: "Stale", ver: 12 } })
  })

  it("still throws for a status the caller did not name", async () => {
    respondWith(500, { error: "boom" })
    await expect(apiFetchExpecting("/notes/n/content", [409])).rejects.toBeInstanceOf(ApiError)
  })

  it("hands back an ordinary success unchanged", async () => {
    respondWith(200, { outcome: "Applied", ver: 8 })
    const result = await apiFetchExpecting<{ ver: number }>("/notes/n/content", [409])
    expect(result).toEqual({ status: 200, data: { outcome: "Applied", ver: 8 } })
  })

  it("sends the bearer token like every other call", async () => {
    window.__MNEMO_TOKEN__ = "tok"
    respondWith(200, {})
    await apiFetchExpecting("/notes", [409])
    expect(new Headers(lastRequest().init.headers).get("Authorization")).toBe("Bearer tok")
  })
})

describe("apiFetch", () => {
  it("carries the error code out of the body", async () => {
    respondWith(404, { error: "unknown_note", message: "No note 'n'." })
    await expect(apiFetch("/notes/n")).rejects.toMatchObject({
      status: 404,
      code: "unknown_note",
      message: "No note 'n'.",
    })
  })

  it("sends the bearer token", async () => {
    window.__MNEMO_TOKEN__ = "tok"
    respondWith(200, {})
    await apiFetch("/notes")
    expect(new Headers(lastRequest().init.headers).get("Authorization")).toBe("Bearer tok")
  })
})

describe("the window's origin", () => {
  it("names this window on every call, so its own writes can be told from another's", async () => {
    respondWith(200, {})
    await apiFetch("/notes")
    expect(new Headers(lastRequest().init.headers).get(ORIGIN_HEADER)).toBe(getPageOrigin())
  })
})

describe("apiFetchOptional", () => {
  it("returns null for a successful empty response", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(null, { status: 204 }))))

    await expect(apiFetchOptional("/backups/restore-status")).resolves.toBeNull()
  })

  it("parses a successful response that has a body", async () => {
    respondWith(200, { success: true })

    await expect(apiFetchOptional("/backups/restore-status")).resolves.toEqual({ success: true })
  })
})
