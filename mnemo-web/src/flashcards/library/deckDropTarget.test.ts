import { describe, expect, it } from "vitest"

import type { MeasuredRow, TreeDropTarget } from "@/library/tree/geometry"
import type { LibraryDragHandle } from "@/library/plan"

import { deckDropTarget } from "./deckDropTarget"

const box = (top: number) => ({ top, left: 0, width: 200, height: 20 })
const surface = { top: 0, left: 0, width: 200, height: 400 }
const rows: MeasuredRow[] = [
  { key: "folder:f1", kind: "folder", id: "f1", depth: 0, folderId: "f1", box: box(0) },
  { key: "note:d1", kind: "note", id: "d1", depth: 1, folderId: "f1", box: box(20) },
  { key: "note:d2", kind: "note", id: "d2", depth: 1, folderId: "f1", box: box(40) },
]
const deck = { key: "note:x", kind: "note", id: "x", label: "x", itemKind: "deck" } as LibraryDragHandle
const folder = { key: "folder:y", kind: "folder", id: "y", label: "y" } as LibraryDragHandle

describe("deckDropTarget", () => {
  it("lights the folder block instead of a line between two decks", () => {
    const between: TreeDropTarget = { mode: "below", parentId: "f1", refId: "d1", line: box(39) }
    const result = deckDropTarget(between, { rows, surface, source: deck })
    expect(result).toEqual({ mode: "into", parentId: "f1", highlight: { top: 0, left: 0, width: 200, height: 60 } })
  })

  it("lights the root area for a root deck", () => {
    const between: TreeDropTarget = { mode: "above", parentId: null, refId: "d1", line: box(19) }
    expect(deckDropTarget(between, { rows, surface, source: deck })).toEqual({ mode: "root", parentId: null, highlight: surface })
  })

  it("keeps folder drags and nest targets as they are", () => {
    const between: TreeDropTarget = { mode: "below", parentId: null, refId: "f1", line: box(19) }
    expect(deckDropTarget(between, { rows, surface, source: folder })).toBe(between)
    const into: TreeDropTarget = { mode: "into", parentId: "f1", highlight: box(0) }
    expect(deckDropTarget(into, { rows, surface, source: deck })).toBe(into)
  })
})
