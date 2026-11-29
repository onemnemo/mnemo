import {
  isFolderDescendant,
  type TreeDragHandle,
  type TreeDropTarget,
} from "@/library/tree/geometry"

import type { FolderWrite, ItemMove, LibraryMovePlan } from "./api"
import { compareFolders, compareItems, effectiveFolderId, effectiveParentId } from "./tree-model"
import type { LibraryFolder, LibraryItem } from "./types"

const EMPTY: LibraryMovePlan = { folderWrites: [], itemMoves: [] }

function insertAt<T>(list: readonly T[], item: T, index: number): T[] {
  const next = [...list]
  next.splice(Math.max(0, Math.min(index, next.length)), 0, item)
  return next
}

// A target that is not a sibling goes last.
function insertionIndex(siblings: readonly { id: string }[], target: TreeDropTarget): number {
  if (target.mode === "above" || target.mode === "below") {
    const at = siblings.findIndex((sibling) => sibling.id === target.refId)
    if (at < 0) return siblings.length
    return target.mode === "above" ? at : at + 1
  }
  return siblings.length
}

export function planAppendMove(
  handle: TreeDragHandle,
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

// Hidden folders are included so they keep their order relative to each other.
export function planLibraryMove(
  handle: TreeDragHandle,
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
    // Maps keep no stored position so only the dragged map is written when its folder changes.
    if (other.kind === "map") {
      if (other.id === item.id && folderChanged) itemMoves.push({ kind: "map", id: other.id, folderId: destination, order })
      return
    }
    if (!folderChanged && other.order === order) return
    itemMoves.push({ kind: other.kind, id: other.id, folderId: destination, order })
  })
  return { folderWrites: [], itemMoves }
}
