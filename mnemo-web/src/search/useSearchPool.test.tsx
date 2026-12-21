// @vitest-environment jsdom

import { act } from "react"
import { createRoot } from "react-dom/client"
import { describe, expect, it, vi } from "vitest"

import { tagList } from "./model"
import { useSearchPool, type SearchPool } from "./useSearchPool"

vi.mock("@/flashcards/api", () => ({
  useDecksQuery: () => ({ data: [{ id: "d1", name: "Deck", folderId: null, tags: ["bio"], description: null, lastStudied: null, dueCounts: { total: 0 } }] }),
}))
vi.mock("@/library/api", () => ({ useLibraryData: () => ({ folders: [], items: [] }) }))
vi.mock("@/mindmap/api", () => ({ useMindmapListQuery: () => ({ data: [] }) }))
vi.mock("@/nav/store", () => ({ useNavCategories: () => [] }))
const NOTES = [
  { id: "n1", title: "Page", folderId: null, emoji: null, modifiedAt: "2026-11-01T00:00:00Z", tags: ["bio", "exam"] },
  { id: "host", title: "Films", folderId: null, emoji: "🎬", modifiedAt: "2026-11-01T00:00:00Z", tags: [], pageDatabaseId: "films" },
  { id: "r1", title: "", folderId: null, emoji: null, modifiedAt: "2026-11-01T00:00:00Z", tags: [], databaseId: "films" },
  { id: "r2", title: "Lost", folderId: null, emoji: null, modifiedAt: "2026-11-01T00:00:00Z", tags: [], databaseId: "gone" },
]
const DATABASES = [
  { id: "films", title: "Films", placement: "page", hostNoteId: "host", isLive: true, updatedAt: "2026-11-02T00:00:00Z" },
  { id: "books", title: "Reading list", placement: "inline", hostNoteId: "n1", isLive: true, updatedAt: "2026-11-02T00:00:00Z" },
  { id: "gone", title: "Old", placement: "page", hostNoteId: "trashed", isLive: false, updatedAt: "2026-11-02T00:00:00Z" },
]
vi.mock("@/notes/api", () => ({ useNotesQuery: () => ({ data: NOTES }) }))
vi.mock("@/databases/places", async (original) => {
  const { buildPlaces } = await original<typeof import("@/databases/places")>()
  return { useDatabasePlaces: () => buildPlaces(DATABASES, NOTES as never, "Untitled database") }
})

describe("useSearchPool", () => {
  it("names the database of a row, lists live databases and leaves out rows of the others", () => {
    let pool!: SearchPool
    function Probe() {
      pool = useSearchPool()
      return null
    }
    act(() => createRoot(document.createElement("div")).render(<Probe />))
    expect(pool.hits.find((hit) => hit.id === "note:r1")?.place).toBe("Films")
    expect(pool.hits.some((hit) => hit.id === "note:r2")).toBe(false)
    expect([...pool.hidden]).toEqual(["r2"])
    expect(pool.hits.find((hit) => hit.id === "note:host")?.icon).toBe("notes/database")
    expect(pool.hits.find((hit) => hit.id === "note:n1")?.icon).toBe("notes/page")
    const databases = pool.hits.filter((hit) => hit.kind === "database")
    expect(databases.map((hit) => [hit.title, hit.place, hit.href, hit.pageNoteId, hit.emoji])).toEqual([
      ["Films", undefined, "#/notes/host", "host", "🎬"],
      ["Reading list", "Page", "#/notes/n1", undefined, undefined],
    ])
  })

  it("carries the tags of pages and decks, so the # scope can list them", () => {
    let pool!: SearchPool
    function Probe() {
      pool = useSearchPool()
      return null
    }
    act(() => createRoot(document.createElement("div")).render(<Probe />))
    expect(pool.hits.find((hit) => hit.id === "note:n1")?.tags).toEqual(["bio", "exam"])
    expect(tagList(pool.hits)).toEqual([
      { tag: "bio", count: 2 },
      { tag: "exam", count: 1 },
    ])
  })
})
