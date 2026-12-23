import { describe, expect, it } from "vitest"

import { rangeKeys, resolvePicks } from "./picks"
import { buildLibraryTree, treeKeyOf } from "./tree-model"
import type { LibraryItem } from "./types"

const note = (id: string, folderId: string | null, order: number, parentNoteId: string | null = null): LibraryItem => ({
  id,
  kind: "note",
  title: id,
  folderId,
  order,
  parentNoteId,
})

const rows = buildLibraryTree({
  folders: [
    { id: "a", name: "a", parentId: null, order: 0 },
    { id: "b", name: "b", parentId: "a", order: 0 },
    { id: "c", name: "c", parentId: null, order: 1 },
  ],
  items: [note("n1", "b", 0), note("n2", "a", 0), note("child", "a", 1, "n2"), note("n3", "c", 0), note("n4", null, 0)],
  filter: "all",
  collapsed: new Set(),
  expandedNotes: new Set(["n2"]),
})
const keys = rows.map(treeKeyOf)
const outermost = (...picked: string[]) => resolvePicks(rows, keys, new Set(picked)).outermost.map(treeKeyOf)

describe("picking rows", () => {
  it("takes every row between two rows in either direction and leaves child pages out", () => {
    expect(keys).toEqual(["folder:a", "folder:b", "note:n1", "note:n2", "note:child", "folder:c", "note:n3", "note:n4"])
    expect(rangeKeys(rows, keys, "note:n1", "folder:c")).toEqual(["note:n1", "note:n2", "folder:c"])
    expect(rangeKeys(rows, keys, "folder:c", "note:n1")).toEqual(["note:n1", "note:n2", "folder:c"])
  })

  it("takes only the clicked row when the start is gone", () => {
    expect(rangeKeys(rows, keys, "note:gone", "note:n3")).toEqual(["note:n3"])
  })

  it("marks everything a picked folder takes along", () => {
    expect([...resolvePicks(rows, keys, new Set(["folder:a", "note:n4"])).covered]).toEqual([
      "folder:a",
      "folder:b",
      "note:n1",
      "note:n2",
      "note:child",
      "note:n4",
    ])
  })

  it("lets a page left in another folder than its parent be picked", () => {
    const apart = buildLibraryTree({
      folders: [{ id: "a", name: "a", parentId: null, order: 0 }],
      items: [note("n1", null, 0), note("left", "a", 0, "n1")],
      filter: "all",
      collapsed: new Set(),
      expandedNotes: new Set(),
    })
    expect(rangeKeys(apart, apart.map(treeKeyOf), "note:left", "note:left")).toEqual(["note:left"])
  })

  it("marks the sub-pages a picked page takes along", () => {
    expect([...resolvePicks(rows, keys, new Set(["note:n2"])).covered]).toEqual(["note:n2", "note:child"])
  })

  it("leaves out what a picked folder already holds", () => {
    expect(outermost("folder:a", "folder:b", "note:n1", "note:n3")).toEqual(["folder:a", "note:n3"])
    expect(outermost("folder:b", "note:n1", "note:n2")).toEqual(["folder:b", "note:n2"])
  })
})
