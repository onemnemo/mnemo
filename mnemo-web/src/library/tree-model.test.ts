import { describe, expect, it } from "vitest"

import { buildLibraryTree, hiddenKindCounts, noteHierarchyOf, treeKeyOf, type TreeRow } from "./tree-model"
import type { LibraryFilter, LibraryFolder, LibraryItem } from "./types"

const folder = (id: string, parentId: string | null = null, order = 0, name = id): LibraryFolder => ({ id, name, parentId, order })
const item = (id: string, kind: LibraryItem["kind"], folderId: string | null = null, over: Partial<LibraryItem> = {}): LibraryItem => ({
  id,
  kind,
  title: id,
  folderId,
  order: 0,
  parentNoteId: null,
  ...over,
})

function build(folders: LibraryFolder[], items: LibraryItem[], filter: LibraryFilter = "all", open = new Set<string>()): TreeRow[] {
  return buildLibraryTree({ folders, items, filter, collapsed: new Set(), expandedNotes: open })
}

const keys = (rows: TreeRow[]) => rows.map(treeKeyOf)

describe("order inside a folder", () => {
  it("draws folders first, then pages, then decks, then maps", () => {
    const rows = build(
      [folder("f"), folder("g", null, 1)],
      [item("m", "map"), item("d", "deck"), item("n", "note"), item("fm", "map", "f"), item("fn", "note", "f")],
    )
    expect(keys(rows)).toEqual(["folder:f", "note:fn", "map:fm", "folder:g", "note:n", "deck:d", "map:m"])
  })

  it("orders folders and items by their stored order, then by name", () => {
    const rows = build(
      [folder("b", null, 1, "b"), folder("a", null, 1, "a"), folder("z", null, 0, "z")],
      [item("y", "deck", null, { order: 1, title: "y" }), item("x", "deck", null, { order: 0, title: "x" })],
    )
    expect(keys(rows)).toEqual(["folder:z", "folder:a", "folder:b", "deck:x", "deck:y"])
  })

  it("draws a folder under a missing parent at the root", () => {
    const rows = build([folder("lost", "gone")], [item("n", "note", "gone")])
    expect(keys(rows)).toEqual(["folder:lost", "note:n"])
    expect(rows[0].depth).toBe(0)
  })

  it("keeps a child page under its parent when both share a folder", () => {
    const items = [item("p", "note", "f"), item("c", "note", "f", { parentNoteId: "p" })]
    expect(keys(build([folder("f")], items))).toEqual(["folder:f", "note:p"])
    const open = build([folder("f")], items, "all", new Set(["p"]))
    expect(open.map((row) => [treeKeyOf(row), row.depth])).toEqual([
      ["folder:f", 0],
      ["note:p", 1],
      ["note:c", 2],
    ])
  })

  it("draws a child page at the top of its own folder when the parent is elsewhere", () => {
    const rows = build([folder("f"), folder("g", null, 1)], [item("p", "note", "f"), item("c", "note", "g", { parentNoteId: "p" })])
    expect(keys(rows)).toEqual(["folder:f", "note:p", "folder:g", "note:c"])
  })

  it("hides the rows of a closed folder", () => {
    const rows = buildLibraryTree({
      folders: [folder("f")],
      items: [item("n", "note", "f")],
      filter: "all",
      collapsed: new Set(["f"]),
      expandedNotes: new Set(),
    })
    expect(keys(rows)).toEqual(["folder:f"])
    expect(rows[0]).toMatchObject({ expanded: false, count: 1 })
  })
})

describe("the kind filter", () => {
  const folders = [folder("bio"), folder("deep", "bio"), folder("cards"), folder("empty", null, 3), folder("mix", null, 4)]
  const items = [
    item("n1", "note", "bio"),
    item("d1", "deck", "deep"),
    item("d2", "deck", "cards"),
    item("m1", "map", "mix"),
    item("n2", "note", "mix"),
    item("loose", "map"),
  ]

  it("shows every folder under All", () => {
    expect(build(folders, items).filter((row) => row.kind === "folder")).toHaveLength(5)
  })

  it("keeps a folder with the kind somewhere below it and drops the other kinds", () => {
    const rows = build(folders, items, "deck")
    expect(keys(rows)).toEqual(["folder:bio", "folder:deep", "deck:d1", "folder:cards", "deck:d2", "folder:empty"])
  })

  it("hides a folder that holds only other kinds and keeps empty ones", () => {
    const rows = build(folders, items, "map")
    expect(keys(rows)).toEqual(["folder:empty", "folder:mix", "map:m1", "map:loose"])
  })

  it("counts only the shown kind in each folder", () => {
    const rows = build(folders, items, "note")
    expect(rows.find((row) => row.kind === "folder" && row.id === "mix")).toMatchObject({ count: 1 })
    expect(rows.find((row) => row.kind === "folder" && row.id === "bio")).toMatchObject({ count: 1 })
  })

  it("counts everything under All, nested folders included", () => {
    const rows = build(folders, items)
    expect(rows.find((row) => row.kind === "folder" && row.id === "bio")).toMatchObject({ count: 2 })
  })
})

describe("hidden kinds", () => {
  const folders = [folder("bio"), folder("deep", "bio"), folder("other")]
  const items = [
    item("n", "note", "bio"),
    item("d1", "deck", "bio"),
    item("d2", "deck", "deep"),
    item("m", "map", "deep"),
    item("od", "deck", "other"),
  ]

  it("counts what the filter hides below a folder", () => {
    expect(hiddenKindCounts("bio", folders, items, "note")).toEqual({ deck: 2, map: 1 })
    expect(hiddenKindCounts("bio", folders, items, "deck")).toEqual({ note: 1, map: 1 })
  })

  it("has nothing hidden without a filter", () => {
    expect(hiddenKindCounts("bio", folders, items, "all")).toEqual({})
  })

  it("leaves out items of other folders", () => {
    expect(hiddenKindCounts("other", folders, items, "note")).toEqual({ deck: 1 })
  })
})

describe("note hierarchy", () => {
  it("breaks a parent loop in one place", () => {
    const hierarchy = noteHierarchyOf(
      [item("a", "note", null, { parentNoteId: "b" }), item("b", "note", null, { parentNoteId: "a" })],
      [],
    )
    expect(hierarchy.tops).toHaveLength(1)
  })
})
