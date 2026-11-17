import { compareFolders, effectiveFolderId, effectiveParentId } from "@/library/tree-model"

import type { MindmapDocument, MindmapFolder, MindmapLibraryEntry } from "../model/document"

/**
 * Pure derivation of what the library shows: which folders and maps live at the folder the user is
 * standing in, the trail back to the root, and the counts each card puts under its name.
 *
 * A folder counts its whole subtree, and its timestamp is the newest map beneath it.
 */

export type SortMode = "recent" | "name" | "nodes"

export const SORT_MODES: readonly SortMode[] = ["recent", "name", "nodes"]

export type LibraryView = "grid" | "list"

export interface MapCardModel {
  id: string
  document: MindmapDocument
  title: string
  nodeCount: number
  edgeCount: number
  /** Empty when the map has never been saved with a timestamp, which sorts it last. */
  modifiedAt: string
  /** The arrangement its first cluster uses, which is the one the whole map normally agrees on. */
  layout: string
  linkedDeckIds: readonly string[]
}

export interface FolderCardModel {
  id: string
  folder: MindmapFolder
  /** Maps anywhere beneath it, not just filed directly in it. */
  mapCount: number
  /** The newest map in the subtree, which is the only thing a folder can be dated by. */
  modifiedAt: string
  /** Up to three of the newest maps beneath it, oldest first, which is the order a stack is drawn in. */
  previews: MindmapDocument[]
}

export interface Crumb {
  id: string | null
  name: string
}

export interface Shelf {
  folders: FolderCardModel[]
  maps: MapCardModel[]
  /** Root first, then each folder down to the one being shown. Empty at the root. */
  crumbs: Crumb[]
  /** The folder being shown, or null at the root. */
  folder: MindmapFolder | null
  /** Maps and folders here before the search filtered them, so an empty shelf can say which it is. */
  totalHere: number
}

/**
 * A folder id that is not in the folder list resolves to the root rather than to an empty shelf: a
 * folder deleted in another window would otherwise strand the user on a page with no way back.
 */
export function resolveFolderId(folders: readonly MindmapFolder[], folderId: string | null): string | null {
  if (folderId === null) {
    return null
  }
  return folders.some((folder) => folder.id === folderId) ? folderId : null
}

export function buildShelf(
  entries: readonly MindmapLibraryEntry[],
  folders: readonly MindmapFolder[],
  options: { folderId: string | null; sort: SortMode; search: string },
): Shelf {
  const here = resolveFolderId(folders, options.folderId)
  const childrenOf = childFolderIndex(folders)
  const mapsByFolder = mapIndex(entries, new Set(folders.map((folder) => folder.id)))

  const folderCards = (childrenOf.get(here ?? ROOT) ?? []).map((folder) =>
    describeFolder(folder, childrenOf, mapsByFolder),
  )
  const mapCards = (mapsByFolder.get(here ?? ROOT) ?? []).map(describeMap)

  const query = options.search.trim().toLowerCase()
  const matched = query.length === 0
  const visibleFolders = matched ? folderCards : folderCards.filter((f) => f.folder.name.toLowerCase().includes(query))
  const visibleMaps = matched ? mapCards : mapCards.filter((m) => m.title.toLowerCase().includes(query))

  return {
    // Folders keep their stored order like the tree does, never the maps' sort.
    folders: [...visibleFolders].sort((a, b) => compareFolders(a.folder, b.folder)),
    maps: sortMaps(visibleMaps, options.sort),
    crumbs: trailTo(folders, here),
    folder: here === null ? null : (folders.find((folder) => folder.id === here) ?? null),
    totalHere: folderCards.length + mapCards.length,
  }
}

/** The most recently touched maps anywhere in the library, newest first. */
export function recentMaps(entries: readonly MindmapLibraryEntry[], limit: number): MapCardModel[] {
  return sortMaps(entries.map(describeMap), "recent").slice(0, limit)
}

/** The folder each map is filed in, by map id, for the context line under a recent card. */
export function folderNames(
  entries: readonly MindmapLibraryEntry[],
  folders: readonly MindmapFolder[],
): Map<string, string> {
  const byId = new Map(folders.map((folder) => [folder.id, folder.name]))
  const names = new Map<string, string>()
  for (const entry of entries) {
    const name = entry.folderId ? byId.get(entry.folderId) : undefined
    if (name) {
      names.set(entry.document.id, name)
    }
  }
  return names
}

