import { describe, expect, it } from "vitest"

import type { LibraryItem } from "@/library/types"

import { describeTab, indexLibrary, isDeadRoute, type TabLabels } from "./labels"

const labels: TabLabels = {
  home: "Home",
  notes: "Notes",
  decks: "Decks",
  maps: "Maps",
  browse: "Browse cards",
  trash: "Trash",
  untitledNote: "Untitled note",
  untitledMap: "Untitled map",
  study: "Study",
  studyAll: "Study all",
  studyOf: (deck) => `Study: ${deck}`,
  test: "Test",
  testOf: (deck) => `Test: ${deck}`,
}

const item = (kind: LibraryItem["kind"], id: string, title: string, extra: Partial<LibraryItem> = {}): LibraryItem => ({
  id,
  kind,
  title,
  folderId: null,
  order: 0,
  parentNoteId: null,
  ...extra,
})

const library = indexLibrary([
  item("note", "n1", "Anatomy", { icon: "🫀" }),
  item("note", "n2", "Cells", { parentNoteId: "n1" }),
  item("note", "n3", "  "),
  item("note", "n4", "Tasks", { pageDatabaseId: "db" }),
  item("deck", "d1", "Biology"),
  item("map", "m1", "Pathways"),
])

const tab = (route: string) => describeTab("k", route, library, labels)

describe("what a tab is called", () => {
  it("uses the fixed label for a page with no item", () => {
    expect(tab("overview").title).toBe("Home")
    expect(tab("notes").title).toBe("Notes")
    expect(tab("flashcards").title).toBe("Decks")
    expect(tab("mindmap").title).toBe("Maps")
    expect(tab("flashcard-browse").title).toBe("Browse cards")
    expect(tab("trash").title).toBe("Trash")
    expect(tab("trash").icon).toBe("trash-2")
  })

  it("uses a note's title and its own emoji", () => {
    expect(tab("notes/n1")).toMatchObject({ title: "Anatomy", emoji: "🫀", parents: [] })
  })

  it("gives the page of a database its own icon", () => {
    expect(tab("notes/n4").icon).toBe("notes/database")
    expect(tab("notes/n2").icon).toBe("notes/page")
  })

  it("lists the notes above a nested one, topmost first", () => {
    expect(tab("notes/n2").parents).toEqual(["Anatomy"])
  })

  it("calls a note with a blank title untitled, and one the library lacks the same", () => {
    expect(tab("notes/n3").title).toBe("Untitled note")
    expect(tab("notes/unknown").title).toBe("Untitled note")
  })

  it("uses a deck's or a map's title", () => {
    expect(tab("flashcard-deck/d1").title).toBe("Biology")
    expect(tab("mindmap/m1").title).toBe("Pathways")
    expect(tab("mindmap/unknown").title).toBe("Untitled map")
  })

  it("names a study or test tab for its deck when the deck is known", () => {
    expect(tab("flashcard-session/d1/review/due").title).toBe("Study: Biology")
    expect(tab("flashcard-session/nope/review/due").title).toBe("Study")
    expect(tab("flashcard-session/all/review/due").title).toBe("Study all")
    expect(tab("flashcard-test/d1").title).toBe("Test: Biology")
    expect(tab("flashcard-test/nope").title).toBe("Test")
  })
})

describe("a route whose item is gone", () => {
  it("is dead only when the library has loaded without it", () => {
    expect(isDeadRoute("notes/n1", library)).toBe(false)
    expect(isDeadRoute("notes/gone", library)).toBe(true)
    expect(isDeadRoute("flashcard-deck/gone", library)).toBe(true)
    expect(isDeadRoute("mindmap/gone", library)).toBe(true)
  })

  it("is never dead for a page that opens no item", () => {
    expect(isDeadRoute("overview", library)).toBe(false)
    expect(isDeadRoute("notes", library)).toBe(false)
    expect(isDeadRoute("trash", library)).toBe(false)
  })
})
