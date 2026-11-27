import { buildNoteHierarchy, type NoteHierarchy } from "@/library/tree/note-hierarchy"

import { KIND_ORDER, type LibraryFilter, type LibraryFolder, type LibraryItem, type LibraryKind } from "./types"

/**
 * Pure derivation of the shared tree: nest the folders, place every item in the folder that holds
 * it, apply the kind filter and flatten the result into the row list the tree renders.
 *
 * Inside a folder the subfolders come first in their stored order, then pages, then decks, then
 * maps. A child page is drawn under its parent page when both sit in the same folder and at the top
 * of its own folder otherwise. A folder or item whose parent is gone is drawn at the root.
 */

export interface FolderRowModel {
  kind: "folder"
  id: string
  depth: number
  folder: LibraryFolder
  /** Items of the shown kinds anywhere below this folder. */
  count: number
  expanded: boolean
}

export interface ItemRowModel {
  kind: "item"
  id: string
  depth: number
  item: LibraryItem
  /** Child pages drawn under this page, shown or not. */
  childCount: number
  expanded: boolean
}

export type TreeRow = FolderRowModel | ItemRowModel

/** The key the roving tab stop, the arrow keys and React address a row by. */
export function treeKeyOf(row: TreeRow): string {
  return row.kind === "folder" ? `folder:${row.id}` : itemTreeKey(row.item.kind, row.id)
}

/** The tree key of an item row. */
export function itemTreeKey(kind: LibraryKind, id: string): string {
  return `${kind}:${id}`
}

export type KindCounts = Record<LibraryKind, number>

const collator = new Intl.Collator(undefined, { sensitivity: "base" })

export function compareFolders(a: { name: string; order?: number }, b: { name: string; order?: number }): number {
  return (a.order ?? 0) - (b.order ?? 0) || collator.compare(a.name, b.name)
}

export function compareItems(a: LibraryItem, b: LibraryItem): number {
  return a.order - b.order || collator.compare(a.title, b.title)
}

/**
 * The folders from the root down to `folderId`, root first. The walk stops at a missing parent and
 * at a cycle, so a damaged tree gives a shorter chain rather than a hang.
 */
export function folderChain<F extends { id: string; parentId?: string | null }>(
  folderId: string | null,
  folders: readonly F[],
): F[] {
  const byId = new Map(folders.map((folder) => [folder.id, folder]))
  const chain: F[] = []
  const seen = new Set<string>()
  for (let at = folderId ? byId.get(folderId) : undefined; at && !seen.has(at.id); at = at.parentId ? byId.get(at.parentId) : undefined) {
    seen.add(at.id)
    chain.unshift(at)
  }
  return chain
}

/** The folder an item draws in: its own, unless that folder is gone. */
export function effectiveFolderId(item: { folderId: string | null }, known: ReadonlySet<string>): string | null {
  return item.folderId && known.has(item.folderId) ? item.folderId : null
}

export function effectiveParentId(
  folder: { id: string; parentId?: string | null },
  known: ReadonlySet<string>,
): string | null {
  return folder.parentId && known.has(folder.parentId) && folder.parentId !== folder.id ? folder.parentId : null
}

function emptyCounts(): KindCounts {
  return { note: 0, deck: 0, map: 0 }
}

interface FolderNode {
  folder: LibraryFolder
  children: FolderNode[]
  items: LibraryItem[]
  /** Items filed directly in this folder, child pages included. */
  own: KindCounts
  /** Everything at or below this folder, by kind. */
  counts: KindCounts
}

function buildNodes(folders: readonly LibraryFolder[], known: ReadonlySet<string>) {
  const byId = new Map<string, FolderNode>(
    folders.map((folder) => [folder.id, { folder, children: [], items: [], own: emptyCounts(), counts: emptyCounts() }]),
  )
  const roots: FolderNode[] = []
  for (const folder of folders) {
    const node = byId.get(folder.id)!
    const parent = byId.get(effectiveParentId(folder, known) ?? "")
    if (parent) parent.children.push(node)
    else roots.push(node)
  }
  const sort = (list: FolderNode[]) => {
    list.sort((a, b) => compareFolders(a.folder, b.folder))
    list.forEach((node) => sort(node.children))
  }
  sort(roots)
  return { roots, byId }
}

/** Folds the counts of every item up to each ancestor. Cycle-safe: a loop is cut where it closes. */
function addCounts(nodes: FolderNode[], seen = new Set<string>()): KindCounts {
  const total = emptyCounts()
  for (const node of nodes) {
    if (seen.has(node.folder.id)) continue
    seen.add(node.folder.id)
    const below = addCounts(node.children, seen)
    for (const kind of KIND_ORDER) {
      node.counts[kind] = node.own[kind] + below[kind]
      total[kind] += node.counts[kind]
    }
  }
  return total
}

/**
 * A folder shows under a kind filter when something of that kind sits below it, or when it holds
 * nothing at all. A folder holding only other kinds is hidden.
 */
export function folderShows(counts: KindCounts, filter: LibraryFilter): boolean {
  if (filter === "all") return true
  const total = counts.note + counts.deck + counts.map
  return counts[filter] > 0 || total === 0
}

export interface BuildLibraryTreeOptions {
  folders: readonly LibraryFolder[]
  items: readonly LibraryItem[]
  filter: LibraryFilter
  /** Folder ids the user has closed. Folders default to open. */
  collapsed: ReadonlySet<string>
  /** Page ids whose child pages are showing. Pages start closed. */
  expandedNotes: ReadonlySet<string>
}

