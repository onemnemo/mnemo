import { describe, expect, it } from "vitest"

import type { DeckSummaryDto } from "@/api/types"
import type { LibraryFolder } from "@/library/types"

import { buildLibrary, decksInScope } from "./tree"

// The helpers read only these fields.
const deck = (id: string, name: string, due = 0, folderId: string | null = null): DeckSummaryDto =>
  ({ id, name, folderId, totalCards: 10, retentionPercent: 90, dueCounts: { new: 0, learning: 0, due, total: due } }) as DeckSummaryDto

const folder = (id: string, parentId: string | null = null, order = 0): LibraryFolder => ({ id, name: id, parentId, order })

const build = (options: Partial<Parameters<typeof buildLibrary>[0]>) =>
  buildLibrary({ folders: [], decks: [], search: "", sort: "name", collapsed: new Set(), ...options })

describe("decksInScope", () => {
  const decks = [deck("a", "Spanish"), deck("b", "Biology")]

  it("keeps every deck without a search", () => {
    expect(decksInScope(decks, "  ")).toHaveLength(2)
  })

  it("narrows to the decks whose name matches", () => {
    expect(decksInScope(decks, "bio").map((d) => d.id)).toEqual(["b"])
  })
})

describe("buildLibrary", () => {
  it("lists loose decks in one flat level, most due first", () => {
    const { rows, totals } = build({ decks: [deck("a", "A", 1), deck("b", "B", 5)], sort: "due" })
    expect(rows.map((row) => [row.id, row.depth])).toEqual([["b", 0], ["a", 0]])
    expect(totals).toMatchObject({ deckCount: 2, due: 6, cardCount: 20 })
  })

  it("totals only the decks a search leaves in scope", () => {
    const { rows, totals } = build({ decks: [deck("a", "Alpha"), deck("b", "Beta")], search: "alp" })
    expect(rows).toHaveLength(1)
    expect(totals.deckCount).toBe(1)
  })

  it("nests subfolders before the decks of their parent", () => {
    const { rows } = build({
      folders: [folder("lang"), folder("es", "lang")],
      decks: [deck("d1", "Verbs", 0, "es"), deck("d2", "Grammar", 0, "lang"), deck("d3", "Loose")],
    })
    expect(rows.map((row) => [row.id, row.depth])).toEqual([["lang", 0], ["es", 1], ["d1", 2], ["d2", 1], ["d3", 0]])
  })

  it("hides the contents of a collapsed folder and sums their counts onto it", () => {
    const { rows } = build({
      folders: [folder("lang")],
      decks: [deck("d1", "Verbs", 3, "lang"), deck("d2", "Grammar", 4, "lang")],
      collapsed: new Set(["lang"]),
    })
    expect(rows.map((row) => row.id)).toEqual(["lang"])
    const only = rows[0]
    expect(only.kind === "folder" && only.counts).toMatchObject({ due: 7, deckCount: 2 })
  })

  it("draws a deck whose folder is gone at the root", () => {
    const { rows } = build({ decks: [deck("d1", "Verbs", 0, "deleted")] })
    expect(rows.map((row) => [row.id, row.depth])).toEqual([["d1", 0]])
  })

  it("keeps the folders above a match and drops the rest while searching", () => {
    const { rows } = build({
      folders: [folder("lang"), folder("sci")],
      decks: [deck("d1", "Verbs", 0, "lang"), deck("d2", "Cells", 0, "sci")],
      search: "verb",
    })
    expect(rows.map((row) => row.id)).toEqual(["lang", "d1"])
  })
})

describe("self-parented folders", () => {
  it("draws a folder that is its own parent at the root", () => {
    const { rows } = build({ folders: [folder("loop", "loop")], decks: [deck("a", "A", 0, "loop")] })
    expect(rows.map((row) => [row.kind, row.id, row.depth])).toEqual([
      ["folder", "loop", 0],
      ["deck", "a", 1],
    ])
  })
})
