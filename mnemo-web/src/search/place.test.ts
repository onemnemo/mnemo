import { describe, expect, it } from "vitest"

import type { LibraryItem } from "@/library/types"

import { folderOfRoute } from "./place"

const items: LibraryItem[] = [
  { id: "n1", kind: "note", title: "A", folderId: "f1", order: 0, parentNoteId: null },
  { id: "d1", kind: "deck", title: "B", folderId: null, order: 0, parentNoteId: null },
  { id: "m1", kind: "map", title: "C", folderId: "f2", order: 0, parentNoteId: null },
]

describe("folderOfRoute", () => {
  it("reads the folder of a page, deck or map", () => {
    expect(folderOfRoute("notes/n1", items)).toBe("f1")
    expect(folderOfRoute("mindmap/m1", items)).toBe("f2")
    expect(folderOfRoute("flashcard-deck/d1", items)).toBeNull()
  })

  it("is the root for other routes and unknown items", () => {
    expect(folderOfRoute("overview", items)).toBeNull()
    expect(folderOfRoute("notes/gone", items)).toBeNull()
    expect(folderOfRoute(null, items)).toBeNull()
  })
})
