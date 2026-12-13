import { KIND_ORDER, type LibraryFolder, type LibraryKind } from "@/library/types"
import { effectiveFolderId, effectiveParentId } from "@/library/tree-model"

export const INSERT_BAND = 0.25

/** Where a row's content starts and how far each level moves it. */
export const ROW_INSET = 8
export const ROW_INDENT = 14

export interface Point {
  x: number
  y: number
}

export interface Box {
  top: number
  left: number
  width: number
  height: number
}

// Decks and maps measure as notes. Notes are the only leaf kind a folder holds.
export type RowKind = "folder" | "note"

export interface TreeDragHandle {
  // Matches the row's data-tree-key.
  key: string
  kind: RowKind
  id: string
  label: string
  itemKind?: LibraryKind
  // Every row the drag takes when more than one is selected.
  group?: readonly TreeDragHandle[]
}

export interface MeasuredRow {
  key: string
  // Measured so a pointer over it hits nothing.
  kind: RowKind | "child"
  id: string
  depth: number
  folderId: string | null
  itemKind?: LibraryKind
  box: Box
}

export type DropMode = "into" | "above" | "below" | "root" | "trash"

export interface TreeDropTarget {
  mode: DropMode
  parentId: string | null
  refId?: string
  line?: Box
  highlight?: Box
}

function contains(box: Box, point: Point): boolean {
  return (
    point.x >= box.left &&
    point.x <= box.left + box.width &&
    point.y >= box.top &&
    point.y <= box.top + box.height
  )
}

// Stored data may hold a cycle so the walk stops at a repeat.
export function isFolderDescendant(
  folderId: string,
  ancestorId: string,
  folders: readonly LibraryFolder[],
): boolean {
  const byId = new Map(folders.map((f) => [f.id, f]))
  const seen = new Set<string>()
  let current = byId.get(folderId)
  while (current?.parentId && !seen.has(current.id)) {
    seen.add(current.id)
    if (current.parentId === ancestorId) return true
    current = byId.get(current.parentId)
  }
  return false
}

// Rows are in tree order so the subtree ends at the first row no deeper than its head.
export function subtreeBox(rows: readonly MeasuredRow[], index: number): Box {
  const head = rows[index]
  if (!head) return { top: 0, left: 0, width: 0, height: 0 }
  let left = head.box.left
  let right = head.box.left + head.box.width
  let bottom = head.box.top + head.box.height
  for (let i = index + 1; i < rows.length; i++) {
    const row = rows[i]
    if (!row || row.depth <= head.depth) break
    left = Math.min(left, row.box.left)
    right = Math.max(right, row.box.left + row.box.width)
    bottom = Math.max(bottom, row.box.top + row.box.height)
  }
  return { top: head.box.top, left, width: right - left, height: bottom - head.box.top }
}

function boxBottom(box: Box): number {
  return box.top + box.height
}

function intoFolder(folderId: string, highlight: Box): TreeDropTarget {
  return { mode: "into", parentId: folderId, highlight }
}

function rootTarget(surface: Box): TreeDropTarget {
  return {
    mode: "root",
    parentId: null,
    line: { top: surface.top + surface.height - 2, left: surface.left, width: surface.width, height: 2 },
  }
}

function insertBeside(
  rows: readonly MeasuredRow[],
  index: number,
  mode: "above" | "below",
  parentId: string | null,
): TreeDropTarget {
  const hit = rows[index]
  // Rows are pre-order so the row under an expanded row is its first child.
  const edge = mode === "below" ? boxBottom(subtreeBox(rows, index)) : hit?.box.top ?? 0
  return {
    mode,
    parentId,
    refId: hit?.id,
    line: { top: edge - 1, left: hit?.box.left ?? 0, width: hit?.box.width ?? 0, height: 2 },
  }
}

function landAmongOwnKind(
  rows: readonly MeasuredRow[],
  hit: MeasuredRow,
  owner: string | null,
  known: ReadonlySet<string>,
  kind: LibraryKind,
): TreeDropTarget {
  const rank = KIND_ORDER.indexOf(kind)
  let first = -1
  let last = -1
  rows.forEach((row, index) => {
    if (row.kind !== "note" || row.depth !== hit.depth) return
    if (effectiveFolderId(row, known) !== owner) return
    if (first < 0) first = index
    if (row.itemKind && KIND_ORDER.indexOf(row.itemKind) <= rank) last = index
  })
  return last >= 0 ? insertBeside(rows, last, "below", owner) : insertBeside(rows, first, "above", owner)
}

export interface ResolveTreeOptions {
  pointer: Point
  rows: readonly MeasuredRow[]
  surface: Box
  source: TreeDragHandle
  folders: readonly LibraryFolder[]
  fullRows?: () => readonly MeasuredRow[]
}

// A no-op drop is not filtered here since planLibraryMove returns no writes for it.
export function resolveTreeDrop({ pointer, rows, surface, source, folders, fullRows }: ResolveTreeOptions): TreeDropTarget | null {
  if (!contains(surface, pointer)) return null
  const known = new Set(folders.map((f) => f.id))
  const index = rows.findIndex((row) => contains(row.box, pointer))
  const hit = index < 0 ? null : rows[index]

  if (!hit) return rootTarget(surface)

  const illegalFolderNest = (parentId: string | null): boolean => {
    if (source.kind !== "folder" || parentId === null) return false
    return parentId === source.id || isFolderDescendant(parentId, source.id, folders)
  }

  if (hit.kind === "child") return null

  if (hit.kind === "note") {
    const owner = effectiveFolderId(hit, known)
    if (source.kind === "note") {
      if (source.itemKind && hit.itemKind && source.itemKind !== hit.itemKind) {
        return landAmongOwnKind(fullRows?.() ?? rows, hit, owner, known, source.itemKind)
      }
      const relative = (pointer.y - hit.box.top) / Math.max(hit.box.height, 1)
      const mode = relative < 0.5 ? "above" : "below"
      return insertBeside(rows, index, mode, owner)
    }
    if (illegalFolderNest(owner)) return null
    if (!owner) return rootTarget(surface)
    const ownerIndex = rows.findIndex((r) => r.kind === "folder" && r.id === owner)
    return intoFolder(owner, ownerIndex < 0 ? hit.box : subtreeBox(rows, ownerIndex))
  }

  if (source.kind === "note") {
    return intoFolder(hit.id, subtreeBox(rows, index))
  }

  if (hit.id === source.id) return null
  const relative = (pointer.y - hit.box.top) / Math.max(hit.box.height, 1)
  const hitFolder = folders.find((f) => f.id === hit.id)
  const hitParent = hitFolder ? effectiveParentId(hitFolder, known) : null

  if (relative < INSERT_BAND) {
    if (illegalFolderNest(hitParent)) return null
    return insertBeside(rows, index, "above", hitParent)
  }
  if (relative > 1 - INSERT_BAND) {
    if (illegalFolderNest(hitParent)) return null
    return insertBeside(rows, index, "below", hitParent)
  }
  if (illegalFolderNest(hit.id)) return null
  return intoFolder(hit.id, subtreeBox(rows, index))
}
