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
vi.mock("@/notes/api", () => ({
  useNotesQuery: () => ({ data: [{ id: "n1", title: "Page", folderId: null, emoji: null, modifiedAt: "2026-11-01T00:00:00Z", tags: ["bio", "exam"] }] }),
}))

describe("useSearchPool", () => {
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
