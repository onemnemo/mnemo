import { describe, expect, it } from "vitest"

import { FILTER_KINDS, kindIcon, kindLabel, kindPluralLabel } from "./kinds"

const t = (_ns: string, key: string) => `Trash.${key}`

describe("trash kinds", () => {
  it("draws a library folder with the folder icon and its own label", () => {
    expect(kindIcon("library-folder")).toBe("common/folder")
    expect(kindLabel("library-folder", t)).toBe("Trash.KindLibraryFolder")
  })

  it("offers the library folder as a filter and no longer the per module folder kinds", () => {
    expect(FILTER_KINDS).toContain("library-folder")
    expect(FILTER_KINDS).not.toContain("note-folder")
    expect(FILTER_KINDS).not.toContain("deck-folder")
    expect(FILTER_KINDS).not.toContain("mindmap-folder")
  })

  it("names every filter kind in the plural for its chip", () => {
    expect(FILTER_KINDS.map((kind) => kindPluralLabel(kind, t))).toEqual([
      "Trash.KindPluralNote",
      "Trash.KindPluralMindmap",
      "Trash.KindPluralDeck",
      "Trash.KindPluralCard",
      "Trash.KindPluralFact",
      "Trash.KindPluralLibraryFolder",
    ])
    expect(kindPluralLabel("note-folder", t)).toBe("note-folder")
  })

  it("falls back to the raw kind for one it does not know", () => {
    expect(kindLabel("note-folder", t)).toBe("note-folder")
    expect(kindIcon("note-folder")).toBe("common/trash")
  })
})
