import { describe, expect, it } from "vitest"

import { buildLibraryTree, folderChain, foldersForFilter, hiddenKindCounts, noteHierarchyOf, treeKeyOf, withoutRows, type TreeRow } from "./tree-model"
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

it("shows only visible modules but warns about hidden contents before deleting a folder", () => {
  const folders = [folder("f"), folder("g")]
  const items = [item("n", "note", "f"), item("d", "deck", "f"), item("m", "map", "f"), item("x", "deck", "g")]
  const filter: LibraryFilter = ["note", "map"]
  const rows = build(folders, items, filter)
  expect(keys(rows)).toEqual(["folder:f", "note:n", "map:m"])
  expect(hiddenKindCounts("f", folders, items, filter)).toEqual({ deck: 1 })
})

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
    expect(rows[0]).toMatchObject({ expanded: false })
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

describe("foldersForFilter", () => {
  const folders = [folder("docs"), folder("deep", "docs"), folder("cards"), folder("empty"), folder("emptyKid", "cards")]
  const items = [item("n", "note", "deep"), item("d", "deck", "cards")]
  const ids = (list: LibraryFolder[]) => list.map((f) => f.id).sort()

  it("keeps every folder for Home", () => {
    expect(ids(foldersForFilter(folders, items, "all"))).toEqual(["cards", "deep", "docs", "empty", "emptyKid"])
  })

  it("keeps folders holding the kind below them and empty folders", () => {
    expect(ids(foldersForFilter(folders, items, "deck"))).toEqual(["cards", "empty", "emptyKid"])
    expect(ids(foldersForFilter(folders, items, "map"))).toEqual(["empty"])
  })

  it("drops an empty folder whose parent is hidden", () => {
    expect(ids(foldersForFilter(folders, items, "note"))).toEqual(["deep", "docs", "empty"])
  })

  it("keeps an empty folder three levels down under a folder holding the kind", () => {
    const nested = [folder("a"), folder("b", "a"), folder("c", "b"), folder("d", "c")]
    expect(ids(foldersForFilter(nested, [item("deck1", "deck", "a")], "deck"))).toEqual(["a", "b", "c", "d"])
    expect(ids(foldersForFilter(nested, [item("n1", "note", "a")], "deck"))).toEqual([])
  })

  it("draws a cycle once and keeps it out of the way", () => {
    const loop = [folder("x", "y"), folder("y", "x"), folder("solo")]
    expect(ids(foldersForFilter(loop, [item("d", "deck", "solo")], "deck"))).toEqual(["solo"])
  })

  it("treats a folder that is its own parent or has a missing parent as a root", () => {
    const odd = [folder("self", "self"), folder("orphan", "gone"), folder("kid", "orphan")]
    expect(ids(foldersForFilter(odd, [item("d", "deck", "kid")], "deck"))).toEqual(["kid", "orphan", "self"])
  })

  it("files an item in an unknown folder at the root", () => {
    expect(ids(foldersForFilter([folder("f")], [item("d", "deck", "ghost")], "deck"))).toEqual(["f"])
    expect(ids(foldersForFilter([folder("f")], [item("n", "note", "ghost")], "deck"))).toEqual(["f"])
  })
})

describe("folderChain", () => {
  const folders = [folder("a"), folder("b", "a"), folder("c", "b")]

  it("lists the folders from the root down to the one asked for", () => {
    expect(folderChain("c", folders).map((f) => f.id)).toEqual(["a", "b", "c"])
  })

  it("is empty for no folder or an unknown one", () => {
    expect(folderChain(null, folders)).toEqual([])
    expect(folderChain("missing", folders)).toEqual([])
  })

  it("stops at a missing parent and at a cycle", () => {
    expect(folderChain("y", [folder("y", "gone")]).map((f) => f.id)).toEqual(["y"])
    expect(folderChain("p", [folder("p", "q"), folder("q", "p")]).map((f) => f.id)).toEqual(["q", "p"])
  })
})

describe("withoutRows", () => {
  it("leaves out rows and the notes under them, and names the note drawn above each", () => {
    const items = [
      item("host", "note"),
      item("row", "note", null, { parentNoteId: "host", databaseId: "db" }),
      item("sub", "note", null, { parentNoteId: "row" }),
      item("inner", "note", null, { parentNoteId: "sub", databaseId: "db2" }),
      item("page", "note", null, { parentNoteId: "host" }),
      item("deck", "deck"),
    ]
    const shown = withoutRows(items)
    expect(shown.items.map((entry) => entry.id)).toEqual(["host", "page", "deck"])
    expect([...shown.standIn]).toEqual([["row", "host"], ["sub", "host"], ["inner", "host"]])
  })

  it("gives back the same list when there are no rows", () => {
    const items = [item("a", "note")]
    expect(withoutRows(items).items).toBe(items)
  })
})
