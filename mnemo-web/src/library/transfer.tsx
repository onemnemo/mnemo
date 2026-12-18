import type { Root } from "@/components/transfer/folder-walk"
import { useCsvImport } from "@/databases/import/store"
import { useTransfer } from "@/flashcards/transfer/store"
import { lazyView } from "@/lib/lazy-view"
import { useMindmapTransfer } from "@/mindmap/transfer/store"
import { useNoteTransfer } from "@/notes/transfer/store"

import { importsAny, type ImportContext } from "./import/route"
import { subtreeItemIds } from "./subtree"
import { folderChain } from "./tree-model"
import { filterKinds, type LibraryFilter, type LibraryFolder, type LibraryItem, type LibraryKind } from "./types"

const NoteOverlay = lazyView(() => import("@/notes/transfer/NoteTransferOverlay").then((m) => m.NoteTransferOverlay))
const CsvOverlay = lazyView(() => import("@/databases/import/ImportCsvDialog").then((m) => m.ImportCsvOverlay))
const MindmapOverlay = lazyView(() =>
  import("@/mindmap/transfer/MindmapTransferOverlay").then((m) => m.MindmapTransferOverlay),
)

export function LibraryTransferOverlays() {
  const note = useNoteTransfer((state) => state.target)
  const map = useMindmapTransfer((state) => state.target)
  const csv = useCsvImport((state) => state.target)
  return (
    <>
      {note ? <NoteOverlay /> : null}
      {map ? <MindmapOverlay /> : null}
      {csv ? <CsvOverlay /> : null}
    </>
  )
}

interface ImportDestination {
  folderId: string
  label: string
}

interface ExportScope {
  label: string
  folderIds: string[]
}

const TRANSFER: Record<
  LibraryKind,
  {
    open: (destination?: ImportDestination) => void
    openExport: (scope: ExportScope, ids: string[]) => void
  }
> = {
  note: {
    open: (destination) => useNoteTransfer.getState().open({ direction: "import", scope: null, destination }),
    openExport: (scope, ids) =>
      useNoteTransfer.getState().open({ direction: "export", scope: { ...scope, noteIds: ids } }),
  },
  deck: {
    open: (destination) => useTransfer.getState().open({ direction: "import", scope: null, destination }),
    openExport: (scope, ids) =>
      useTransfer.getState().open({ direction: "export", scope: { ...scope, deckIds: ids } }),
  },
  map: {
    open: (destination) => useMindmapTransfer.getState().open({ direction: "import", scope: null, destination }),
    openExport: (scope, ids) =>
      useMindmapTransfer.getState().open({ direction: "export", scope: { ...scope, mapIds: ids } }),
  },
}

const MODE_KIND = { home: "note", notes: "note", decks: "deck", maps: "map" } as const

// Home takes every kind of file and sends each to its own module.
export function openImport(mode: keyof typeof MODE_KIND): void {
  if (mode === "home") openImportAll()
  else openImportOf(MODE_KIND[mode])
}

export function openImportAll(destination?: ImportDestination, dropped?: readonly Root[]): void {
  useNoteTransfer.getState().open({ direction: "import", scope: null, destination, dropped, context: "all" })
}

export function openImportOf(kind: LibraryKind): void {
  TRANSFER[kind].open()
}

function folderPath(folder: LibraryFolder, folders: readonly LibraryFolder[]): string {
  return folderChain(folder.id, folders)
    .map((link) => link.name)
    .join(" / ")
}

export function importIntoFolder(kind: LibraryKind, folder: LibraryFolder, folders: readonly LibraryFolder[]): void {
  TRANSFER[kind].open({ folderId: folder.id, label: folderPath(folder, folders) })
}

export function importAllIntoFolder(folder: LibraryFolder, folders: readonly LibraryFolder[]): void {
  openImportAll({ folderId: folder.id, label: folderPath(folder, folders) })
}

const CONTEXT_OF: Record<LibraryKind, ImportContext | null> = { note: "notes", deck: "decks", map: null }
const MAP_FILE = /\.mnemo$/i

/** The kind on screen takes the drop when it reads every file. Anything else goes to the import for all. */
export function kindOfDrop(roots: readonly Root[], filter: LibraryFilter): LibraryKind | "all" {
  const kinds = filterKinds(filter)
  if (kinds.length !== 1) return "all"
  const kind = kinds[0]
  const context = CONTEXT_OF[kind]
  const reads = (root: Root) =>
    root instanceof File
      ? context
        ? importsAny(root.name, context)
        : MAP_FILE.test(root.name)
      : kind === "note"
  return roots.every(reads) ? kind : "all"
}

export function importDropped(
  roots: readonly Root[],
  folder: LibraryFolder | null,
  folders: readonly LibraryFolder[],
  filter: LibraryFilter,
): void {
  if (roots.length === 0) return
  const destination = folder ? { folderId: folder.id, label: folderPath(folder, folders) } : undefined
  const kind = kindOfDrop(roots, filter)
  if (kind === "all") {
    openImportAll(destination, roots)
    return
  }
  if (kind === "note") {
    useNoteTransfer.getState().open({ direction: "import", scope: null, destination, dropped: roots })
    return
  }
  const dropped = roots.filter((root): root is File => root instanceof File)
  const { open } = kind === "deck" ? useTransfer.getState() : useMindmapTransfer.getState()
  open({ direction: "import", scope: null, destination, dropped })
}

export function exportFolderOf(
  kind: LibraryKind,
  folder: LibraryFolder,
  folders: readonly LibraryFolder[],
  items: readonly LibraryItem[],
): void {
  TRANSFER[kind].openExport({ label: folder.name, folderIds: [folder.id] }, subtreeItemIds(kind, folder.id, folders, items))
}
