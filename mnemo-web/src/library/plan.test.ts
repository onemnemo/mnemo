import { describe, expect, it } from "vitest"

import { planAppendMove, planLibraryMove } from "./plan"
import type { TreeDragHandle } from "./tree/geometry"
import type { LibraryFolder, LibraryItem } from "./types"

const folder = (id: string, parentId: string | null, order: number): LibraryFolder => ({ id, name: id, parentId, order })
const item = (id: string, kind: LibraryItem["kind"], folderId: string | null, order = 0): LibraryItem => ({
  id,
  kind,
  title: id,
  folderId,
  order,
  parentNoteId: null,
})

const folderHandle = (id: string): TreeDragHandle => ({ key: `folder:${id}`, kind: "folder", id, label: id })
const itemHandle = (kind: LibraryItem["kind"], id: string): TreeDragHandle => ({
  key: `${kind}:${id}`,
  kind: "note",
  itemKind: kind,
  id,
  label: id,
})

describe("folder moves", () => {
  const folders = [folder("a", null, 0), folder("hidden", null, 1), folder("b", null, 2), folder("c", null, 3)]

  it("places a folder right after the folder it was dropped below, hidden ones keeping their order", () => {
    const plan = planLibraryMove(folderHandle("c"), { mode: "below", parentId: null, refId: "a" }, { folders, items: [] })
    expect(plan.folderWrites.map((w) => [w.id, w.order])).toEqual([
      ["c", 1],
      ["hidden", 2],
      ["b", 3],
    ])
  })

  it("always names the parent, so a move never lands at the root by omission", () => {
    const plan = planLibraryMove(folderHandle("c"), { mode: "into", parentId: "a" }, { folders, items: [] })
    expect(plan.folderWrites).toEqual([{ id: "c", name: "c", parentId: "a", order: 0 }])
  })

  it("refuses to move a folder into its own subtree", () => {
    const nested = [folder("a", null, 0), folder("b", "a", 0)]
    const plan = planLibraryMove(folderHandle("a"), { mode: "into", parentId: "b" }, { folders: nested, items: [] })
    expect(plan).toEqual({ folderWrites: [], itemMoves: [] })
  })

  it("plans nothing for a drop that changes nothing", () => {
    const plan = planLibraryMove(folderHandle("a"), { mode: "above", parentId: null, refId: "hidden" }, { folders, items: [] })
    expect(plan.folderWrites).toEqual([])
  })
})

describe("item moves", () => {
  const folders = [folder("f", null, 0)]

  it("moves a page into a folder at the end and renumbers nothing else", () => {
    const items = [item("n1", "note", "f", 0), item("n2", "note", null, 0)]
    const plan = planLibraryMove(itemHandle("note", "n2"), { mode: "into", parentId: "f" }, { folders, items })
    expect(plan.itemMoves).toEqual([{ kind: "note", id: "n2", folderId: "f", order: 1 }])
  })

  it("reorders decks among decks and lands last when dropped on a page", () => {
    const items = [item("d1", "deck", "f", 0), item("d2", "deck", "f", 1), item("n", "note", "f", 0)]
    const above = planLibraryMove(itemHandle("deck", "d2"), { mode: "above", parentId: "f", refId: "d1" }, { folders, items })
    expect(above.itemMoves).toEqual([
      { kind: "deck", id: "d2", folderId: "f", order: 0 },
      { kind: "deck", id: "d1", folderId: "f", order: 1 },
    ])
    const onPage = planLibraryMove(itemHandle("deck", "d1"), { mode: "below", parentId: "f", refId: "n" }, { folders, items })
    expect(onPage.itemMoves).toEqual([
      { kind: "deck", id: "d2", folderId: "f", order: 0 },
      { kind: "deck", id: "d1", folderId: "f", order: 1 },
    ])
  })

  it("writes only the dragged map, and only when its folder changes", () => {
    const items = [item("m1", "map", "f", 0), item("m2", "map", null, 1)]
    const moved = planLibraryMove(itemHandle("map", "m2"), { mode: "into", parentId: "f" }, { folders, items })
    expect(moved.itemMoves).toEqual([{ kind: "map", id: "m2", folderId: "f", order: 1 }])
    const stay = planLibraryMove(itemHandle("map", "m1"), { mode: "into", parentId: "f" }, { folders, items })
    expect(stay.itemMoves).toEqual([])
  })

  it("sends an item dropped on the root to the root", () => {
    const items = [item("d", "deck", "f", 0)]
    const plan = planLibraryMove(itemHandle("deck", "d"), { mode: "root", parentId: null }, { folders, items })
    expect(plan.itemMoves).toEqual([{ kind: "deck", id: "d", folderId: null, order: 0 }])
  })
})

describe("append moves", () => {
  const folders = [folder("f", null, 0), folder("g", null, 1)]
  const items = [item("d1", "deck", "f", 0), item("d2", "deck", "f", 4), item("d3", "deck", null, 0)]

  it("files a deck last in the folder as one write, whatever the drop mode", () => {
    for (const target of [
      { mode: "into" as const, parentId: "f" },
      { mode: "above" as const, parentId: "f", refId: "d1" },
      { mode: "below" as const, parentId: "f", refId: "d1" },
    ]) {
      expect(planAppendMove(itemHandle("deck", "d3"), target, { folders, items })).toEqual({
        folderWrites: [],
        itemMoves: [{ kind: "deck", id: "d3", folderId: "f", order: 5 }],
      })
    }
  })

  it("does nothing when the deck is already in that folder", () => {
    const plan = planAppendMove(itemHandle("deck", "d1"), { mode: "above", parentId: "f", refId: "d2" }, { folders, items })
    expect(plan).toEqual({ folderWrites: [], itemMoves: [] })
  })

  it("moves a deck to the root with a single write", () => {
    const plan = planAppendMove(itemHandle("deck", "d1"), { mode: "root", parentId: null }, { folders, items })
    expect(plan.itemMoves).toEqual([{ kind: "deck", id: "d1", folderId: null, order: 1 }])
  })
})
