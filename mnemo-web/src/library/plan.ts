import {
  isFolderDescendant,
  type TreeDragHandle,
  type TreeDropTarget,
} from "@/library/tree/geometry"

import type { FolderWrite, ItemMove, LibraryMovePlan } from "./api"
import { compareFolders, compareItems, effectiveFolderId, effectiveParentId } from "./tree-model"
import type { LibraryFolder, LibraryItem } from "./types"

/** What a drag carries. Folders and every kind of item share one handle shape. */
export type LibraryDragHandle = TreeDragHandle

const EMPTY: LibraryMovePlan = { folderWrites: [], itemMoves: [] }

function insertAt<T>(list: readonly T[], item: T, index: number): T[] {
  const next = [...list]
  next.splice(Math.max(0, Math.min(index, next.length)), 0, item)
  return next
}

/** Where a drop lands among siblings. A reference that is not a sibling, such as another kind, lands last. */
function insertionIndex(siblings: readonly { id: string }[], target: TreeDropTarget): number {
  if (target.mode === "above" || target.mode === "below") {
    const at = siblings.findIndex((sibling) => sibling.id === target.refId)
    if (at < 0) return siblings.length
    return target.mode === "above" ? at : at + 1
  }
  return siblings.length
}

/** A drop that files an item last in the folder the target names, as one write. A no-op when it stays put. */
export function planAppendMove(
  handle: LibraryDragHandle,
  target: TreeDropTarget,
  data: { folders: readonly LibraryFolder[]; items: readonly LibraryItem[] },
): LibraryMovePlan {
  if (handle.kind === "folder") return EMPTY
  const known = new Set(data.folders.map((folder) => folder.id))
  const destination = target.mode === "root" ? null : target.parentId
  const item = data.items.find((candidate) => candidate.id === handle.id && candidate.kind === handle.itemKind)
  if (!item || effectiveFolderId(item, known) === destination) return EMPTY
  const last = data.items
    .filter((other) => other.kind === item.kind && other.id !== item.id && effectiveFolderId(other, known) === destination)
    .reduce((highest, other) => Math.max(highest, other.order), -1)
  return { folderWrites: [], itemMoves: [{ kind: item.kind, id: item.id, folderId: destination, order: last + 1 }] }
}

/**
 * The writes a drop turns into: a compact reindex of the destination siblings, emitting only the
 * rows whose container or order changes. Folders are reindexed among every sibling folder, hidden
 * ones included, so a drop below a visible folder in a filtered view lands right after it and the
 * hidden folders keep their order relative to each other.
 */
export function planLibraryMove(
  handle: LibraryDragHandle,
  target: TreeDropTarget,
  data: { folders: readonly LibraryFolder[]; items: readonly LibraryItem[] },
): LibraryMovePlan {
  const known = new Set(data.folders.map((folder) => folder.id))
  const destination = target.mode === "root" ? null : target.parentId

  if (handle.kind === "folder") {
    const folder = data.folders.find((candidate) => candidate.id === handle.id)
    if (!folder) return EMPTY
    if (destination === folder.id) return EMPTY
    if (destination !== null && isFolderDescendant(destination, folder.id, data.folders)) return EMPTY

    const siblings = data.folders
      .filter((other) => other.id !== folder.id && effectiveParentId(other, known) === destination)
      .sort(compareFolders)
    const ordered = insertAt(siblings, folder, insertionIndex(siblings, target))

    const folderWrites: FolderWrite[] = []
    ordered.forEach((other, order) => {
      if (effectiveParentId(other, known) === destination && other.order === order) return
      folderWrites.push({ id: other.id, name: other.name, parentId: destination, order })
    })
    return { folderWrites, itemMoves: [] }
  }

  const item = data.items.find((candidate) => candidate.id === handle.id && candidate.kind === handle.itemKind)
  if (!item) return EMPTY

  const siblings = data.items
    .filter(
      (other) =>
        other.kind === item.kind &&
        other.id !== item.id &&
        !other.parentNoteId &&
        effectiveFolderId(other, known) === destination,
    )
    .sort(compareItems)
  const ordered = insertAt(siblings, item, insertionIndex(siblings, target))

  const itemMoves: ItemMove[] = []
  ordered.forEach((other, order) => {
    const folderChanged = effectiveFolderId(other, known) !== destination
    // Maps keep no stored position, so only the dragged one is written and only for a new folder.
    if (other.kind === "map") {
      if (other.id === item.id && folderChanged) itemMoves.push({ kind: "map", id: other.id, folderId: destination, order })
      return
    }
    if (!folderChanged && other.order === order) return
    itemMoves.push({ kind: other.kind, id: other.id, folderId: destination, order })
  })
  return { folderWrites: [], itemMoves }
}
