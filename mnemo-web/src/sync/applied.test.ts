import { QueryClient, QueryObserver } from "@tanstack/react-query"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { libraryKey } from "@/flashcards/api"
import { mapKey, mindmapLibraryKey } from "@/mindmap/api"
import { noteKey, notesKey } from "@/notes/api"
import { overviewKey } from "@/overview/api"

import { appliedIds, onSyncApplied, refreshAppliedChanges } from "./applied"

let client: QueryClient
const stops: (() => void)[] = []

/** A query with someone watching it, the way an open page holds one. Returns its fetch counter. */
function watched(key: readonly unknown[]) {
  const fetches = vi.fn(() => Promise.resolve({}))
  const observer = new QueryObserver(client, { queryKey: key, queryFn: fetches })
  stops.push(observer.subscribe(() => {}))
  return fetches
}

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

const invalidated = (key: readonly unknown[]) => client.getQueryState(key)?.isInvalidated

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})

afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  client.clear()
})

describe("refreshAppliedChanges", () => {
  it("refetches the notes list but only marks an open note stale", async () => {
    const list = watched([...notesKey, "list"])
    const note = watched(noteKey("n1"))
    const other = watched(noteKey("n2"))
    await settle()

    refreshAppliedChanges({ kinds: ["note"], ids: { note: ["n1"] } }, client, async () => {})
    await settle()

    expect(list).toHaveBeenCalledTimes(2)
    // The open editor saves against the version it loaded; refetching would hand it the remote one.
    expect(note).toHaveBeenCalledTimes(1)
    expect(invalidated(noteKey("n1"))).toBe(true)
    expect(invalidated(noteKey("n2"))).toBe(false)
    expect(other).toHaveBeenCalledTimes(1)
  })

  it("marks every note stale when the host sent only the kind", async () => {
    watched(noteKey("n1"))
    watched(noteKey("n2"))
    await settle()
    refreshAppliedChanges({ kinds: ["note"], ids: {} }, client, async () => {})
    expect(invalidated(noteKey("n1"))).toBe(true)
    expect(invalidated(noteKey("n2"))).toBe(true)
  })

  it("refetches the map library and leaves an open map to its editor", async () => {
    const library = watched(mindmapLibraryKey)
    const map = watched(mapKey("m1"))
    await settle()
    refreshAppliedChanges({ kinds: ["mindmap"], ids: { mindmap: ["m1"] } }, client, async () => {})
    await settle()
    expect(library).toHaveBeenCalledTimes(2)
    expect(map).toHaveBeenCalledTimes(1)
    expect(invalidated(mapKey("m1"))).toBe(true)
  })

  it("refetches flashcards and the overview for any flashcard kind", async () => {
    const decks = watched(libraryKey)
    const overview = watched([...overviewKey, "layout"])
    const notes = watched([...notesKey, "list"])
    await settle()
    refreshAppliedChanges({ kinds: ["flashcard-review-day"], ids: {} }, client, async () => {})
    await settle()
    expect(decks).toHaveBeenCalledTimes(2)
    expect(overview).toHaveBeenCalledTimes(2)
    expect(notes).toHaveBeenCalledTimes(1)
  })

  it("reloads settings only when a setting was applied", () => {
    const reload = vi.fn(() => Promise.resolve())
    refreshAppliedChanges({ kinds: ["note"], ids: {} }, client, reload)
    expect(reload).not.toHaveBeenCalled()
    refreshAppliedChanges({ kinds: ["setting"], ids: { setting: ["Appearance.Theme"] } }, client, reload)
    expect(reload).toHaveBeenCalledOnce()
  })

  it("tells open editors what changed", () => {
    const listener = vi.fn()
    const stop = onSyncApplied(listener)
    const event = { kinds: ["mindmap"], ids: { mindmap: ["m1"] } }
    refreshAppliedChanges(event, client, async () => {})
    stop()
    refreshAppliedChanges(event, client, async () => {})
    expect(listener).toHaveBeenCalledExactlyOnceWith(event)
  })
})

describe("appliedIds", () => {
  it("separates listed ids, a whole kind and an untouched kind", () => {
    const event = { kinds: ["note", "mindmap"], ids: { note: ["a"] } }
    expect(appliedIds(event, "note")).toEqual(["a"])
    expect(appliedIds(event, "mindmap")).toBe("all")
    expect(appliedIds(event, "setting")).toBeNull()
  })
})