function shownItems(items: readonly LibraryItem[], filter: LibraryFilter): LibraryItem[] {
  return filter === "all" ? [...items] : items.filter((item) => item.kind === filter)
}

/** The hierarchy of pages in sibling order, so every caller breaks a loop in the same place. */
export function noteHierarchyOf(
  items: readonly LibraryItem[],
  folders: readonly LibraryFolder[],
): NoteHierarchy<LibraryItem> {
  const known = new Set(folders.map((folder) => folder.id))
  const notes = items.filter((item) => item.kind === "note").sort(compareItems)
  return buildNoteHierarchy(notes, (note) => effectiveFolderId(note, known))
}

export function buildLibraryTree({ folders, items, filter, collapsed, expandedNotes }: BuildLibraryTreeOptions): TreeRow[] {
  const known = new Set(folders.map((folder) => folder.id))
  const { roots, byId } = buildNodes(folders, known)
  const hierarchy = noteHierarchyOf(items, folders)

  const rootItems: LibraryItem[] = []
  const place = (item: LibraryItem) => {
    const node = byId.get(effectiveFolderId(item, known) ?? "")
    if (node) node.items.push(item)
    else rootItems.push(item)
  }
  // Child pages travel with their parent, so only top-level pages and the other kinds are placed.
  const tops = new Set(hierarchy.tops.map((note) => note.id))
  for (const item of items) if (item.kind !== "note" || tops.has(item.id)) place(item)
  for (const item of items) {
    const node = byId.get(effectiveFolderId(item, known) ?? "")
    if (node) node.own[item.kind]++
  }
  addCounts(roots)

  const rows: TreeRow[] = []
  const pushItems = (list: readonly LibraryItem[], depth: number) => {
    const sorted = shownItems(list, filter).sort(
      (a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || compareItems(a, b),
    )
    const stack = sorted.map((item) => ({ item, depth })).reverse()
    while (stack.length > 0) {
      const { item, depth: level } = stack.pop()!
      const children = item.kind === "note" ? (hierarchy.childrenOf.get(item.id) ?? []) : []
      const expanded = children.length > 0 && expandedNotes.has(item.id)
      rows.push({ kind: "item", id: item.id, depth: level, item, childCount: children.length, expanded })
      if (!expanded) continue
      for (let i = children.length - 1; i >= 0; i--) stack.push({ item: children[i], depth: level + 1 })
    }
  }

  const pushFolders = (list: FolderNode[], depth: number) => {
    for (const node of list) {
      if (!folderShows(node.counts, filter)) continue
      const expanded = !collapsed.has(node.folder.id)
      rows.push({
        kind: "folder",
        id: node.folder.id,
        depth,
        folder: node.folder,
        count: filter === "all" ? node.counts.note + node.counts.deck + node.counts.map : node.counts[filter],
        expanded,
      })
      if (!expanded) continue
      pushFolders(node.children, depth + 1)
      pushItems(node.items, depth + 1)
    }
  }

  pushFolders(roots, 0)
  pushItems(rootItems, 0)
  return rows
}

/** The ids of a folder and every folder below it. A cycle in stored data cannot loop it. */
export function folderSubtreeIds(folderId: string, folders: readonly LibraryFolder[]): Set<string> {
  const known = new Set(folders.map((folder) => folder.id))
  const subtree = new Set<string>()
  const pending = [folderId]
  while (pending.length > 0) {
    const id = pending.pop()!
    if (subtree.has(id)) continue
    subtree.add(id)
    for (const folder of folders) if (effectiveParentId(folder, known) === id) pending.push(folder.id)
  }
  return subtree
}

/**
 * What a folder holds of the kinds the filter hides. Used to tell the user before a delete takes
 * more with it than the tree shows. Empty for the unfiltered tree.
 */
export function hiddenKindCounts(
  folderId: string,
  folders: readonly LibraryFolder[],
  items: readonly LibraryItem[],
  filter: LibraryFilter,
): Partial<KindCounts> {
  if (filter === "all") return {}
  const subtree = folderSubtreeIds(folderId, folders)
  const known = new Set(folders.map((folder) => folder.id))
  const out: Partial<KindCounts> = {}
  for (const item of items) {
    if (item.kind === filter) continue
    const folder = effectiveFolderId(item, known)
    if (folder === null || !subtree.has(folder)) continue
    out[item.kind] = (out[item.kind] ?? 0) + 1
  }
  return out
}

/**
 * The folders a kind filter draws: those holding that kind somewhere below them, and empty ones,
 * kept only while every folder above them shows too. Home keeps them all.
 */
export function foldersForFilter(
  folders: readonly LibraryFolder[],
  items: readonly LibraryItem[],
  filter: LibraryFilter,
): LibraryFolder[] {
  if (filter === "all") return [...folders]
  const known = new Set(folders.map((folder) => folder.id))
  const { roots, byId } = buildNodes(folders, known)
  for (const item of items) {
    const node = byId.get(effectiveFolderId(item, known) ?? "")
    if (node) node.own[item.kind]++
  }
  addCounts(roots)
  const shown: LibraryFolder[] = []
  const walk = (list: FolderNode[]) => {
    for (const node of list) {
      if (!folderShows(node.counts, filter)) continue
      shown.push(node.folder)
      walk(node.children)
    }
  }
  walk(roots)
  return shown
}
