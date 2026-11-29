import { lazy, Suspense } from "react"

import { useTransfer } from "@/flashcards/transfer/store"
import { useMindmapTransfer } from "@/mindmap/transfer/store"
import { useNoteTransfer } from "@/notes/transfer/store"

import { subtreeItemIds } from "./subtree"
import { folderChain } from "./tree-model"
import type { LibraryFolder, LibraryItem, LibraryKind } from "./types"

const NoteOverlay = lazy(() =>
  import("@/notes/transfer/NoteTransferOverlay").then((m) => ({ default: m.NoteTransferOverlay })),
)
const MindmapOverlay = lazy(() =>
  import("@/mindmap/transfer/MindmapTransferOverlay").then((m) => ({ default: m.MindmapTransferOverlay })),
)

export function LibraryTransferOverlays() {
  const note = useNoteTransfer((state) => state.target)
  const map = useMindmapTransfer((state) => state.target)
  return (
    <>
      {note ? (
        <Suspense fallback={null}>
          <NoteOverlay />
        </Suspense>
      ) : null}
      {map ? (
        <Suspense fallback={null}>
          <MindmapOverlay />
        </Suspense>
      ) : null}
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

// Home imports notes since the note dialog reads packages.
export function openImport(mode: keyof typeof MODE_KIND): void {
  TRANSFER[MODE_KIND[mode]].open()
}

function folderPath(folder: LibraryFolder, folders: readonly LibraryFolder[]): string {
  return folderChain(folder.id, folders)
    .map((link) => link.name)
    .join(" / ")
}

export function importIntoFolder(kind: LibraryKind, folder: LibraryFolder, folders: readonly LibraryFolder[]): void {
  TRANSFER[kind].open({ folderId: folder.id, label: folderPath(folder, folders) })
}

export function exportFolderOf(
  kind: LibraryKind,
  folder: LibraryFolder,
  folders: readonly LibraryFolder[],
  items: readonly LibraryItem[],
): void {
  TRANSFER[kind].openExport({ label: folder.name, folderIds: [folder.id] }, subtreeItemIds(kind, folder.id, folders, items))
}
