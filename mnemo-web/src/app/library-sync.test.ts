// @vitest-environment jsdom

import { QueryClient, QueryObserver } from "@tanstack/react-query"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { getPageOrigin } from "@/events/origin"
import { notifySubscribers, resetSubscribersForTests } from "@/events/subscribers"
import { EventType } from "@/events/types"
import { installLibrarySync } from "./library-sync"

let client: QueryClient
let invalidate: ReturnType<typeof vi.spyOn>
let off: () => void

function libraryChanged(scope: string, origin: string | null, extra: string[] = []): void {
  const origins = [...(origin ? [origin] : []), ...extra]
  notifySubscribers({ type: EventType.LibraryChanged, data: { scope, origins, unknown: origin === null } })
}

/** The query keys the client was told to refetch. */
function invalidated(): unknown[] {
  return invalidate.mock.calls.map((call: unknown[]) => (call[0] as { queryKey: unknown }).queryKey)
}

beforeEach(() => {
  client = new QueryClient()
  invalidate = vi.spyOn(client, "invalidateQueries")
  off = installLibrarySync(client)
})

afterEach(() => {
  off()
  resetSubscribersForTests()
})

describe("library sync", () => {
  it("refetches the notes tree and summaries but not note bodies", () => {
    libraryChanged("notes", "another-window")

    expect(invalidated()).toEqual([["library"], ["databases", "list"], ["notes"]])
    const options = invalidate.mock.calls[2][0] as { predicate: (query: { queryKey: unknown[] }) => boolean }
    expect(options.predicate({ queryKey: ["notes", "list"] })).toBe(true)
    expect(options.predicate({ queryKey: ["notes", "folders"] })).toBe(true)
    expect(options.predicate({ queryKey: ["notes", "note", "n"] })).toBe(false)
  })

  it("refetches the flashcard library, decks and card browser", () => {
    libraryChanged("flashcards", null)

    expect(invalidated()).toEqual([
      ["library"],
      ["flashcards", "library"],
      ["flashcards", "deck"],
      ["flashcards", "browse"],
    ])
  })

  it("refetches the shared tree and every module list but not note bodies after a folder write elsewhere", () => {
    libraryChanged("library", "another-window")

    expect(invalidated()).toEqual([["library"], ["databases", "list"], ["notes"], ["flashcards"], ["mindmap"]])
    const options = invalidate.mock.calls[2][0] as { predicate: (query: { queryKey: unknown[] }) => boolean }
    expect(options.predicate({ queryKey: ["notes", "note", "n"] })).toBe(false)
  })

  it("forgets closed notes after a folder write elsewhere, since the folder can have taken them", () => {
    client.setQueryData(["notes", "note", "idle"], { id: "idle" })

    libraryChanged("library", "another-window")

    expect(client.getQueryData(["notes", "note", "idle"])).toBeUndefined()
  })

  it("reads only the database queries again for the databases scope, not the tree or the note library", () => {
    libraryChanged("databases", "another-window")

    expect(invalidated()).toEqual([["databases"]])
  })

  it("reads only the databases a notice names", () => {
    notifySubscribers({
      type: EventType.LibraryChanged,
      data: { scope: "databases", origins: ["another-window"], unknown: false, databaseIds: ["a", "b"] },
    })

    expect(invalidated()).toEqual([["databases", "list"], ["databases", "database", "a"], ["databases", "database", "b"]])
  })

  it("skips the echo of this window's own database writes", () => {
    libraryChanged("databases", getPageOrigin())

    expect(invalidate).not.toHaveBeenCalled()
  })

  it("refetches the databases for a database write whose origin is unknown", () => {
    libraryChanged("databases", null)

    expect(invalidated()).toEqual([["databases"]])
  })

  it("skips the echo of this window's own writes", () => {
    libraryChanged("notes", getPageOrigin())
    libraryChanged("flashcards", getPageOrigin())

    expect(invalidate).not.toHaveBeenCalled()
  })

  it("refetches for a write whose origin is unknown, as an AI edit is", () => {
    libraryChanged("notes", null)

    expect(invalidated()).toEqual([["library"], ["databases", "list"], ["notes"]])
  })

  it("refetches when one writer in a burst is another window or unnamed", () => {
    libraryChanged("notes", getPageOrigin(), ["another-window"])
    notifySubscribers({
      type: EventType.LibraryChanged,
      data: { scope: "notes", origins: [getPageOrigin()], unknown: true },
    })

    expect(invalidated()).toEqual([["library"], ["databases", "list"], ["notes"], ["library"], ["databases", "list"], ["notes"]])
  })

  it("reads everything again after the event stream reconnects", () => {
    client.setQueryData(["notes", "note", "idle"], { id: "idle" })

    notifySubscribers({ type: EventType.Reconnected, data: null })

    expect(invalidated()).toContainEqual(["flashcards", "library"])
    expect(invalidated()).toContainEqual(["notes"])
    expect(client.getQueryData(["notes", "note", "idle"])).toBeUndefined()
  })

  it("reads the databases again after the event stream reconnects", () => {
    notifySubscribers({ type: EventType.Reconnected, data: null })

    expect(invalidated()).toContainEqual(["databases"])
  })

  it("forgets a cached note nobody has open, and keeps one that is open", () => {
    client.setQueryData(["notes", "note", "idle"], { id: "idle" })
    client.setQueryData(["notes", "note", "open"], { id: "open" })
    const unsubscribe = new QueryObserver(client, {
      queryKey: ["notes", "note", "open"],
      queryFn: () => ({ id: "open" }),
      staleTime: Infinity,
    }).subscribe(() => undefined)

    for (const noteId of ["idle", "open"]) {
      notifySubscribers({
        type: EventType.NoteChanged,
        data: { noteId, ver: 3, kind: "content", origin: "another-window" },
      })
    }

    expect(client.getQueryData(["notes", "note", "idle"])).toBeUndefined()
    expect(client.getQueryData(["notes", "note", "open"])).toBeDefined()
    unsubscribe()
  })

  it("stops listening once removed", () => {
    off()

    libraryChanged("notes", null)

    expect(invalidate).not.toHaveBeenCalled()
  })
})
