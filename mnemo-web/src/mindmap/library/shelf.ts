import { compareFolders, effectiveFolderId, effectiveParentId, folderChain } from "@/library/tree-model"

import type { LibraryFolder } from "@/library/types"

import type { MindmapDocument, MindmapLibraryEntry } from "../model/document"

export type SortMode = "recent" | "name" | "nodes"

export const SORT_MODES: readonly SortMode[] = ["recent", "name", "nodes"]

export type LibraryView = "grid" | "list"

export interface MapCardModel {
  id: string
  document: MindmapDocument
  title: string
  nodeCount: number
  edgeCount: number
  modifiedAt: string
  layout: string
  linkedDeckIds: readonly string[]
}

export interface FolderCardModel {
  id: string
  folder: LibraryFolder
  mapCount: number
  modifiedAt: string
  previews: MindmapDocument[]
}

export interface Crumb {
  id: string | null
  name: string
}

export interface Shelf {
  folders: FolderCardModel[]
  maps: MapCardModel[]
  crumbs: Crumb[]
}

export function resolveFolderId(folders: readonly LibraryFolder[], folderId: string | null): string | null {
  if (folderId === null) {
    return null
  }
  return folders.some((folder) => folder.id === folderId) ? folderId : null
}

export function buildShelf(
  entries: readonly MindmapLibraryEntry[],
  folders: readonly LibraryFolder[],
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
    folders: [...visibleFolders].sort((a, b) => compareFolders(a.folder, b.folder)),
    maps: sortMaps(visibleMaps, options.sort),
    crumbs: trailTo(folders, here),
  }
}

export function folderCard(
  entries: readonly MindmapLibraryEntry[],
  folders: readonly LibraryFolder[],
  id: string,
): FolderCardModel | null {
  const folder = folders.find((candidate) => candidate.id === id)
  if (!folder) return null
  return describeFolder(folder, childFolderIndex(folders), mapIndex(entries, new Set(folders.map((f) => f.id))))
}

export function recentMaps(entries: readonly MindmapLibraryEntry[], limit: number): MapCardModel[] {
  return sortMaps(entries.map(describeMap), "recent").slice(0, limit)
}

export function folderNames(
  entries: readonly MindmapLibraryEntry[],
  folders: readonly LibraryFolder[],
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

const ROOT = "\u0000root"

const ALBUM_SIZE = 4

function childFolderIndex(folders: readonly LibraryFolder[]): Map<string, LibraryFolder[]> {
  const index = new Map<string, LibraryFolder[]>()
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
  folder: LibraryFolder,
  childrenOf: Map<string, LibraryFolder[]>,
  mapsByFolder: Map<string, MindmapLibraryEntry[]>,
): FolderCardModel {
  let mapCount = 0
  const docs: MindmapDocument[] = []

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

function trailTo(folders: readonly LibraryFolder[], folderId: string | null): Crumb[] {
  return folderChain(folderId, folders).map((folder) => ({ id: folder.id, name: folder.name }))
}

function sortMaps(maps: readonly MapCardModel[], sort: SortMode): MapCardModel[] {
  const sorted = [...maps]
  switch (sort) {
    case "name":
      sorted.sort((a, b) => compareNames(a.title, b.title))
      break
    case "nodes":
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
