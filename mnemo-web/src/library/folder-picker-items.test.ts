import { describe, expect, it } from "vitest"

import { folderPickerEntries } from "./folder-picker-items"
import type { LibraryFolder } from "./types"

const folder = (id: string, name: string, parentId: string | null, order = 0): LibraryFolder => ({ id, name, parentId, order })

const folders = [
  folder("b", "Biology", null, 1),
  folder("a", "Anatomy", null, 0),
  folder("b2", "Exam revision", "b", 1),
  folder("b1", "Cells", "b", 0),
  folder("b1x", "Notes", "b1"),
  folder("n", "Notes", null, 2),
]

describe("folderPickerEntries", () => {
  it("lists the tree in library order with depths", () => {
    expect(folderPickerEntries(folders, "").map((e) => [e.label, e.depth])).toEqual([
      ["Anatomy", 0],
      ["Biology", 0],
      ["Cells", 1],
      ["Notes", 2],
      ["Exam revision", 1],
      ["Notes", 0],
    ])
  })

  it("returns matches flat, named by their path", () => {
    expect(folderPickerEntries(folders, " notes ").map((e) => [e.label, e.depth])).toEqual([
      ["Biology / Cells / Notes", 0],
      ["Notes", 0],
    ])
  })

  it("still lists folders caught in a parent loop", () => {
    const looped = [folder("x", "X", "y"), folder("y", "Y", "x")]
    expect(folderPickerEntries(looped, "").map((e) => e.id).sort()).toEqual(["x", "y"])
  })
})
