import { lazy, Suspense } from "react"

import { useTransfer } from "@/flashcards/transfer/store"
import { useMindmapTransfer } from "@/mindmap/transfer/store"
import { useNoteTransfer } from "@/notes/transfer/store"

import { subtreeItemIds } from "./subtree"
import type { LibraryFolder, LibraryItem, LibraryKind } from "./types"

const NoteOverlay = lazy(() =>
  import("@/notes/transfer/NoteTransferOverlay").then((m) => ({ default: m.NoteTransferOverlay })),
)
const MindmapOverlay = lazy(() =>
  import("@/mindmap/transfer/MindmapTransferOverlay").then((m) => ({ default: m.MindmapTransferOverlay })),
)

/**
 * The note and mind map transfer dialogs, mounted once at the shell. The sidebar tree and its
 * Import row raise them from every page. Each loads only when its store holds a target.
 */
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

/** How each kind opens its transfer dialog. */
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

/** The import dialog of the mode the sidebar is in. Home takes notes, whose dialog reads packages. */
export function openImport(mode: keyof typeof MODE_KIND): void {
  TRANSFER[MODE_KIND[mode]].open()
}

/** The folder's name with its parents in front, so the dialog says where the import lands. */
function folderPath(folder: LibraryFolder, folders: readonly LibraryFolder[]): string {
  const byId = new Map(folders.map((candidate) => [candidate.id, candidate]))
  const names: string[] = []
  const seen = new Set<string>()
  for (let at: LibraryFolder | undefined = folder; at && !seen.has(at.id); at = at.parentId ? byId.get(at.parentId) : undefined) {
    seen.add(at.id)
    names.unshift(at.name)
  }
  return names.join(" / ")
}

/** Opens the import dialog of one kind with the folder as the place its content lands. */
export function importIntoFolder(kind: LibraryKind, folder: LibraryFolder, folders: readonly LibraryFolder[]): void {
  TRANSFER[kind].open({ folderId: folder.id, label: folderPath(folder, folders) })
}

/** Opens the export dialog of one kind for everything of that kind under the folder, structure included. */
export function exportFolderOf(
  kind: LibraryKind,
  folder: LibraryFolder,
  folders: readonly LibraryFolder[],
  items: readonly LibraryItem[],
): void {
  TRANSFER[kind].openExport({ label: folder.name, folderIds: [folder.id] }, subtreeItemIds(kind, folder.id, folders, items))
}
