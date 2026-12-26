// @vitest-environment jsdom

// Every web write that leaves the app carries the window's origin. No echo is then mistaken for another window's.

import { afterEach, describe, expect, it, vi } from "vitest"

import { exportRequest } from "@/api/export-file"
import { getPageOrigin, ORIGIN_HEADER } from "@/events/origin"
import { gradeCard } from "@/flashcards/session/api"

function stubFetch(): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(() =>
    Promise.resolve(new Response(JSON.stringify({}), { status: 200, headers: { "Content-Type": "application/json" } })),
  )
  vi.stubGlobal("fetch", fetchMock)
  return fetchMock
}

function sentOrigin(fetchMock: ReturnType<typeof vi.fn>): string | null {
  const init = fetchMock.mock.calls[0][1] as RequestInit
  return new Headers(init.headers).get(ORIGIN_HEADER)
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("the origin header on raw requests", () => {
  it("is sent when a card is graded", async () => {
    const fetchMock = stubFetch()

    await gradeCard("s", { cardId: "c", grade: "good", revision: 0 })

    expect(sentOrigin(fetchMock)).toBe(getPageOrigin())
  })

  it("is sent on an export request", async () => {
    const fetchMock = stubFetch()

    await exportRequest("/notes/n/export", { method: "POST" })

    expect(sentOrigin(fetchMock)).toBe(getPageOrigin())
  })
})
