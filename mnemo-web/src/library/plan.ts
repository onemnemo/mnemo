import {
  isFolderDescendant,
  type TreeDragHandle,
  type TreeDropTarget,
} from "@/library/tree/geometry"

import type { FolderWrite, ItemMove, LibraryMovePlan } from "./api"
import { compareFolders, compareItems, effectiveFolderId, effectiveParentId, pagesBelow, subPagesByParent } from "./tree-model"
import type { LibraryFolder, LibraryItem } from "./types"

interface LibraryData {
  folders: readonly LibraryFolder[]
  items: readonly LibraryItem[]
}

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
  data: LibraryData,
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

// Pages drawn at the top of their folder. The rest follow the page above them.
function topItems(items: readonly LibraryItem[], under: ReadonlyMap<string, readonly LibraryItem[]>): LibraryItem[] {
  const nested = new Set([...under.values()].flat())
  return items.filter((item) => !item.databaseId && !nested.has(item))
}

function refSiblings(target: TreeDropTarget, data: LibraryData): { id: string; key: string }[] {
  const known = new Set(data.folders.map((folder) => folder.id))
  if (known.has(target.refId ?? "")) {
    return data.folders
      .filter((folder) => effectiveParentId(folder, known) === target.parentId)
      .sort(compareFolders)
      .map(({ id }) => ({ id, key: `folder:${id}` }))
  }
  const ref = data.items.find((item) => item.id === target.refId)
  return topItems(data.items, subPagesByParent(data.items, known))
    .filter((item) => item.kind === ref?.kind && effectiveFolderId(item, known) === target.parentId)
    .sort(compareItems)
    .map(({ id, kind }) => ({ id, key: `${kind}:${id}` }))
}

// A drop beside a row that is itself moving lands beside its nearest sibling that stays.
function steadyTarget(target: TreeDropTarget, moving: ReadonlySet<string>, data: LibraryData): TreeDropTarget {
  if (target.mode !== "above" && target.mode !== "below") return target
  const siblings = refSiblings(target, data)
  const at = siblings.findIndex((sibling) => sibling.id === target.refId)
  if (at < 0 || !moving.has(siblings[at].key)) return target
  const stays = (sibling: { key: string }) => !moving.has(sibling.key)
  const next = siblings.slice(at).find(stays)
  if (next) return { ...target, mode: "above", refId: next.id }
  const previous = siblings.slice(0, at).reverse().find(stays)
  return previous ? { ...target, mode: "below", refId: previous.id } : { mode: "into", parentId: target.parentId }
}

// Each row is planned against the result of the one before so the group keeps its order.
export function planLibraryMoves(
  handles: readonly TreeDragHandle[],
  target: TreeDropTarget,
  data: LibraryData,
): LibraryMovePlan {
  const known = new Set(data.folders.map((folder) => folder.id))
  const destination = target.mode === "root" ? null : target.parentId
  const illegal = handles.some(
    ({ kind, id }) =>
      kind === "folder" &&
      destination !== null &&
      (destination === id || isFolderDescendant(destination, id, data.folders)),
  )
  if (illegal) return EMPTY

  const folderById = new Map(data.folders.map((folder) => [folder.id, folder]))
  const itemByKey = new Map(data.items.map((item) => [`${item.kind}:${item.id}`, item]))
  const folders = new Map(folderById)
  const items = new Map(itemByKey)
  const folderWrites = new Map<string, FolderWrite>()
  const itemMoves = new Map<string, ItemMove>()
  let at = steadyTarget(target, new Set(handles.map((handle) => handle.key)), data)

  for (const handle of handles) {
    const step = planLibraryMove(handle, at, { folders: [...folders.values()], items: [...items.values()] })
    for (const write of step.folderWrites) {
      folderWrites.set(write.id, write)
      folders.set(write.id, { ...folders.get(write.id)!, parentId: write.parentId, order: write.order ?? 0 })
    }
    for (const move of step.itemMoves) {
      const key = `${move.kind}:${move.id}`
      itemMoves.set(key, move)
      items.set(key, { ...items.get(key)!, folderId: move.folderId, order: move.order })
    }
    const sameKind = handle.kind === "folder" ? folders.has(at.refId ?? "") : items.has(`${handle.itemKind}:${at.refId}`)
    if (at.mode === "below" && sameKind) at = { ...at, refId: handle.id }
  }

  // A later step can put a row back where it started.
  return {
    folderWrites: [...folderWrites.values()].filter((write) => {
      const was = folderById.get(write.id)!
      return effectiveParentId(was, known) !== write.parentId || was.order !== write.order
    }),
    itemMoves: [...itemMoves.values()].filter((move) => {
      const was = itemByKey.get(`${move.kind}:${move.id}`)!
      return effectiveFolderId(was, known) !== move.folderId || (move.kind !== "map" && was.order !== move.order)
    }),
  }
}

// Hidden folders are included so they keep their order relative to each other.
export function planLibraryMove(
  handle: TreeDragHandle,
  target: TreeDropTarget,
  data: LibraryData,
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

  const under = subPagesByParent(data.items, known)
  const siblings = topItems(data.items, under)
    .filter(
      (other) =>
        other.kind === item.kind &&
        other.id !== item.id &&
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
  if (item.kind === "note" && effectiveFolderId(item, known) !== destination) {
    for (const page of pagesBelow(item.id, under)) itemMoves.push({ kind: "note", id: page.id, folderId: destination, order: page.order })
  }
  return { folderWrites: [], itemMoves }
}
