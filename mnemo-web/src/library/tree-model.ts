import { buildNoteHierarchy, type NoteHierarchy } from "@/library/tree/note-hierarchy"

import { filterKinds, KIND_ORDER, type LibraryFilter, type LibraryFolder, type LibraryItem, type LibraryKind } from "./types"

export interface FolderRowModel {
  kind: "folder"
  id: string
  depth: number
  folder: LibraryFolder
  expanded: boolean
}

export interface ItemRowModel {
  kind: "item"
  id: string
  depth: number
  item: LibraryItem
  childCount: number
  expanded: boolean
  /** Drawn under its parent page, which takes it along when it moves. */
  nested: boolean
}

export type TreeRow = FolderRowModel | ItemRowModel

export function treeKeyOf(row: TreeRow): string {
  return row.kind === "folder" ? `folder:${row.id}` : itemTreeKey(row.item.kind, row.id)
}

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

// A damaged tree gives a shorter chain rather than a hang.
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
  own: KindCounts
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

// A loop in stored data stops at the repeat.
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

export function folderShows(counts: KindCounts, filter: LibraryFilter): boolean {
  if (filter === "all") return true
  const total = counts.note + counts.deck + counts.map
  return total === 0 || filterKinds(filter).some((kind) => counts[kind] > 0)
}

export interface BuildLibraryTreeOptions {
  folders: readonly LibraryFolder[]
  items: readonly LibraryItem[]
  filter: LibraryFilter
  collapsed: ReadonlySet<string>
  expandedNotes: ReadonlySet<string>
}

function shownItems(items: readonly LibraryItem[], filter: LibraryFilter): LibraryItem[] {
  const kinds = filterKinds(filter)
  return items.filter((item) => kinds.includes(item.kind))
}

export interface ShownInTree {
  items: readonly LibraryItem[]
  /** For each note left out, the nearest note above it that is drawn. */
  standIn: ReadonlyMap<string, string>
}

const ALL_SHOWN: ReadonlyMap<string, string> = new Map()

/** Leaves out the rows of databases and the notes under them. They are opened from their database. */
export function withoutRows(items: readonly LibraryItem[]): ShownInTree {
  if (!items.some((item) => item.databaseId)) return { items, standIn: ALL_SHOWN }
  const notes = new Map(items.filter((item) => item.kind === "note").map((item) => [item.id, item]))
  const standIn = new Map<string, string>()
  const hidden = new Set<string>()
  for (const note of notes.values()) {
    let above: string | null = null
    let under = false
    const seen = new Set<string>()
    for (let at: LibraryItem | undefined = note; at && !seen.has(at.id); at = at.parentNoteId ? notes.get(at.parentNoteId) : undefined) {
      seen.add(at.id)
      if (at.databaseId) {
        under = true
        above = null
      } else above ??= at.id
    }
    if (!under) continue
    hidden.add(note.id)
    if (above) standIn.set(note.id, above)
  }
  return { items: items.filter((item) => item.kind !== "note" || !hidden.has(item.id)), standIn }
}

/** The pages under each page that are drawn there. A sub-page filed in another folder than its parent is drawn on its own. */
export function subPagesByParent(items: readonly LibraryItem[], known: ReadonlySet<string>): ReadonlyMap<string, readonly LibraryItem[]> {
  const notes = new Map(items.filter((item) => item.kind === "note").map((item) => [item.id, item]))
  const under = new Map<string, LibraryItem[]>()
  for (const note of notes.values()) {
    // A row is drawn in its database and follows it.
    const parent = note.parentNoteId && !note.databaseId ? notes.get(note.parentNoteId) : undefined
    if (!parent || parent.id === note.id || effectiveFolderId(parent, known) !== effectiveFolderId(note, known)) continue
    const list = under.get(parent.id)
    if (list) list.push(note)
    else under.set(parent.id, [note])
  }
  return under
}

/** Every page below one page, parents before their sub-pages. */
export function pagesBelow(id: string, under: ReadonlyMap<string, readonly LibraryItem[]>): LibraryItem[] {
  const found: LibraryItem[] = []
  const seen = new Set([id])
  const pending = [id]
  for (let at = 0; at < pending.length; at++) {
    for (const child of under.get(pending[at]) ?? []) {
      if (seen.has(child.id)) continue
      seen.add(child.id)
      found.push(child)
      pending.push(child.id)
    }
  }
  return found
}

// Sorted so every caller breaks a loop in the same place.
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
    const stack = sorted.map((item) => ({ item, depth, nested: false })).reverse()
    while (stack.length > 0) {
      const { item, depth: level, nested } = stack.pop()!
      const children = item.kind === "note" ? (hierarchy.childrenOf.get(item.id) ?? []) : []
      const expanded = children.length > 0 && expandedNotes.has(item.id)
      rows.push({ kind: "item", id: item.id, depth: level, item, childCount: children.length, expanded, nested })
      if (!expanded) continue
      for (let i = children.length - 1; i >= 0; i--) stack.push({ item: children[i], depth: level + 1, nested: true })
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

// The seen set stops a cycle in stored data from looping.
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
  const visible = filterKinds(filter)
  for (const item of items) {
    if (visible.includes(item.kind)) continue
    const folder = effectiveFolderId(item, known)
    if (folder === null || !subtree.has(folder)) continue
    out[item.kind] = (out[item.kind] ?? 0) + 1
  }
  return out
}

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