/* -------------------------------------------------------------------------- */
/* Internals                                                                  */
/* -------------------------------------------------------------------------- */

/** Stands in for "no parent" so the root shares one index with every real folder id. */
const ROOT = "\u0000root"

const ALBUM_SIZE = 4

function childFolderIndex(folders: readonly MindmapFolder[]): Map<string, MindmapFolder[]> {
  const index = new Map<string, MindmapFolder[]>()
  const known = new Set(folders.map((folder) => folder.id))
  for (const folder of folders) {
    const parent = effectiveParentId(folder, known) ?? ROOT
    const siblings = index.get(parent)
    if (siblings) {
      siblings.push(folder)
    } else {
      index.set(parent, [folder])
    }
  }
  return index
}

function mapIndex(
  entries: readonly MindmapLibraryEntry[],
  known: ReadonlySet<string>,
): Map<string, MindmapLibraryEntry[]> {
  const index = new Map<string, MindmapLibraryEntry[]>()
  for (const entry of entries) {
    const key = effectiveFolderId({ folderId: entry.folderId ?? null }, known) ?? ROOT
    const filed = index.get(key)
    if (filed) {
      filed.push(entry)
    } else {
      index.set(key, [entry])
    }
  }
  return index
}

function describeMap(entry: MindmapLibraryEntry): MapCardModel {
  const document = entry.document
  return {
    id: document.id,
    document,
    title: document.title ?? "",
    nodeCount: document.elements?.length ?? 0,
    edgeCount: document.edges?.length ?? 0,
    modifiedAt: document.modifiedAt ?? "",
    layout: document.clusters?.[0]?.layoutAlgorithm ?? "free",
    linkedDeckIds: entry.linkedDeckIds ?? [],
  }
}

function describeFolder(
  folder: MindmapFolder,
  childrenOf: Map<string, MindmapFolder[]>,
  mapsByFolder: Map<string, MindmapLibraryEntry[]>,
): FolderCardModel {
  let mapCount = 0
  const docs: MindmapDocument[] = []

  // Breadth-first over the subtree with a seen set: a folder cycle is not something the store can
  // produce, but walking one would hang the gallery rather than misdraw a card.
  const seen = new Set<string>([folder.id])
  const queue = [folder.id]
  while (queue.length > 0) {
    const id = queue.shift()!
    for (const entry of mapsByFolder.get(id) ?? []) {
      mapCount++
      docs.push(entry.document)
    }
    for (const child of childrenOf.get(id) ?? []) {
      if (!seen.has(child.id)) {
        seen.add(child.id)
        queue.push(child.id)
      }
    }
  }

  const newestFirst = docs.sort((a, b) => (b.modifiedAt ?? "").localeCompare(a.modifiedAt ?? ""))
  const newest = newestFirst[0] ?? null
  return {
    id: folder.id,
    folder,
    mapCount,
    modifiedAt: newest?.modifiedAt ?? "",
    previews: newestFirst.slice(0, ALBUM_SIZE),
  }
}

function trailTo(folders: readonly MindmapFolder[], folderId: string | null): Crumb[] {
  if (folderId === null) {
    return []
  }
  const byId = new Map(folders.map((folder) => [folder.id, folder]))
  const trail: Crumb[] = []
  const seen = new Set<string>()
  let cursor: string | null = folderId
  while (cursor !== null && byId.has(cursor) && !seen.has(cursor)) {
    seen.add(cursor)
    // Annotated because the walk assigns back into `cursor` from this very binding, and
    // inference will not chase its own tail.
    const folder: MindmapFolder = byId.get(cursor)!
    trail.unshift({ id: folder.id, name: folder.name })
    cursor = folder.parentId ?? null
  }
  return trail
}

function sortMaps(maps: readonly MapCardModel[], sort: SortMode): MapCardModel[] {
  const sorted = [...maps]
  switch (sort) {
    case "name":
      sorted.sort((a, b) => compareNames(a.title, b.title))
      break
    case "nodes":
      // Ties broken by name rather than left to the input order, so two empty maps do not swap
      // places every time the library refetches.
      sorted.sort((a, b) => b.nodeCount - a.nodeCount || compareNames(a.title, b.title))
      break
    default:
      sorted.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt) || compareNames(a.title, b.title))
      break
  }
  return sorted
}

function compareNames(a: string, b: string): number {
  return a.localeCompare(b, undefined, { sensitivity: "base", numeric: true })
}
