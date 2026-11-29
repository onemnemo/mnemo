import { describe, expect, it } from "vitest"

import type { DeckSummaryDto, FolderDto } from "@/api/types"

import { deckOptions, groupDeckOptions } from "./deck-options"

const deck = (id: string, name: string, folderId: string | null, icon: string | null = null) =>
  ({ id, name, folderId, icon }) as DeckSummaryDto
const folder = (id: string, name: string) => ({ id, name, parentId: null, order: 0 }) as FolderDto

const folders = [folder("f1", "Biology"), folder("f2", "Anatomy")]
const decks = [
  deck("d1", "Cells", "f1"),
  deck("d2", "Megadeck", null, "🧠"),
  deck("d3", "Intro", "f2"),
  deck("d4", "Fysikk", null),
  deck("d5", "Intro", "f1"),
]

describe("deckOptions", () => {
  it("puts root decks first, then folders by name, and keeps the icon", () => {
    const options = deckOptions(decks, folders)
    expect(options.map((o) => o.pathLabel)).toEqual(["Fysikk", "Megadeck", "Anatomy / Intro", "Biology / Cells", "Biology / Intro"])
    expect(options.find((o) => o.id === "d2")?.icon).toBe("🧠")
  })
})

describe("groupDeckOptions", () => {
  const options = deckOptions(decks, folders)

  it("groups by folder with the root decks unlabelled", () => {
    const groups = groupDeckOptions(options, "")
    expect(groups.map((g) => [g.parent, g.options.map((o) => o.id)])).toEqual([
      ["", ["d4", "d2"]],
      ["Anatomy", ["d3"]],
      ["Biology", ["d1", "d5"]],
    ])
  })

  it("returns one flat group when searching, matching folder or deck name", () => {
    expect(groupDeckOptions(options, " intro ").flatMap((g) => g.options.map((o) => o.id))).toEqual(["d3", "d5"])
    expect(groupDeckOptions(options, "bio").flatMap((g) => g.options.map((o) => o.id))).toEqual(["d1", "d5"])
    expect(groupDeckOptions(options, "bio")).toHaveLength(1)
  })

  it("returns no groups when nothing matches", () => {
    expect(groupDeckOptions(options, "zzz")).toEqual([])
  })
})
