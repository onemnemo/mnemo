// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest"

import { ApiError } from "@/api/client"
import type { StudySessionDto } from "@/api/types"

import { gradeCard, undoGrade } from "./api"

function session(overrides: Partial<StudySessionDto> = {}): StudySessionDto {
  return {
    sessionId: "s1",
    revision: 5,
    deckId: "d1",
    deckName: "Deck",
    mode: "review",
    scope: "due",
    writesSchedule: true,
    autoReveal: "off",
    startedEmpty: false,
    isFinished: false,
    canUndo: true,
    graded: 1,
    current: null,
    progress: { new: 0, learning: 1, due: 0, completed: 0, total: 1 },
    intervals: null,
    ...overrides,
  }
}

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

afterEach(() => {
  vi.unstubAllGlobals()
  delete window.__MNEMO_TOKEN__
})

describe("gradeCard", () => {
  it("posts the card id and grade to the session's grade route", async () => {
    respondWith(200, session())

    await gradeCard("s1", { cardId: "card-a", grade: "good", revision: 4 })

    const { url, init } = lastRequest()
    expect(url).toBe("/api/study/sessions/s1/grade")
    expect(init.method).toBe("POST")
    expect(JSON.parse(init.body as string)).toEqual({ cardId: "card-a", grade: "good", revision: 4 })
  })

  it("recovers the live state after retrying a committed undo", async () => {
    const live = session({ graded: 1 })
    respondWith(409, live)
    await expect(undoGrade("s1", 4)).resolves.toEqual(live)
    expect(lastRequest().url).toBe("/api/study/sessions/s1/undo")
    expect(JSON.parse(String(lastRequest().init.body))).toEqual({ revision: 4 })
  })

  it("hands back the live state a stale-card 409 carries instead of throwing", async () => {
    const live = session({ graded: 2, current: null })
    respondWith(409, live)

    await expect(gradeCard("s1", { cardId: "card-a", grade: "good", revision: 4 })).resolves.toEqual(live)
  })

  it("still throws for any other failure", async () => {
    respondWith(404, { error: "unknown_session", message: "No study session 's1'." })

    await expect(gradeCard("s1", { cardId: "card-a", grade: "good", revision: 4 })).rejects.toBeInstanceOf(ApiError)
  })

  it("sends the bearer token when the host issued one", async () => {
    window.__MNEMO_TOKEN__ = "tok"
    respondWith(200, session())

    await gradeCard("s1", { cardId: "card-a", grade: "good", revision: 4 })

    expect(new Headers(lastRequest().init.headers).get("Authorization")).toBe("Bearer tok")
  })
})
