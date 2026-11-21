// @vitest-environment jsdom

import { QueryClient } from "@tanstack/react-query"
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest"

import type { NoteDto, NoteSummaryDto } from "@/api/types"
import { noteKey, noteListKey } from "@/notes/api"

import { PEEK_SETTLE_MS, watchNoteVersion } from "./keep-fresh"

const ID = "n1"

let client: QueryClient
let stop: () => void
let stale: Mock<() => void>
let shown: number | undefined

function watch(): void {
  stop = watchNoteVersion(client, ID, () => shown, stale)
}

const note = (ver: number) => ({ id: ID, ver }) as unknown as NoteDto

beforeEach(() => {
  vi.useFakeTimers()
  client = new QueryClient()
  stale = vi.fn()
  shown = 1
})

afterEach(() => {
  stop()
  vi.useRealTimers()
})

describe("keeping the peek fresh", () => {
  it("reports a newer note once the cache has been quiet", () => {
    watch()
    client.setQueryData(noteKey(ID), note(2))

    vi.advanceTimersByTime(PEEK_SETTLE_MS - 1)
    expect(stale).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    expect(stale).toHaveBeenCalledTimes(1)
  })

  it("waits out a burst of autosaves and reports once", () => {
    watch()
    for (const ver of [2, 3, 4]) {
      client.setQueryData(noteKey(ID), note(ver))
      vi.advanceTimersByTime(PEEK_SETTLE_MS - 100)
    }
    expect(stale).not.toHaveBeenCalled()

    vi.advanceTimersByTime(100)
    expect(stale).toHaveBeenCalledTimes(1)
  })

  it("says nothing when the cache holds the version the peek shows", () => {
    watch()
    client.setQueryData(noteKey(ID), note(1))
    vi.advanceTimersByTime(PEEK_SETTLE_MS)
    expect(stale).not.toHaveBeenCalled()
  })

  it("follows the library list, which is what another window or sync refreshes", () => {
    watch()
    client.setQueryData(noteListKey, [{ id: ID, ver: 5 }, { id: "other", ver: 9 }] as unknown as NoteSummaryDto[])
    vi.advanceTimersByTime(PEEK_SETTLE_MS)
    expect(stale).toHaveBeenCalledTimes(1)
  })

  it("ignores another note", () => {
    watch()
    client.setQueryData(noteKey("other"), note(9))
    vi.advanceTimersByTime(PEEK_SETTLE_MS)
    expect(stale).not.toHaveBeenCalled()
  })

  it("stops listening when it is stopped", () => {
    watch()
    client.setQueryData(noteKey(ID), note(2))
    stop()
    vi.advanceTimersByTime(PEEK_SETTLE_MS)
    expect(stale).not.toHaveBeenCalled()
  })

  it("never fetches by itself", () => {
    watch()
    client.setQueryData(noteKey(ID), note(2))
    vi.advanceTimersByTime(PEEK_SETTLE_MS)
    expect(client.isFetching()).toBe(0)
  })
})
